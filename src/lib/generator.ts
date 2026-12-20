/**
 * The app's side of the AI work. On our own site the server writes everything and
 * goes on while the app is closed; only scanned slides are read from here, because
 * their pictures never leave this device otherwise. The hosted version has no
 * server of ours, so there the whole queue runs in the page.
 */
import { generateJson, toBase64 } from './ai';
import { holdQueue } from './cloud';
import { db, getSlides } from './db';
import { AiError, type AiErrorCode, type Part } from './gemini';
import { HOSTED, imagesPerRequest } from './platform';
import { ocr } from './prompts';
import { getState, replan, save, saveCards, setState, type GeneratorState } from './store';
import { askServer } from './sync';
import type { StudyFile, Topic } from './types';
import { failed, keyOf, labelOf, newTopics, PAUSING, pickJob, write, type Job } from './work';

/** Keeps us under about 12 requests a minute, below the usual free limit. */
const SPACING_MS = Number(import.meta.env.VITE_AI_SPACING_MS ?? (HOSTED ? 300 : 5000));
const OCR_BATCH = 5;

/** Hosted version: work the student asked for, as "kind:id". It uses their own Claude allowance, so nothing is written unasked. */
const requested = new Set<string>();
let filesAllowed = !HOSTED;

type LocalJob = Job | { kind: 'ocr'; file: StudyFile };

const patch = (p: Partial<GeneratorState>) => setState({ generator: { ...getState().generator, ...p } });

function nextJob(): LocalJob | null {
  const s = getState();
  const scanned = filesAllowed && s.files.find((f) => f.status === 'ocr' && s.subjects.some((x) => x.id === f.subjectId));
  const other = HOSTED ? pickJob(s, requested, false, filesAllowed) : null;
  return scanned && other?.kind !== 'analyze' ? { kind: 'ocr', file: scanned } : other;
}

const currentFile = (id: string) => getState().files.find((f) => f.id === id);

async function readScans(file: StudyFile): Promise<void> {
  const d = await db();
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
  const texts = parts.length ? ocr.parse(await generateJson(getState().settings.accessCode, ocr.system, parts, ocr.schema)) : new Map<number, string>();
  if (!currentFile(file.id)) return;
  for (const s of batch) {
    await d.put('slides', { ...s, needsOcr: false, text: [s.text, texts.get(s.n)].filter(Boolean).join('\n') });
    await d.delete('slideImages', s.id);
  }
  const more = (await getSlides(file.id)).some((s) => s.needsOcr);
  if (!more) await save('files', { ...currentFile(file.id)!, status: 'analyze' });
}

async function run(job: LocalJob): Promise<void> {
  if (job.kind === 'ocr') return readScans(job.file);
  const d = await db();
  const slides = 'topic' in job ? await getSlides(job.file.id, job.topic.from, job.topic.to) : await getSlides(job.file.id);
  const result = await write(job, (system, parts, schema) => generateJson('', system, parts, schema), slides, getState().topics.filter((t) => t.fileId === job.file.id));
  const file = currentFile(job.file.id);
  if (!file) return; // deleted in the meantime
  if (result.kind === 'analyze') {
    if (file.status !== 'analyze') return;
    for (const t of newTopics(result.topics, file)) await save('topics', t);
    await save('files', { ...file, status: 'ready', error: undefined });
    return replan();
  }
  if (result.kind === 'summary') return save('files', { ...file, summaryBlocks: result.blocks });
  if (result.kind === 'quiz') {
    await d.put('quizzes', result.quiz);
    return setState({ quizIds: new Set([...getState().quizIds, result.quiz.id]) });
  }
  const topic = getState().topics.find((t) => t.id === result.lesson.topicId);
  if (!topic) return;
  await d.put('lessons', result.lesson);
  setState({ lessonIds: new Set([...getState().lessonIds, result.lesson.id]) });
  await saveCards(result.lesson, topic);
}

async function markFailed(job: LocalJob, code: AiErrorCode): Promise<void> {
  const change = job.kind === 'ocr' ? { file: { status: 'error', error: code } as const } : failed(job, code);
  const topic = 'topic' in job && getState().topics.find((t) => t.id === job.topic.id);
  const file = currentFile(job.file.id);
  if ('topic' in change) { if (topic) await save('topics', { ...topic, ...change.topic }); } else if (file) await save('files', { ...file, ...change.file });
}

let timer: ReturnType<typeof setTimeout> | undefined;
let wakeLock: WakeLockSentinel | null = null;
let failures = { key: '', count: 0 };
/** True while the progress line shows work of this device. Otherwise it shows the server's. */
let local = false;
export const isLocalWork = () => local;

/** Keeps the screen on while generating: iOS suspends the app when it locks. */
async function holdScreen(on: boolean) {
  try {
    if (on && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on) await wakeLock?.release();
  } catch { /* unsupported or low battery: generation still works */ }
}

async function loop(): Promise<void> {
  const { settings, generator } = getState();
  if ((local && generator.running) || !settings.onboarded || (!HOSTED && !settings.accessCode)) return;
  clearTimeout(timer);
  const job = nextJob();
  const waiting = !filesAllowed && getState().files.some((f) => f.status === 'ocr' || f.status === 'analyze');
  if (!job) {
    if (HOSTED || local) patch({ running: false, label: '', kind: '', blocked: '', resumeAt: 0, waiting });
    local = false;
    return void holdScreen(false);
  }
  local = true;
  patch({ running: true, waiting, kind: job.kind, label: job.kind === 'ocr' ? job.file.name : labelOf(job), blocked: '' });
  void holdScreen(true);
  if (HOSTED && !(await holdQueue())) {
    patch({ running: false, blocked: 'other_tab', resumeAt: Date.now() + 45_000 });
    timer = setTimeout(kick, 45_000);
    return;
  }
  let delay = SPACING_MS;
  const key = job.kind === 'ocr' ? `ocr:${job.file.id}` : keyOf(job);
  const renew = HOSTED ? setInterval(() => void holdQueue(), 50_000) : undefined;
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
  patch({ running: false });
  timer = setTimeout(kick, delay);
}

/** Starts the local queue, or does nothing if it is already working. */
export const kick = () => void loop();

/** "Continue now": also asks the server to try again before its pause is over. */
export const resumeNow = () => { kick(); if (!HOSTED && !local) void askServer([], true); };

/** Asks for lessons, quizzes, exam questions or summaries, for example request('lesson', id). */
export async function request(kind: 'lesson' | 'quiz' | 'mock' | 'summary', ...ids: string[]): Promise<void> {
  for (const id of ids) {
    if (HOSTED) requested.add(`${kind}:${id}`);
    const topic = getState().topics.find((t) => t.id === id);
    const file = currentFile(id);
    if (kind === 'lesson' && topic?.lessonError) await save('topics', { ...topic, lessonError: undefined });
    if (kind === 'quiz' && topic?.quizError) await save('topics', { ...topic, quizError: undefined });
    if (kind === 'mock' && file?.mockError) await save('files', { ...file, mockError: undefined });
    if (kind === 'summary' && file?.summaryError) await save('files', { ...file, summaryError: undefined });
  }
  if (HOSTED) kick(); else await askServer(ids.map((id) => `${kind}:${id}`));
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

export function startGenerator(): void {
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => {
    const { blocked, resumeAt } = getState().generator;
    if (document.visibilityState === 'visible' && (!blocked || Date.now() >= resumeAt)) kick();
  });
  kick();
}
