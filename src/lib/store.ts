/**
 * App state. IndexedDB is the source of truth; everything except lesson bodies,
 * slide text and files is mirrored in memory so the screens render instantly.
 */
import { useSyncExternalStore } from 'react';
import { cardLoad, cardsFromLesson, rate, visible } from './cards';
import { connect } from './cloud';
import { addDays, today } from './dates';
import { db, DATA_STORES } from './db';
import { extractSlides, ExtractError } from './extract';
import { HOSTED } from './platform';
import { buildPlan, examOf, type PlanInput, type Shortage } from './planner';
import { weakTopics } from './progress';
import type { AiErrorCode } from './ai';
import type { Attempt, Card, ContentMode, DayStats, Lesson, Rating, Session, Settings, Slide, StudyFile, Subject, Topic } from './types';

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false, lang: 'ar', theme: 'auto', textScale: 1, accessCode: '', examStart: '',
  hoursPerDay: 4, offWeekdays: [], offDates: [], plannedOn: '',
};

export interface GeneratorState {
  running: boolean;
  /** What is being made right now, for the progress line. */
  label: string;
  kind: 'ocr' | 'analyze' | 'lesson' | 'quiz' | 'mock' | 'summary' | '';
  blocked: AiErrorCode | 'other_tab' | '';
  /** Hosted version: files need work, but the student has not started it in this visit. */
  waiting: boolean;
  resumeAt: number;
}

export interface State {
  ready: boolean;
  settings: Settings;
  subjects: Subject[];
  files: StudyFile[];
  topics: Topic[];
  sessions: Session[];
  cards: Card[];
  attempts: Attempt[];
  stats: DayStats[];
  quizIds: Set<string>;
  /** Cloud storage could not be reached, or the last save has not gone through. */
  storage: 'ok' | 'failed' | 'unsaved';
  /** Sync with the student's other devices (our own site only). `at` is the last success. */
  sync: { busy: boolean; error: '' | 'offline' | 'bad_access_code' | 'server'; at: number };
  /** Ids of stored lessons: `${topicId}:${mode}`. */
  lessonIds: Set<string>;
  shortages: Shortage[];
  neededHours: number;
  generator: GeneratorState;
}

let state: State = {
  ready: false, settings: DEFAULT_SETTINGS, subjects: [], files: [], topics: [], sessions: [], lessonIds: new Set(),
  cards: [], attempts: [], stats: [], quizIds: new Set(), storage: 'ok', sync: { busy: false, error: '', at: 0 },
  shortages: [], neededHours: 0,
  generator: { running: false, label: '', kind: '', blocked: '', waiting: false, resumeAt: 0 },
};
const listeners = new Set<() => void>();
/** Counts changes, so a slow read never replaces something newer. */
let version = 0;

export const getState = () => state;
export const setState = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  version++;
  listeners.forEach((l) => l());
};
export const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useStore = () => useSyncExternalStore(subscribe, getState);

type Mirrored = { subjects: Subject; files: StudyFile; topics: Topic; sessions: Session; cards: Card; attempts: Attempt; stats: DayStats };

/** Saves one record and updates the mirror. */
export async function save<K extends keyof Mirrored>(store: K, value: Mirrored[K]): Promise<void> {
  await (await db()).put(store, value as never);
  const list = state[store] as Mirrored[K][];
  const i = list.findIndex((x) => x.id === value.id);
  setState({ [store]: i < 0 ? [...list, value] : list.map((x, j) => (j === i ? value : x)) } as Partial<State>);
}

export async function start(beforePlan: () => Promise<void>): Promise<void> {
  if (HOSTED) {
    try {
      await connect({ problem: (failed) => setState({ storage: failed ? 'unsaved' : 'ok' }), remote: () => void mirror() });
    } catch (e) {
      console.error(e);
      return setState({ ready: true, storage: 'failed' });
    }
  }
  await mirror();
  await beforePlan();
  await ensurePlan();
}

export async function load(): Promise<void> {
  await mirror();
  await ensurePlan();
}

/** Reads everything from storage into memory. */
export async function mirror(attempt = 0): Promise<void> {
  const d = await db();
  const before = version;
  const [settings, subjects, files, topics, sessions, lessonIds, cards, attempts, stats, quizIds] = await Promise.all([
    d.get('settings', 'main'), d.getAll('subjects'), d.getAll('files'), d.getAll('topics'), d.getAll('sessions'), d.getAllKeys('lessons'),
    d.getAll('cards'), d.getAll('attempts'), d.getAll('stats'), d.getAllKeys('quizzes'),
  ]);
  if (version !== before && attempt < 5) return mirror(attempt + 1);
  setState({
    cards, attempts, stats, quizIds: new Set(quizIds),
    ready: true, settings: { ...DEFAULT_SETTINGS, ...settings }, files: files.sort((a, b) => a.createdAt - b.createdAt),
    subjects: subjects.map((s) => ({ ...s, quizMode: s.quizMode ?? s.mode })).sort((a, b) => a.createdAt - b.createdAt), topics, sessions, lessonIds: new Set(lessonIds),
  });
}

export async function updateSettings(patch: Partial<Settings>, opts = { replan: false }): Promise<void> {
  const settings = { ...state.settings, ...patch };
  await (await db()).put('settings', settings, 'main');
  setState({ settings });
  if (opts.replan) await replan();
}

/** Points and level start again from zero. Lessons, plan and streak stay. */
export const resetPoints = (): Promise<void> =>
  updateSettings({ pointsReset: { at: Date.now(), day: today(), cards: state.stats.find((s) => s.id === today())?.cards ?? 0 } });

// ---------- Plan ----------

export const modes = () => new Map(state.subjects.map((s) => [s.id, s.mode]));
const quizSignals = (done: Session[]) => ({
  // Topics not learned yet are in the plan anyway.
  weak: weakTopics(state.attempts, done).filter((id) => state.topics.some((t) => t.id === id && t.doneOn)),
  cardMinutes: state.cards.length ? cardLoad(visible(state.cards, modes()), today()).minutes : undefined,
});

/** Everything the planner needs, from the current state. */
export function planInput(): PlanInput {
  const { settings, subjects, topics } = state;
  const done = state.sessions.filter((s) => s.doneAt);
  const now = new Date();
  // A day the student has finished stays finished: working ahead never puts new lessons into it.
  const ofToday = state.sessions.filter((s) => s.date === today());
  const closed = settings.plannedOn === today() && ofToday.length > 0 && ofToday.every((s) => s.doneAt);
  return {
    today: today(), subjects, topics, done, examStart: settings.examStart, hoursPerDay: settings.hoursPerDay,
    offWeekdays: settings.offWeekdays, offDates: settings.offDates, ...quizSignals(done),
    minutesLeftToday: closed ? 0 : 24 * 60 - now.getHours() * 60 - now.getMinutes(),
  };
}

/** Rebuilds everything that is not finished yet, from today on. */
export async function replan(): Promise<void> {
  const plan = buildPlan(planInput());
  const fresh = plan.sessions.map((s) => ({ ...s, id: crypto.randomUUID() }));
  const d = await db();
  const tx = d.transaction(['sessions', 'settings'], 'readwrite');
  for (const s of state.sessions) if (!s.doneAt) void tx.objectStore('sessions').delete(s.id);
  for (const s of fresh) void tx.objectStore('sessions').put(s);
  const next = { ...state.settings, plannedOn: today() };
  void tx.objectStore('settings').put(next, 'main');
  await tx.done;
  setState({ sessions: [...state.sessions.filter((s) => s.doneAt), ...fresh], settings: { ...state.settings, plannedOn: next.plannedOn }, shortages: plan.shortages, neededHours: plan.neededHours });
}

/** On a new day, missed sessions are spread over the days that remain. */
export async function ensurePlan(): Promise<void> {
  if (!state.settings.onboarded || !state.topics.length) return;
  if (state.settings.plannedOn !== today()) return replan();
  // Same day: keep the plan as it is, only recompute the warning.
  const planned = new Set(state.sessions.filter((s) => !s.doneAt).flatMap((s) => s.topicIds));
  const p = buildPlan({ ...planInput(), minutesLeftToday: undefined });
  setState({ shortages: p.shortages.filter((x) => x.topicIds.some((id) => !planned.has(id))), neededHours: p.neededHours });
}

export const sessionsOn = (sessions: Session[], day: string): Session[] =>
  sessions.filter((s) => s.date === day).sort((a, b) => (a.doneAt ?? Infinity) - (b.doneAt ?? Infinity) || a.order - b.order);

export async function toggleSession(id: string): Promise<void> {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  const { doneAt, ...rest } = s;
  await save('sessions', doneAt ? rest : { ...s, doneAt: Date.now() });
  if (s.kind !== 'learn') return;
  const topic = state.topics.find((t) => t.id === s.topicIds[0]);
  if (!topic) return;
  const open = state.sessions.some((x) => x.kind === 'learn' && !x.doneAt && x.topicIds[0] === topic.id);
  const doneOn = open ? '' : today();
  if (topic.doneOn !== doneOn) await save('topics', { ...topic, doneOn });
  if (doneOn) await activateCards(topic.id);
}

// ---------- Cards and quizzes ----------

const examDay = (subjectId: string) => {
  const s = state.subjects.find((x) => x.id === subjectId);
  return s ? examOf(s, state.settings.examStart) : '';
};

/** Cards start the day after the topic was learned, or today when the exam is tomorrow. */
async function activateCards(topicId: string): Promise<void> {
  for (const c of state.cards.filter((x) => x.topicId === topicId && !x.due)) {
    await save('cards', { ...c, due: examDay(c.subjectId) === addDays(today(), 1) ? today() : addDays(today(), 1) });
  }
}

/** Replaces the AI cards of a lesson. The student's own and edited cards are kept. */
export async function saveCards(lesson: Lesson, topic: Topic): Promise<void> {
  const d = await db();
  const old = state.cards.filter((c) => !c.own && c.topicId === topic.id && c.mode === lesson.mode);
  for (const c of old) await d.delete('cards', c.id);
  setState({ cards: state.cards.filter((c) => !old.includes(c)) });
  for (const c of cardsFromLesson(lesson, topic)) await save('cards', c);
  if (topic.doneOn) await activateCards(topic.id);
}

export async function rateCard(card: Card, rating: Rating): Promise<void> {
  await save('cards', rate(card, rating, today(), examDay(card.subjectId)));
  const s = state.stats.find((x) => x.id === today());
  await save('stats', { id: today(), cards: (s?.cards ?? 0) + 1 });
}

export async function removeCard(id: string): Promise<void> {
  await (await db()).delete('cards', id);
  setState({ cards: state.cards.filter((c) => c.id !== id) });
}

/** Saves a finished quiz. The plan changes only when a topic became weak or recovered. */
export async function saveAttempt(attempt: Attempt): Promise<void> {
  const done = state.sessions.filter((s) => s.doneAt);
  const before = weakTopics(state.attempts, done).join();
  await save('attempts', attempt);
  if (weakTopics(state.attempts, done).join() !== before) await replan();
}

/** Marks a topic finished from its lesson, whatever the plan said. */
export async function setTopicDone(id: string, done: boolean): Promise<void> {
  const topic = state.topics.find((t) => t.id === id);
  if (!topic) return;
  for (const s of state.sessions) {
    if (done && s.kind === 'learn' && s.topicIds[0] === id && s.date >= today() && !s.doneAt) await save('sessions', { ...s, doneAt: Date.now() });
  }
  await save('topics', { ...topic, doneOn: done ? today() : '' });
  if (done) await activateCards(id);
  await replan();
}

// ---------- Subjects and files ----------

export async function addSubject(input: { name: string; examDate: string; mode: ContentMode; quizMode: ContentMode }): Promise<Subject> {
  const subject: Subject = { id: crypto.randomUUID(), createdAt: Date.now(), ...input };
  await save('subjects', subject);
  return subject;
}

/** Reads a file on the device and stores it. Nothing is saved if reading fails. */
export async function addFile(subjectId: string, file: File, onProgress: (done: number, total: number) => void): Promise<void> {
  const data = await file.arrayBuffer().catch(() => { throw new ExtractError('corrupt'); });
  const { kind, slides } = await extractSlides(file.name, data, onProgress);
  const id = crypto.randomUUID();
  const record: StudyFile = {
    id, subjectId, name: file.name.replace(/\.(pdf|pptx)$/i, ''), kind, size: file.size, slideCount: slides.length,
    status: slides.some((s) => s.image) ? 'ocr' : 'analyze', summaries: {}, createdAt: Date.now(),
  };
  const tx = (await db()).transaction(['files', 'slides', 'slideImages', 'originals'], 'readwrite');
  void tx.objectStore('files').put(record);
  void tx.objectStore('originals').put({ id, data });
  for (const s of slides) {
    const key = `${id}:${s.n}`;
    const row: Slide = { id: key, fileId: id, n: s.n, text: s.text, needsOcr: !!s.image };
    void tx.objectStore('slides').put(row);
    if (s.image) void tx.objectStore('slideImages').put({ id: key, fileId: id, ...s.image });
  }
  await tx.done;
  setState({ files: [...state.files, record] });
}

export async function removeFile(id: string): Promise<void> {
  const subjectId = state.files.find((f) => f.id === id)?.subjectId;
  const topicIds = state.topics.filter((t) => t.fileId === id).map((t) => t.id);
  const d = await db();
  const tx = d.transaction(['files', 'slides', 'slideImages', 'originals', 'topics', 'lessons', 'cards', 'quizzes'], 'readwrite');
  const cards = state.cards.filter((c) => topicIds.includes(c.topicId));
  const quizzes = [...state.quizIds].filter((k) => k.startsWith(`mock-${id}:`) || topicIds.includes(k.split(':')[0]));
  for (const c of cards) void tx.objectStore('cards').delete(c.id);
  for (const k of quizzes) void tx.objectStore('quizzes').delete(k);
  void tx.objectStore('files').delete(id);
  void tx.objectStore('originals').delete(id);
  for (const store of ['slides', 'slideImages'] as const) {
    for (const key of await tx.objectStore(store).index('fileId').getAllKeys(id)) void tx.objectStore(store).delete(key);
  }
  for (const t of topicIds) {
    void tx.objectStore('topics').delete(t);
    for (const key of await tx.objectStore('lessons').index('topicId').getAllKeys(t)) void tx.objectStore('lessons').delete(key);
  }
  await tx.done;
  setState({ files: state.files.filter((f) => f.id !== id), topics: state.topics.filter((t) => t.fileId !== id),
    cards: state.cards.filter((c) => !cards.includes(c)), quizIds: new Set([...state.quizIds].filter((k) => !quizzes.includes(k))),
  });
  if (subjectId) await removeLeftovers(subjectId);
}

/**
 * Deletes finished sessions, results and cards whose subject or topics are gone.
 * Call it only when the data is complete: in the middle of a sync a topic may simply not have arrived yet.
 */
export async function removeLeftovers(subjectId = ''): Promise<boolean> {
  const mine = (x: { subjectId: string }) => !subjectId || x.subjectId === subjectId;
  const topics = new Set(state.topics.map((t) => t.id));
  const subjects = new Set(state.subjects.map((s) => s.id));
  const sessions = state.sessions.filter((s) => mine(s) && (!subjects.has(s.subjectId) || !s.topicIds.some((id) => topics.has(id))));
  const attempts = state.attempts.filter((a) => mine(a) && (!subjects.has(a.subjectId) || (!!a.topicId && !topics.has(a.topicId))));
  const cards = state.cards.filter((c) => mine(c) && !topics.has(c.topicId));
  if (!sessions.length && !attempts.length && !cards.length) return false;
  const tx = (await db()).transaction(['sessions', 'attempts', 'cards'], 'readwrite');
  for (const s of sessions) void tx.objectStore('sessions').delete(s.id);
  for (const a of attempts) void tx.objectStore('attempts').delete(a.id);
  for (const c of cards) void tx.objectStore('cards').delete(c.id);
  await tx.done;
  const gone = new Set<string>([...sessions, ...attempts, ...cards].map((x) => x.id));
  setState({
    sessions: state.sessions.filter((x) => !gone.has(x.id)), attempts: state.attempts.filter((x) => !gone.has(x.id)), cards: state.cards.filter((x) => !gone.has(x.id)),
  });
  return true;
}

/** Removes the subject and everything that belongs to it, finished lessons included. */
export async function removeSubject(id: string): Promise<void> {
  for (const f of state.files.filter((x) => x.subjectId === id)) await removeFile(f.id);
  await (await db()).delete('subjects', id);
  setState({ subjects: state.subjects.filter((s) => s.id !== id) });
  await removeLeftovers(id);
  await replan();
}

export async function wipeAll(): Promise<void> {
  const d = await db();
  if (HOSTED) {
    for (const s of [...DATA_STORES, 'slideImages', 'originals', 'settings'] as const) await d.clear(s);
    return;
  }
  // All at once, with the sync state: a half-empty device must never look like the student deleted things.
  const all = [...DATA_STORES, 'slideImages', 'originals', 'settings', 'sync'] as const;
  const tx = d.transaction(all, 'readwrite');
  for (const s of all) void tx.objectStore(s).clear();
  await tx.done;
}
