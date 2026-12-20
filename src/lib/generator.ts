/**
 * Background queue for all AI work. It derives the next job from saved state, so
 * closing the app at any point loses at most the request in flight.
 */
import { AiError, generateJson, toBase64, type Part } from './ai';
import { db, getSlides } from './db';
import { holdQueue } from './cloud';
import { endTurn, takeTurn } from './sync';
import { HOSTED, imagesPerRequest } from './platform';
import { analysis, deckSummary, formatSlides, languageReminder, lesson, lessonInWrongLanguage, ocr, quiz, quizKey, wrongLanguage } from './prompts';
import { getState, replan, save, saveCards, setState, type GeneratorState } from './store';
import type { StudyFile, Subject, Topic } from './types';

/** Keeps us under about 12 requests a minute, below the usual free limit. */
const SPACING_MS = Number(import.meta.env.VITE_AI_SPACING_MS ?? (HOSTED ? 300 : 5000));
const OCR_BATCH = 5;

/**
 * Work the student asked for, as "kind:id". On our own site lessons and quizzes
 * are also prepared without asking. The hosted version uses the student's own
 * Claude allowance, so there nothing is written until it is requested.
 */
const requested = new Set<string>();
let filesAllowed = !HOSTED;

type Job =
  | { kind: 'ocr' | 'analyze' | 'summary' | 'mock'; file: StudyFile; subject: Subject }
  | { kind: 'lesson' | 'quiz'; topic: Topic; file: StudyFile; subject: Subject };

const patch = (p: Partial<GeneratorState>) => setState({ generator: { ...getState().generator, ...p } });

/** Order: make files usable first, then lessons in the order they are planned, then summaries. */
export function nextJob(): Job | null {
  const { files, subjects, topics, sessions, lessonIds, quizIds } = getState();
  const wanted = (key: string) => !HOSTED || requested.has(key);
  const subjectOf = (id: string) => subjects.find((s) => s.id === id);
  for (const status of filesAllowed ? (['analyze', 'ocr'] as const) : []) {
    const file = files.find((f) => f.status === status && subjectOf(f.subjectId));
    if (file) return { kind: status, file, subject: subjectOf(file.subjectId)! };
  }
  const when = new Map<string, string>();
  for (const s of sessions) {
    if (s.doneAt) continue;
    const key = `${s.date}:${String(s.order).padStart(4, '0')}`;
    for (const id of s.topicIds) if (!when.has(id) || key < when.get(id)!) when.set(id, key);
  }
  const inOrder = topics
    .filter((t) => subjectOf(t.subjectId) && files.some((f) => f.id === t.fileId))
    .sort((a, b) => (when.get(a.id) ?? '9').localeCompare(when.get(b.id) ?? '9') || a.order - b.order);
  const build = (kind: 'lesson' | 'quiz', topic: Topic): Job =>
    ({ kind, topic, file: files.find((f) => f.id === topic.fileId)!, subject: subjectOf(topic.subjectId)! });
  const noLesson = (t: Topic) => !t.lessonError && (!!t.refresh || !lessonIds.has(`${t.id}:${subjectOf(t.subjectId)!.mode}`));
  const noQuiz = (t: Topic) => !t.quizError && !quizIds.has(quizKey(subjectOf(t.subjectId)!, t.id, 'topic'));
  // Anything opened right now goes before the background work.
  const now = inOrder.find((t) => noLesson(t) && requested.has(`lesson:${t.id}`));
  if (now) return build('lesson', now);
  const quizNow = inOrder.find((t) => noQuiz(t) && requested.has(`quiz:${t.id}`));
  if (quizNow) return build('quiz', quizNow);
  for (const file of files) {
    const subject = subjectOf(file.subjectId);
    if (subject && file.status === 'ready' && !file.mockError && requested.has(`mock:${file.id}`) && !quizIds.has(quizKey(subject, file.id, 'mock'))) {
      return { kind: 'mock', file, subject };
    }
  }
  if (!HOSTED) {
    const nextLesson = inOrder.find(noLesson);
    if (nextLesson) return build('lesson', nextLesson);
    const nextQuiz = inOrder.find(noQuiz);
    if (nextQuiz) return build('quiz', nextQuiz);
  }
  for (const file of files) {
    const subject = subjectOf(file.subjectId);
    if (subject && file.status === 'ready' && !file.summaryError && !file.summaries[subject.mode] && wanted(`summary:${file.id}`)) return { kind: 'summary', file, subject };
  }
  return null;
}

const currentFile = (id: string) => getState().files.find((f) => f.id === id);

async function run(job: Job): Promise<void> {
  const code = getState().settings.accessCode;
  const { file, subject } = job;
  const d = await db();

  if (job.kind === 'ocr') {
    const pending = (await getSlides(file.id)).filter((s) => s.needsOcr);
    const size = await imagesPerRequest(OCR_BATCH);
    if (!size) {
      // Go on with the slides that have text, and tell the student about the rest.
      for (const s of pending) await d.put('slides', { ...s, needsOcr: false });
      const now = currentFile(file.id);
      if (now) await save('files', { ...now, status: 'analyze', unread: pending.length });
      return;
    }
    const batch = pending.slice(0, size);
    const parts: Part[] = [];
    for (const s of batch) {
      const image = await d.get('slideImages', s.id);
      if (image) parts.push({ text: `Slide ${s.n}:` }, { inlineData: { mimeType: image.mime, data: await toBase64(image.data) } });
    }
    const texts = parts.length ? ocr.parse(await generateJson(code, ocr.system, parts, ocr.schema)) : new Map<number, string>();
    if (!currentFile(file.id)) return;
    for (const s of batch) {
      await d.put('slides', { ...s, needsOcr: false, text: [s.text, texts.get(s.n)].filter(Boolean).join('\n') });
      await d.delete('slideImages', s.id);
    }
    const more = (await getSlides(file.id)).some((s) => s.needsOcr);
    if (!more) await save('files', { ...currentFile(file.id)!, status: 'analyze' });
    return;
  }

  if (job.kind === 'analyze') {
    const slides = await getSlides(file.id);
    const raw = await generateJson(code, analysis.system(subject.mode),
      [{ text: `Lecture "${file.name}", ${slides.length} slides.\n\n${formatSlides(slides, 1500)}` }], analysis.schema);
    const drafts = analysis.parse(raw, slides.length);
    const now = currentFile(file.id);
    if (now?.status !== 'analyze') return; // deleted, or finished on another device
    const base = file.createdAt * 1000; // keeps topics of earlier files first
    for (const [i, t] of drafts.entries()) {
      await save('topics', { id: `${file.id}-${i}`, subjectId: subject.id, fileId: file.id, order: base + i, doneOn: '', ...t });
    }
    await save('files', { ...now, status: 'ready', error: undefined });
    await replan();
    return;
  }

  if (job.kind === 'lesson') {
    const { topic } = job;
    const slides = await getSlides(file.id, topic.from, topic.to);
    const raw = await generateJson(code, lesson.system(subject.mode),
      [{ text: `Course: ${subject.name}\nTopic: ${topic.title}\n\n${formatSlides(slides, 5000)}${languageReminder(subject.mode)}` }], lesson.schema, true);
    const result = lesson.parse(raw, topic, subject.mode);
    const current = getState().topics.find((t) => t.id === topic.id);
    if (!current) return;
    await d.put('lessons', result);
    if (current.refresh) await save('topics', { ...current, refresh: undefined });
    setState({ lessonIds: new Set([...getState().lessonIds, result.id]) });
    await saveCards(result, getState().topics.find((t) => t.id === topic.id)!);
    return;
  }

  if (job.kind === 'quiz' || job.kind === 'mock') {
    const topic = job.kind === 'quiz' ? job.topic : null;
    const [from, to] = topic ? [topic.from, topic.to] : [1, file.slideCount];
    const inFile = getState().topics.filter((t) => t.fileId === file.id).sort((a, b) => a.from - b.from);
    const raw = await generateJson(code, quiz.system(subject.quizMode, topic ? 'topic' : 'mock', subject.quizFormat ?? 'mixed'),
      [{ text: `Course: ${subject.name}\n${topic ? `Topic: ${topic.title}` : `Lecture: ${file.name}`}\n\n${formatSlides(await getSlides(file.id, from, to), topic ? 5000 : 2500)}${languageReminder(subject.quizMode)}` }], quiz.schema);
    const questions = quiz.parse(raw, from, to, (n) => topic?.id ?? inFile.find((t) => n >= t.from && n <= t.to)?.id ?? inFile[0].id, subject.quizFormat);
    if (wrongLanguage(questions.map((q) => `${q.question} ${q.explanation}`).join(' '), subject.quizMode)) throw new AiError('bad_output');
    if (!currentFile(file.id)) return;
    const id = quizKey(subject, topic?.id ?? file.id, topic ? 'topic' : 'mock');
    await d.put('quizzes', { id, subjectId: subject.id, mode: subject.quizMode, questions });
    setState({ quizIds: new Set([...getState().quizIds, id]) });
    return;
  }

  const slides = await getSlides(file.id);
  const raw = await generateJson(code, deckSummary.system(subject.mode),
    [{ text: `Lecture "${file.name}"\n\n${formatSlides(slides, 2500)}${languageReminder(subject.mode)}` }], deckSummary.schema);
  const summary = deckSummary.parse(raw, slides.length);
  const now = currentFile(file.id);
  if (now) await save('files', { ...now, summaries: { ...now.summaries, [subject.mode]: summary } });
}

/** Saves the failure on the item itself, so the rest of the queue can go on. */
async function markFailed(job: Job, code: string): Promise<void> {
  if (job.kind === 'lesson' || job.kind === 'quiz') {
    const topic = getState().topics.find((t) => t.id === job.topic.id);
    if (topic) await save('topics', { ...topic, [job.kind === 'quiz' ? 'quizError' : 'lessonError']: code });
    return;
  }
  const file = currentFile(job.file.id);
  if (!file) return;
  await save('files', job.kind === 'summary' ? { ...file, summaryError: code } : job.kind === 'mock' ? { ...file, mockError: code } : { ...file, status: 'error', error: code });
}

let timer: ReturnType<typeof setTimeout> | undefined;
let wakeLock: WakeLockSentinel | null = null;
let failures = { key: '', count: 0 };

/** Keeps the screen on while generating: iOS suspends the app when it locks. */
async function holdScreen(on: boolean) {
  try {
    if (on && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on) await wakeLock?.release();
  } catch { /* unsupported or low battery: generation still works */ }
}

const PAUSING = ['offline', 'bad_access_code', 'server_not_configured', 'bad_key', 'quota_minute', 'quota_day', 'usage_limit', 'not_allowed'];

async function loop(): Promise<void> {
  const { settings, generator } = getState();
  if (generator.running || !settings.onboarded || (!HOSTED && !settings.accessCode)) return;
  clearTimeout(timer);
  let job = nextJob();
  const waiting = !filesAllowed && getState().files.some((f) => f.status === 'ocr' || f.status === 'analyze');
  if (!job) { patch({ label: '', kind: '', blocked: '', waiting }); return void holdScreen(false); }

  patch({ running: true, waiting, kind: job.kind, label: 'topic' in job ? job.topic.title : job.file.name, blocked: '' });
  void holdScreen(true);
  let delay = SPACING_MS;
  const key = `${job.kind}:${'topic' in job ? job.topic.id : job.file.id}`;
  let renew: ReturnType<typeof setInterval> | undefined;
  const hold = HOSTED ? holdQueue : takeTurn;
  if (!(await hold())) {
    const wait = HOSTED ? 45_000 : 12_000;
    patch({ running: false, blocked: 'other_tab', resumeAt: Date.now() + wait });
    timer = setTimeout(kick, wait);
    return;
  }
  // Another device may have finished this work already.
  const still = nextJob();
  if (!still || still.kind !== job.kind || ('topic' in still ? still.topic.id : still.file.id) !== key.slice(key.indexOf(':') + 1)) {
    patch({ running: false });
    timer = setTimeout(kick, 0);
    return;
  }
  job = still;
  renew = setInterval(() => void hold(), 50_000);
  try {
    await run(job);
    failures = { key: '', count: 0 };
  } catch (e) {
    const error = e instanceof AiError ? e : new AiError('server', 20_000);
    if (!(e instanceof AiError)) console.error(e);
    if (PAUSING.includes(error.code)) {
      void holdScreen(false);
      patch({ running: false, blocked: error.code, resumeAt: error.retryMs ? Date.now() + error.retryMs : 0 });
      // setTimeout overflows after 24 days; quota waits are at most one.
      if (error.retryMs) timer = setTimeout(kick, error.retryMs);
      return;
    }
    failures = { key, count: failures.key === key ? failures.count + 1 : 1 };
    delay = error.retryMs || SPACING_MS;
    if (HOSTED || failures.count >= 3 || error.code === 'blocked' || error.code === 'too_large') await markFailed(job, error.code);
  } finally {
    clearInterval(renew);
  }
  if (!HOSTED) await endTurn();
  patch({ running: false });
  timer = setTimeout(kick, delay);
}

/** Starts the queue, or does nothing if it is already working. */
export const kick = () => void loop();

/** Asks for lessons, quizzes, exam questions or summaries, for example request('lesson', id). */
export async function request(kind: 'lesson' | 'quiz' | 'mock' | 'summary', ...ids: string[]): Promise<void> {
  for (const id of ids) {
    requested.add(`${kind}:${id}`);
    const topic = getState().topics.find((t) => t.id === id);
    const file = currentFile(id);
    if (kind === 'lesson' && topic?.lessonError) await save('topics', { ...topic, lessonError: undefined });
    if (kind === 'quiz' && topic?.quizError) await save('topics', { ...topic, quizError: undefined });
    if (kind === 'mock' && file?.mockError) await save('files', { ...file, mockError: undefined });
    if (kind === 'summary' && file?.summaryError) await save('files', { ...file, summaryError: undefined });
  }
  kick();
}

/** The student added files or pressed continue, so their analysis may run. */
export const allowFiles = () => { filesAllowed = true; kick(); };

export async function retryFile(file: StudyFile): Promise<void> {
  const needsOcr = (await getSlides(file.id)).some((s) => s.needsOcr);
  await save('files', { ...file, status: needsOcr ? 'ocr' : 'analyze', error: undefined });
  allowFiles();
}

/** Throws away one quiz and makes new questions. */
export async function regenerateQuiz(topic: Topic, quizId: string): Promise<void> {
  await (await db()).delete('quizzes', quizId);
  setState({ quizIds: new Set([...getState().quizIds].filter((k) => k !== quizId)) });
  await request('quiz', topic.id);
}

/** Throws away one lesson and makes it again. */
export async function regenerateLesson(topic: Topic, lessonId: string): Promise<void> {
  await (await db()).delete('lessons', lessonId);
  const lessonIds = new Set(getState().lessonIds);
  lessonIds.delete(lessonId);
  setState({ lessonIds });
  await request('lesson', topic.id);
}

/**
 * Finds lessons of open topics that were saved in the wrong language and writes them
 * again. The old text stays readable until the new one is ready.
 */
async function repairLessons(): Promise<void> {
  if (HOSTED) return; // there every lesson costs the student's own allowance
  const d = await db();
  const modes = new Map(getState().subjects.map((s) => [s.id, s.mode]));
  for (const t of getState().topics) {
    if (t.doneOn || t.refresh || t.lessonError) continue;
    const stored = await d.get('lessons', `${t.id}:${modes.get(t.subjectId)}`);
    if (stored && lessonInWrongLanguage(stored)) await save('topics', { ...t, refresh: true });
  }
}

export function startGenerator(): void {
  window.addEventListener('online', kick);
  const resume = () => {
    const { blocked, resumeAt } = getState().generator;
    if (document.visibilityState === 'visible' && (!blocked || Date.now() >= resumeAt)) kick();
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('masar-synced', resume); // another device may have left work open
  void repairLessons().catch(console.error).finally(kick);
}
