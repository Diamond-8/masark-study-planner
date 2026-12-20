/**
 * Writes lessons, questions and summaries on the server, one per alarm, from the
 * synced data. It goes on while the app is closed and the phone is locked.
 */
import { cardsFromLesson } from '../src/lib/cards';
import { addDays } from '../src/lib/dates';
import { AiError, askGemini, type AiErrorCode } from '../src/lib/gemini';
import { examOf } from '../src/lib/planner';
import { failed, keyOf, labelOf, newTopics, PAUSING, pickJob, write, type Job, type Kind, type Material, type Result } from '../src/lib/work';
import type { Card, Session, Settings, Slide, StudyFile, Subject, Topic } from '../src/lib/types';
import { askModels, type ModelEnv } from './models';

/** Access to the synced rows. `put` with null deletes. */
export interface Rows {
  get<T>(k: string): T | null;
  all<T>(store: string): T[];
  ids(store: string): string[];
  slides(fileId: string, from: number, to: number): Slide[];
  put(changes: [k: string, value: unknown][]): void;
}

/** What the app shows about the work. Sent with every sync. */
export interface WorkStatus { running: boolean; kind: Kind | ''; label: string; blocked: AiErrorCode | ''; resumeAt: number }

export interface WorkState {
  wanted: string[];
  /** Time zone of the student, so "tomorrow" is right. */
  tz: string;
  fails: { key: string; count: number };
  blocked: AiErrorCode | '';
  resumeAt: number;
  idle: boolean;
}
export const FRESH_WORK: WorkState = { wanted: [], tz: 'UTC', fails: { key: '', count: 0 }, blocked: '', resumeAt: 0, idle: false };

/** Keeps us under about 12 requests a minute, below the usual free limit. */
const SPACING_MS = 5000;

const material = (rows: Rows): Material => ({
  subjects: rows.all<Subject>('subjects'), files: rows.all<StudyFile>('files'), topics: rows.all<Topic>('topics'),
  sessions: rows.get<{ sessions: Session[] }>('plan/main')?.sessions ?? [],
  lessonIds: new Set(rows.ids('lessons')), quizIds: new Set(rows.ids('quizzes')),
});

export const nextJob = (rows: Rows, work: WorkState): Job | null => pickJob(material(rows), new Set(work.wanted), true);

function store(rows: Rows, job: Job, result: Result, tz: string): void {
  // Everything is read again: the student may have changed or deleted it while the AI was writing.
  const file = rows.get<StudyFile>(`files/${job.file.id}`);
  if (!file) return;
  if (result.kind === 'analyze') {
    if (file.status !== 'analyze') return;
    return rows.put([...newTopics(result.topics, file).map((t): [string, unknown] => [`topics/${t.id}`, t]), [`files/${file.id}`, { ...file, status: 'ready', error: undefined }]]);
  }
  if (result.kind === 'summary') return rows.put([[`files/${file.id}`, { ...file, summaryBlocks: result.blocks }]]);
  if (result.kind === 'quiz') return rows.put([[`quizzes/${result.quiz.id}`, result.quiz]]);

  const topic = rows.get<Topic>(`topics/${result.lesson.topicId}`);
  if (!topic) return;
  // Cards of a finished topic start tomorrow, or today when the exam is tomorrow.
  const subject = rows.get<Subject>(`subjects/${topic.subjectId}`);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const tomorrow = addDays(today, 1);
  const exam = subject ? examOf(subject, rows.get<Settings>('settings/main')?.examStart ?? '') : '';
  const due = topic.doneOn ? (exam === tomorrow ? today : tomorrow) : '';
  const old = rows.all<Card>('cards').filter((c) => c.topicId === topic.id && !c.own);
  const cards = cardsFromLesson(result.lesson, topic);
  rows.put([
    [`lessons/${result.lesson.id}`, result.lesson],
    ...cards.map((c): [string, unknown] => [`cards/${c.id}`, { ...c, due }]),
    ...old.filter((c) => !cards.some((x) => x.id === c.id)).map((c): [string, unknown] => [`cards/${c.id}`, null]),
  ]);
}

/** Writes one piece. Returns the new state and how long to wait, or null when there is nothing left to do. */
export async function step(rows: Rows, env: ModelEnv, work: WorkState, job: Job, spacing = SPACING_MS): Promise<{ patch: Partial<WorkState>; wait: number | null }> {
  const key = keyOf(job);
  try {
    if (!env.GEMINI_API_KEY) throw new AiError('server_not_configured');
    const [from, to] = 'topic' in job ? [job.topic.from, job.topic.to] : [1, Infinity];
    let best = false;
    const send = async (body: string) => {
      const answer = await askModels(env, body, best);
      if (!answer) throw new AiError('server', 60_000);
      return answer.res;
    };
    const result = await write(job, (system, parts, schema, strong) => { best = !!strong; return askGemini(send, system, parts, schema); },
      rows.slides(job.file.id, from, to), rows.all<Topic>('topics').filter((t) => t.fileId === job.file.id));
    store(rows, job, result, work.tz);
    return { patch: { fails: FRESH_WORK.fails, blocked: '', resumeAt: 0 }, wait: spacing };
  } catch (e) {
    const error = e instanceof AiError ? e : new AiError('server', 60_000);
    if (!(e instanceof AiError)) console.error(key, e);
    if (PAUSING.includes(error.code)) return { patch: { blocked: error.code, resumeAt: error.retryMs ? Date.now() + error.retryMs : 0 }, wait: error.retryMs || null };
    const count = work.fails.key === key ? work.fails.count + 1 : 1;
    if (count >= (error.code === 'server' ? 5 : 3) || error.code === 'blocked' || error.code === 'too_large') {
      const change = failed(job, error.code);
      const k = 'topic' in change ? `topics/${'topic' in job ? job.topic.id : ''}` : `files/${job.file.id}`;
      const row = rows.get<object>(k);
      if (row) rows.put([[k, { ...row, ...('topic' in change ? change.topic : change.file) }]]);
      return { patch: { fails: FRESH_WORK.fails, blocked: '', resumeAt: 0 }, wait: spacing };
    }
    // When the service is down, wait longer each time instead of giving up on every lesson overnight.
    const wait = error.code === 'server' ? Math.min(30, 3 ** (count - 1)) * 60_000 : spacing;
    return { patch: { fails: { key, count }, ...(error.code === 'server' ? { blocked: 'server' as const, resumeAt: Date.now() + wait } : {}) }, wait };
  }
}

export const statusOf = (work: WorkState, job: Job | null): WorkStatus =>
  ({ running: !!job, kind: job?.kind ?? '', label: job ? labelOf(job) : '', blocked: work.blocked, resumeAt: work.resumeAt });
