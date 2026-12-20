import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/dates';
import { buildPlan, OVERRUN, splitBlocks, type PlanInput } from '../src/lib/planner';
import { levelOf, progressOf, streak, totalPoints } from '../src/lib/progress';
import type { Session, Settings, Subject, Topic } from '../src/lib/types';

const T = '2026-12-20'; // a Sunday
const subject = (id: string, examDate: string): Subject => ({ id, name: id, examDate, mode: 'mixed', quizMode: 'mixed', createdAt: 0 });
const topicsOf = (subjectId: string, n: number, minutes = 40, over: Partial<Topic> = {}): Topic[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${subjectId}${i}`, subjectId, fileId: 'f', title: `${i}`, from: 1, to: 2, difficulty: 3, importance: 2, minutes, order: i, doneOn: '', ...over }));
const input = (over: Partial<PlanInput>): PlanInput => ({ today: T, subjects: [], topics: [], done: [], examStart: '2027-01-11', hoursPerDay: 4, offWeekdays: [], offDates: [], ...over });
const perDay = (s: Session[]) => s.reduce<Record<string, number>>((m, x) => ({ ...m, [x.date]: (m[x.date] ?? 0) + x.minutes }), {});

const three = input({
  subjects: [subject('a', '2027-01-11'), subject('b', '2027-01-13'), subject('c', '2027-01-15')],
  topics: [...topicsOf('a', 30), ...topicsOf('b', 30, 55), ...topicsOf('c', 25)], offWeekdays: [5],
});

describe('buildPlan', () => {
  it('covers every topic once, in full, before its exam', () => {
    const { sessions, shortages } = buildPlan(three);
    expect(shortages).toEqual([]);
    for (const t of three.topics) {
      const mine = sessions.filter((s) => s.kind === 'learn' && s.topicIds[0] === t.id);
      expect(mine.reduce((n, s) => n + s.minutes, 0)).toBe(t.minutes);
      expect(mine.every((s) => s.date < three.subjects.find((x) => x.id === t.subjectId)!.examDate)).toBe(true);
    }
  });
  it('never exceeds the daily hours and respects days off', () => {
    const { sessions } = buildPlan(three);
    for (const [day, min] of Object.entries(perDay(sessions))) {
      expect(min).toBeLessThanOrEqual(240 + OVERRUN);
      expect(new Date(`${day}T12:00`).getDay()).not.toBe(5);
    }
  });
  it('gives whole lessons and splits one only when it is longer than a day', () => {
    expect(buildPlan(three).sessions.every((s) => s.part === undefined || s.kind === 'final')).toBe(true);
    const long = buildPlan(input({ subjects: [subject('a', '')], topics: topicsOf('a', 2, 100), hoursPerDay: 1 })).sessions.filter((s) => s.kind === 'learn' && s.topicIds[0] === 'a0');
    expect(long.reduce((n, s) => n + s.minutes, 0)).toBe(100);
    expect(long.map((s) => [s.part, s.parts])).toEqual([[1, 2], [2, 2]]);
  });
  it('puts final revision on the last study day before each exam, after learning', () => {
    const { sessions } = buildPlan(three);
    const final = sessions.filter((s) => s.kind === 'final' && s.subjectId === 'a');
    expect(new Set(final.map((s) => s.date))).toEqual(new Set(['2027-01-10']));
    expect(final.flatMap((s) => s.topicIds).length).toBe(30);
  });
  it('schedules spaced reviews after a topic is learned', () => {
    const { sessions } = buildPlan(three);
    const learned = sessions.find((s) => s.kind === 'learn' && s.topicIds[0] === 'a0')!.date;
    const reviews = sessions.filter((s) => s.kind === 'review' && s.topicIds.includes('a0')).map((s) => s.date);
    expect(reviews.length).toBeGreaterThan(0);
    expect(reviews.every((d) => d > learned)).toBe(true);
  });
  it('warns honestly and keeps the most important topics when time is short', () => {
    const topics = topicsOf('a', 10, 50).map((t, i) => ({ ...t, importance: i >= 5 ? 3 : 1 }));
    const p = buildPlan(input({ subjects: [subject('a', addDays(T, 2))], topics, hoursPerDay: 3 }));
    expect(p.shortages[0].missingMinutes).toBeGreaterThan(0);
    expect(p.neededHours).toBeGreaterThan(3);
    expect(p.shortages[0].topicIds).not.toContain('a5');
    expect(p.sessions.some((s) => s.kind === 'final')).toBe(true);
  });
  it('does not plan finished work again, and counts partly learned topics', () => {
    const topics = topicsOf('a', 2, 100);
    topics[0].doneOn = T;
    const done: Session[] = [{ id: 'x', date: T, order: 0, kind: 'learn', subjectId: 'a', topicIds: ['a1'], minutes: 50, doneAt: 1 }];
    const { sessions } = buildPlan(input({ subjects: [subject('a', '')], topics, done }));
    const learn = sessions.filter((s) => s.kind === 'learn');
    expect(learn.map((s) => [s.topicIds[0], s.minutes, s.part, s.parts])).toEqual([['a1', 50, 2, 2]]);
  });
  it('fits a late start into the minutes left today and respects days finished in advance', () => {
    const base = input({ subjects: [subject('a', '')], topics: topicsOf('a', 20) });
    expect(perDay(buildPlan({ ...base, minutesLeftToday: 45 }).sessions)[T]).toBeLessThanOrEqual(45 + OVERRUN);
    const done: Session[] = [{ id: 'x', date: T, order: 0, kind: 'learn', subjectId: 'a', topicIds: ['a0'], minutes: 240, doneAt: 1 }];
    expect(perDay(buildPlan({ ...base, done }).sessions)[T]).toBeUndefined();
    // A later day that was finished in advance is not filled a second time.
    const ahead = [{ ...done[0], date: '2026-12-21' }];
    expect(perDay(buildPlan({ ...base, done: ahead }).sessions)['2026-12-21']).toBeUndefined();
  });
  it('handles missing data, past exams and an exam tomorrow', () => {
    expect(buildPlan(input({})).sessions).toEqual([]);
    expect(buildPlan(input({ subjects: [subject('a', '')], topics: topicsOf('a', 3), examStart: '' })).sessions).toEqual([]);
    expect(buildPlan(input({ subjects: [subject('a', T)], topics: topicsOf('a', 3) })).sessions).toEqual([]);
    expect(buildPlan(input({ subjects: [subject('a', addDays(T, 1))], topics: topicsOf('a', 3) })).sessions.length).toBeGreaterThan(1);
  });
  it('gives every session a unique id', () => {
    const ids = buildPlan(three).sessions.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('survives many random inputs', () => {
    let seed = 7;
    const r = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const subjects = Array.from({ length: 1 + r(4) }, (_, k) => subject(`s${k}-`, addDays(T, 1 + r(30))));
      const topics = subjects.flatMap((s) => topicsOf(s.id, r(40), 15 + r(22) * 5));
      const hoursPerDay = 0.5 + r(16) / 2;
      const p = buildPlan(input({ subjects, topics, hoursPerDay, offWeekdays: [r(7), r(7)] }));
      for (const m of Object.values(perDay(p.sessions))) expect(m).toBeLessThanOrEqual(hoursPerDay * 60 + OVERRUN);
      expect(p.sessions.every((s) => s.minutes > 0 && s.topicIds.length > 0)).toBe(true);
      const learned = p.sessions.filter((s) => s.kind === 'learn').reduce((n, s) => n + s.minutes, 0);
      const missing = p.shortages.reduce((n, s) => n + s.missingMinutes, 0);
      expect(learned + missing).toBe(topics.reduce((n, t) => n + t.minutes, 0));
    }
  });
});

it('splits blocks without losing minutes', () => {
  for (let m = 15; m <= 240; m++) {
    const b = splitBlocks(m);
    expect(b.reduce((a, x) => a + x, 0)).toBe(m);
    expect(Math.max(...b)).toBeLessThanOrEqual(54);
  }
});

describe('progress', () => {
  const s = (date: string, doneAt?: number): Session => ({ id: date, date, order: 0, kind: 'learn', subjectId: 'a', topicIds: ['a0'], minutes: 20, doneAt });
  const settings = { offWeekdays: [5], offDates: [] } as unknown as Settings;
  it('keeps the streak over a day off and breaks it on a missed day', () => {
    expect(streak([s('2026-12-17', 1), s('2026-12-19', 1)], settings, T)).toBe(2);
    expect(streak([s('2026-12-16', 1), s('2026-12-19', 1)], settings, T)).toBe(1);
    expect(streak([], settings, T)).toBe(0);
  });
  it('counts points with a bonus for complete days', () => {
    expect(totalPoints([s(T, 1)])).toBe(70);
    expect(totalPoints([s(T, 1), { ...s(T), id: 'z' }])).toBe(20);
    // After a reset only new work counts, also within the same day.
    const reset = { at: 5, day: T, cards: 4 };
    expect(totalPoints([s(T, 1)], [], [{ id: T, cards: 4 }], reset)).toBe(0);
    expect(totalPoints([s(T, 1), { ...s(T, 9), id: 'y' }], [], [{ id: T, cards: 6 }], reset)).toBe(20 + 50 + 4);
    expect(levelOf(650)).toEqual({ level: 3, into: 50, size: 600 });
  });
  it('measures progress by minutes', () => {
    expect(progressOf(topicsOf('a', 2), [s(T, 1)])).toBeCloseTo(0.25);
    expect(progressOf([], [])).toBe(0);
  });
});
