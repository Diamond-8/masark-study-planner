/**
 * What the AI has to write next, and how one piece is written. Pure: it knows no
 * storage, so the server, the app and the hosted version all use it.
 */
import { AiError, type AiErrorCode, type JsonSchema, type Part } from './gemini';
import { analysis, deckSummary, formatSlides, languageReminder, lesson, lessonKey, quiz, quizKey, type TopicDraft } from './prompts';
import type { DualText, Lesson, Quiz, Session, Slide, StudyFile, Subject, Topic } from './types';

export type Kind = 'analyze' | 'lesson' | 'quiz' | 'mock' | 'summary';
export type Job =
  | { kind: 'analyze' | 'summary' | 'mock'; file: StudyFile; subject: Subject }
  | { kind: 'lesson' | 'quiz'; topic: Topic; file: StudyFile; subject: Subject };

export interface Material {
  subjects: Subject[]; files: StudyFile[]; topics: Topic[];
  /** Unfinished sessions: lessons are written in the order they are planned. */
  sessions: Session[];
  lessonIds: Set<string>; quizIds: Set<string>;
}

export const targetOf = (job: Job): string => ('topic' in job ? job.topic.id : job.file.id);
export const keyOf = (job: Job): string => `${job.kind}:${targetOf(job)}`;
export const labelOf = (job: Job): string => ('topic' in job ? job.topic.title : job.file.name);

/** `wanted` holds what the student asked for, as "kind:id". Without `auto` nothing else is written. */
export function pickJob(m: Material, wanted: Set<string>, auto: boolean, files = true): Job | null {
  const subjectOf = new Map(m.subjects.map((s) => [s.id, s]));
  const fileOf = new Map(m.files.map((f) => [f.id, f]));
  // Make files usable first.
  const open = files && m.files.find((f) => f.status === 'analyze' && subjectOf.has(f.subjectId));
  if (open) return { kind: 'analyze', file: open, subject: subjectOf.get(open.subjectId)! };

  const when = new Map<string, string>();
  for (const s of m.sessions) {
    if (s.doneAt) continue;
    const key = `${s.date}:${String(s.order).padStart(4, '0')}`;
    for (const id of s.topicIds) if (!when.has(id) || key < when.get(id)!) when.set(id, key);
  }
  const inOrder = m.topics
    .filter((t) => subjectOf.has(t.subjectId) && fileOf.has(t.fileId))
    .sort((a, b) => (when.get(a.id) ?? '9').localeCompare(when.get(b.id) ?? '9') || a.order - b.order);
  const build = (kind: 'lesson' | 'quiz', topic: Topic): Job => ({ kind, topic, file: fileOf.get(topic.fileId)!, subject: subjectOf.get(topic.subjectId)! });
  const noLesson = (t: Topic) => !t.lessonError && !m.lessonIds.has(lessonKey(t.id));
  const noQuiz = (t: Topic) => !t.quizError && !m.quizIds.has(quizKey(subjectOf.get(t.subjectId)!, t.id, 'topic'));

  // What the student is waiting for goes before the background work.
  const lessonNow = inOrder.find((t) => wanted.has(`lesson:${t.id}`) && noLesson(t));
  if (lessonNow) return build('lesson', lessonNow);
  const quizNow = inOrder.find((t) => wanted.has(`quiz:${t.id}`) && noQuiz(t));
  if (quizNow) return build('quiz', quizNow);
  const ready = m.files.filter((f) => f.status === 'ready' && subjectOf.has(f.subjectId));
  const mock = ready.find((f) => wanted.has(`mock:${f.id}`) && !f.mockError && !m.quizIds.has(quizKey(subjectOf.get(f.subjectId)!, f.id, 'mock')));
  if (mock) return { kind: 'mock', file: mock, subject: subjectOf.get(mock.subjectId)! };
  if (auto) {
    const nextLesson = inOrder.find(noLesson);
    if (nextLesson) return build('lesson', nextLesson);
    const nextQuiz = inOrder.find(noQuiz);
    if (nextQuiz) return build('quiz', nextQuiz);
  }
  const summary = ready.find((f) => !f.summaryError && !f.summaryBlocks && (auto || wanted.has(`summary:${f.id}`)));
  return summary ? { kind: 'summary', file: summary, subject: subjectOf.get(summary.subjectId)! } : null;
}

export type Result =
  | { kind: 'analyze'; topics: TopicDraft[] } | { kind: 'lesson'; lesson: Lesson }
  | { kind: 'quiz'; quiz: Quiz } | { kind: 'summary'; blocks: DualText[] };

type Ask = (system: string, parts: Part[], schema: JsonSchema, best?: boolean) => Promise<unknown>;

/** One AI request. `slides` are those of the topic, or all slides of the file; `topics` are the file's own. */
export async function write(job: Job, ask: Ask, slides: Slide[], topics: Topic[]): Promise<Result> {
  const { file, subject } = job;
  if (!slides.length) throw new AiError('server', 20_000); // the slides have not arrived yet
  if (job.kind === 'analyze') {
    const raw = await ask(analysis.system, [{ text: `Lecture "${file.name}", ${slides.length} slides.\n\n${formatSlides(slides, 1500)}` }], analysis.schema);
    return { kind: 'analyze', topics: analysis.parse(raw, slides.length) };
  }
  if (job.kind === 'lesson') {
    const raw = await ask(lesson.system, [{ text: `Course: ${subject.name}\nTopic: ${job.topic.title}\n\n${formatSlides(slides, 5000)}${languageReminder}` }], lesson.schema, true);
    return { kind: 'lesson', lesson: lesson.parse(raw, job.topic) };
  }
  if (job.kind === 'summary') {
    const raw = await ask(deckSummary.system, [{ text: `Lecture "${file.name}"\n\n${formatSlides(slides, 2500)}${languageReminder}` }], deckSummary.schema);
    return { kind: 'summary', blocks: deckSummary.parse(raw, slides.length) };
  }
  const topic = job.kind === 'quiz' ? job.topic : null;
  const kind = topic ? 'topic' : 'mock';
  const [from, to] = topic ? [topic.from, topic.to] : [1, file.slideCount];
  const inFile = [...topics].sort((a, b) => a.from - b.from);
  const raw = await ask(quiz.system(kind, subject.quizFormat ?? 'mixed'),
    [{ text: `Course: ${subject.name}\n${topic ? `Topic: ${topic.title}` : `Lecture: ${file.name}`}\n\n${formatSlides(slides, topic ? 5000 : 2500)}${languageReminder}` }], quiz.schema);
  const questions = quiz.parse(raw, from, to, (n) => topic?.id ?? inFile.find((t) => n >= t.from && n <= t.to)?.id ?? inFile[0].id, subject.quizFormat);
  return { kind: 'quiz', quiz: { id: quizKey(subject, topic?.id ?? file.id, kind), subjectId: subject.id, mode: 'mixed', questions } };
}

/** The topics of a freshly analysed file. Their ids are fixed, so two devices can never add them twice. */
export const newTopics = (drafts: TopicDraft[], file: StudyFile): Topic[] =>
  // The creation time keeps topics of earlier files first.
  drafts.map((t, i) => ({ id: `${file.id}-${i}`, subjectId: file.subjectId, fileId: file.id, order: file.createdAt * 1000 + i, doneOn: '', ...t }));

/** Notes a failure on the item itself, so the rest of the queue can go on. */
export const failed = (job: Job, code: AiErrorCode): { topic: Partial<Topic> } | { file: Partial<StudyFile> } =>
  job.kind === 'lesson' ? { topic: { lessonError: code } } : job.kind === 'quiz' ? { topic: { quizError: code } }
    : { file: job.kind === 'summary' ? { summaryError: code } : job.kind === 'mock' ? { mockError: code } : { status: 'error', error: code } };

/** These stop the whole queue: trying the next item would not help. */
export const PAUSING: AiErrorCode[] = ['offline', 'bad_access_code', 'server_not_configured', 'bad_key', 'quota_minute', 'quota_day', 'usage_limit', 'not_allowed'];
