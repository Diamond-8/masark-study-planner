/** Points, streak and progress are derived from finished sessions, so undoing one always stays consistent. */
import { addDays, toDay, weekday } from './dates';
import { learnedMinutes } from './planner';
import type { Attempt, Day, DayStats, Session, Settings, Topic } from './types';

const DAY_BONUS = 50;

/** Days where something was planned and everything planned is finished, with the moment the last part was done. */
const completeDays = (sessions: Session[]): Map<Day, number> => {
  const open = new Set(sessions.filter((s) => !s.doneAt).map((s) => s.date));
  const days = new Map<Day, number>();
  for (const s of sessions) if (s.doneAt && !open.has(s.date)) days.set(s.date, Math.max(days.get(s.date) ?? 0, s.doneAt));
  return days;
};

export const pointsFor = (s: Session): number => s.minutes;

const POINTS = { card: 2, answer: 5, retry: 2 };
export const attemptPoints = (a: Attempt): number =>
  Math.round(a.answers.reduce((n, x) => n + x.score, 0) * (a.kind === 'retry' ? POINTS.retry : POINTS.answer));

export function totalPoints(sessions: Session[], attempts: Attempt[] = [], stats: DayStats[] = [], reset?: Settings['pointsReset']): number {
  const since = reset?.at ?? 0;
  const cards = (s: DayStats) => (!reset || s.id > reset.day ? s.cards : s.id === reset.day ? Math.max(0, s.cards - reset.cards) : 0);
  return attempts.filter((a) => a.at > since).reduce((n, a) => n + attemptPoints(a), 0)
    + stats.reduce((n, s) => n + cards(s) * POINTS.card, 0)
    + sessions.filter((s) => (s.doneAt ?? 0) > since).reduce((n, s) => n + pointsFor(s), 0)
    + [...completeDays(sessions).values()].filter((at) => at > since).length * DAY_BONUS;
}

/** Each level needs a little more than the one before: 200, 400, 600... */
export function levelOf(points: number): { level: number; into: number; size: number } {
  let level = 1;
  let rest = points;
  while (rest >= level * 200) rest -= level++ * 200;
  return { level, into: rest, size: level * 200 };
}

/** Consecutive days with study. Days off never break it, and today counts once something is done, even a later day's lesson. */
export function streak(sessions: Session[], settings: Settings, today: Day, otherDays: Day[] = []): number {
  const active = new Set([...sessions.filter((s) => s.doneAt).flatMap((s) => [s.date, toDay(new Date(s.doneAt!))]), ...otherDays]);
  const first = [...active].sort()[0];
  if (!first) return 0;
  let count = active.has(today) ? 1 : 0;
  for (let d = addDays(today, -1); d >= first; d = addDays(d, -1)) {
    if (active.has(d)) count++;
    else if (!settings.offWeekdays.includes(weekday(d)) && !settings.offDates.includes(d)) break;
  }
  return count;
}

/** Share of learning minutes finished, 0..1. */
export function progressOf(topics: Topic[], sessions: Session[]): number {
  const total = topics.reduce((n, t) => n + t.minutes, 0);
  if (!total) return 0;
  const done = sessions.filter((s) => s.doneAt);
  return topics.reduce((n, t) => n + (t.doneOn ? t.minutes : Math.min(t.minutes * 0.95, learnedMinutes(t.id, done))), 0) / total;
}

/** Below this share of correct answers a topic needs another look. */
const WEAK_BELOW = 0.6;
const RECENT_ANSWERS = 8;

export interface Mastery { score: number; count: number; lastOn: Day }

/** How well each topic went in its most recent answers, from quizzes and mock exams together. */
export function masteryOf(attempts: Attempt[]): Map<string, Mastery> {
  const recent = new Map<string, { scores: number[]; lastOn: Day }>();
  for (const a of [...attempts].sort((x, y) => y.at - x.at)) {
    for (const x of a.answers) {
      const entry = recent.get(x.question.topicId) ?? { scores: [], lastOn: a.date };
      if (entry.scores.length < RECENT_ANSWERS) entry.scores.push(x.score);
      recent.set(x.question.topicId, entry);
    }
  }
  return new Map([...recent].map(([id, r]) => [id, { score: r.scores.reduce((a, b) => a + b, 0) / r.scores.length, count: r.scores.length, lastOn: r.lastOn }]));
}

export const isWeak = (m: Mastery | undefined): boolean => !!m && m.count >= 2 && m.score < WEAK_BELOW;

/** Weak topics that have not been strengthened since the result that showed it. */
export function weakTopics(attempts: Attempt[], sessions: Session[]): string[] {
  return [...masteryOf(attempts)]
    .filter(([id, m]) => {
      if (!isWeak(m)) return false;
      const last = Math.max(0, ...attempts.filter((a) => a.answers.some((x) => x.question.topicId === id)).map((a) => a.at));
      return !sessions.some((s) => s.kind === 'weak' && s.topicIds[0] === id && (s.doneAt ?? 0) > last);
    })
    .sort((a, b) => a[1].score - b[1].score)
    .map(([id]) => id);
}
