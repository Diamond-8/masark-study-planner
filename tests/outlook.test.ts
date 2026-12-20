import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/dates';
import { outlooks, safeHours } from '../src/lib/outlook';
import { buildPlan, type PlanInput } from '../src/lib/planner';
import type { Session, Subject, Topic } from '../src/lib/types';

const START = '2026-12-20';
const EXAMS = ['2027-01-11', '2027-01-13', '2027-01-15'];
const subjects = EXAMS.map((examDate, i): Subject => ({ id: `s${i}`, name: '', examDate, mode: 'mixed', quizMode: 'mixed', createdAt: 0 }));
const make = (n: number): Topic[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, subjectId: `s${i % 3}`, fileId: 'f', title: '', from: 1, to: 2, difficulty: 3, importance: 2, minutes: 40, order: i, doneOn: '' }));
const input = (n: number, offWeekdays: number[] = []): PlanInput => ({ today: START, subjects, topics: make(n), done: [], examStart: EXAMS[0], hoursPerDay: 2, offWeekdays, offDates: [], cardMinutes: 10 });

/** Lives through the whole period day by day with fixed hours. Returns topics not learned before their exam. */
function live(base: PlanInput, hours: number, speed: number, skip: number[] = []): number {
  let topics = base.topics;
  const done: Session[] = [];
  for (let d = 0; d < 26; d++) {
    const today = addDays(START, d);
    if (skip.includes(d)) continue;
    const plan = buildPlan({ ...base, today, topics, done, hoursPerDay: hours });
    let used = 0;
    for (const s of plan.sessions.filter((x) => x.date === today)) {
      const real = s.kind === 'learn' ? s.minutes * speed : s.minutes;
      if (used + real > hours * 60 + 10) break; // the student stops when the time is up
      used += real;
      done.push({ ...s, id: `${d}-${s.id}`, doneAt: d * 1000 + used });
      if (s.kind === 'learn' && !plan.sessions.some((x) => x.kind === 'learn' && x.topicIds[0] === s.topicIds[0] && !done.some((y) => y.id === `${d}-${x.id}`))) {
        topics = topics.map((t) => (t.id === s.topicIds[0] ? { ...t, doneOn: today } : t));
      }
    }
  }
  return topics.filter((t) => !t.doneOn || t.doneOn >= EXAMS[Number(t.subjectId[1])]).length;
}

describe('safeHours', () => {
  it('keeps its promise for small and large courses, with and without days off', () => {
    for (const n of [9, 24, 45, 70, 100]) for (const off of [[], [5, 6]]) {
      const base = input(n, off);
      const hours = safeHours(base)!;
      expect(hours, `${n} topics`).not.toBeNull();
      expect(live(base, hours, 1), `${n} topics at ${hours} h`).toBe(0);
      expect(live(base, hours, 1.15), `${n} topics, 15% slower`).toBe(0);
      expect(live(base, hours, 1, [3, 8]), `${n} topics, two missed days`).toBe(0);
    }
  });
  it('grows with the material and shrinks without days off', () => {
    const h = [9, 24, 45, 70].map((n) => safeHours(input(n))!);
    expect([...h].sort((a, b) => a - b)).toEqual(h);
    expect(safeHours(input(45, [5, 6]))!).toBeGreaterThanOrEqual(safeHours(input(45))!);
  });
  it('admits when nothing is enough', () => {
    expect(safeHours({ ...input(90), today: addDays(START, 20) })).toBeNull();
  });
});

it('shows the slack before each exam', () => {
  const plan = buildPlan(input(9));
  expect(outlooks(subjects, make(9), plan.sessions, [], EXAMS[0], START).every((o) => o.state === 'ok' && o.spare > 10)).toBe(true);
  expect(outlooks(subjects, make(9), plan.sessions, ['s1'], EXAMS[0], START)[1].state).toBe('short');
});
