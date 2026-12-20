/** The rules of device sync that need no storage or network, so they can be tested alone. */
import type { Card, DayStats, Session, Settings, StudyFile, Subject, Topic } from './types';

/** Sent in this order, so another device never sees a topic before its file, or a plan before its topics. */
const ORDER = ['subjects', 'files', 'slides', 'topics', 'lessons', 'cards', 'quizzes', 'attempts', 'stats', 'sessions', 'settings', 'plan'];
export const isKnown = (k: string) => ORDER.includes(storeOf(k));
export const storeOf = (k: string) => k.slice(0, k.indexOf('/'));
export const idOf = (k: string) => k.slice(k.indexOf('/') + 1);
export const byOrder = (a: string, b: string) => ORDER.indexOf(storeOf(a)) - ORDER.indexOf(storeOf(b));

/** 53-bit string hash (cyrb53). Synchronous, so it can run inside an IndexedDB transaction. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Study settings follow the student. Appearance and the access code belong to one device. */
export type SharedSettings = Pick<Settings, 'examStart' | 'hoursPerDay' | 'offWeekdays' | 'offDates' | 'pointsReset'>;
export const sharedSettings = (s: Settings): SharedSettings =>
  ({ examStart: s.examStart, hoursPerDay: s.hoursPerDay, offWeekdays: s.offWeekdays, offDates: s.offDates, pointsReset: s.pointsReset });

/** Unfinished sessions are rebuilt all the time, so together they count as one row. */
export interface PlanRow { on: string; sessions: Session[] }
export const planRow = (on: string, sessions: Session[]): PlanRow =>
  ({ on, sessions: sessions.filter((s) => !s.doneAt).sort((a, b) => (a.id < b.id ? -1 : 1)) });

/** The same row was changed on two devices since they last met. Never loses finished work. */
export function merge(store: string, mine: any, theirs: any): any {
  switch (store) {
    case 'topics': {
      const [m, t] = [mine as Topic, theirs as Topic];
      return { ...t, doneOn: t.doneOn || m.doneOn };
    }
    case 'cards': {
      const [m, t] = [mine as Card, theirs as Card];
      const latest = m.reps > t.reps || (m.reps === t.reps && m.lastOn > t.lastOn) ? m : t;
      const text = m.own && !t.own ? m : t; // an edited card wins over the generated one
      return { ...text, due: latest.due || m.due || t.due, interval: latest.interval, ease: latest.ease, reps: latest.reps, lastOn: latest.lastOn };
    }
    case 'stats': return { ...theirs, cards: Math.max((mine as DayStats).cards, (theirs as DayStats).cards) };
    case 'files': {
      const [m, t] = [mine as StudyFile, theirs as StudyFile];
      return { ...(m.status === 'ready' && t.status !== 'ready' ? m : t), summaries: { ...m.summaries, ...t.summaries }, summaryBlocks: t.summaryBlocks ?? m.summaryBlocks };
    }
    case 'subjects': return mine as Subject;
    case 'settings': {
      const [m, t] = [mine as SharedSettings, theirs as SharedSettings];
      return { ...m, pointsReset: (t.pointsReset?.at ?? 0) > (m.pointsReset?.at ?? 0) ? t.pointsReset : m.pointsReset };
    }
    default: return theirs;
  }
}

/** An unfinished lesson of a topic that was finished on another device. */
export const planIsStale = (sessions: Session[], topics: Topic[]): boolean => {
  const byId = new Map(topics.map((t) => [t.id, t]));
  return sessions.some((s) => !s.doneAt && (s.kind === 'learn' ? !!byId.get(s.topicIds[0])?.doneOn || !byId.has(s.topicIds[0]) : false));
};
