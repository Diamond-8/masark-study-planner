/** Answers two questions: are the chosen hours enough, and how much slack is left before each exam? */
import { daysBetween } from './dates';
import { buildPlan, examOf, type PlanInput } from './planner';
import type { Day, Session, Subject, Topic } from './types';

/** Estimates can be wrong, so hours count as enough only if topics may take this much longer. */
const MARGIN = 1.25;
/** Days that should stay free of new topics before each exam. */
const SAFE_DAYS = 3;
const MAX_HOURS = 14;

export interface Outlook {
  subject: Subject;
  exam: Day;
  /** Last day with new material, '' when everything is learned. */
  learnedBy: Day | '';
  /** Full days between the end of new material and the exam. */
  spare: number;
  state: 'ok' | 'tight' | 'short';
}

export function outlooks(subjects: Subject[], topics: Topic[], sessions: Session[], shortIds: string[], examStart: Day, today: Day): Outlook[] {
  return subjects.flatMap((subject): Outlook[] => {
    const exam = examOf(subject, examStart);
    if (!exam || exam < today || !topics.some((t) => t.subjectId === subject.id)) return [];
    const learnedBy = sessions.filter((s) => s.kind === 'learn' && !s.doneAt && s.subjectId === subject.id).map((s) => s.date).sort().at(-1) ?? '';
    const spare = learnedBy ? Math.max(0, daysBetween(learnedBy, exam) - 1) : daysBetween(today, exam);
    return [{ subject, exam, learnedBy, spare, state: shortIds.includes(subject.id) ? 'short' : learnedBy && spare < SAFE_DAYS ? 'tight' : 'ok' }];
  }).sort((a, b) => a.exam.localeCompare(b.exam));
}

/** True when everything fits with the margin and new topics end a few days before every exam. */
function isSafe(input: PlanInput, hoursPerDay: number): boolean {
  const topics = input.topics.map((t) => (t.doneOn ? t : { ...t, minutes: Math.ceil(t.minutes * MARGIN) }));
  const plan = buildPlan({ ...input, topics, hoursPerDay });
  if (plan.shortages.length) return false;
  return outlooks(input.subjects, topics, plan.sessions, [], input.examStart, input.today).every((o) => {
    // With an exam only days away, full slack is impossible; ask for a share of what is left.
    const wanted = Math.min(SAFE_DAYS, Math.floor(daysBetween(input.today, o.exam) / 5));
    return !o.learnedBy || o.spare >= wanted;
  });
}

/** Smallest safe number of hours per day, in half hours. null when not even the maximum is enough. */
export function safeHours(input: PlanInput): number | null {
  // Days hold whole lessons, so a number can fit by luck while a slightly larger one
  // does not. Count it only when the next two half hours work as well.
  let streak = 0;
  for (let half = 1; half <= MAX_HOURS * 2; half++) {
    streak = isSafe(input, half / 2) ? streak + 1 : 0;
    if (streak === 3) return (half - 2) / 2;
  }
  return null;
}

/** How many lessons a day that schedule means, on days with new lessons. */
export function lessonsPerDay(input: PlanInput, hoursPerDay: number): number {
  const learn = buildPlan({ ...input, hoursPerDay }).sessions.filter((s) => s.kind === 'learn');
  return Math.max(1, Math.round(learn.length / Math.max(1, new Set(learn.map((s) => s.date)).size)));
}
