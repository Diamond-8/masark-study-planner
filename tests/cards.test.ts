import { describe, expect, it } from 'vitest';
import { cardLoad, cardsFromLesson, dueCards, rate } from '../src/lib/cards';
import { addDays } from '../src/lib/dates';
import { buildPlan } from '../src/lib/planner';
import { attemptPoints, isWeak, masteryOf, totalPoints, weakTopics } from '../src/lib/progress';
import { grading, quiz, quizKey } from '../src/lib/prompts';
import type { Attempt, Card, Lesson, Session, Topic } from '../src/lib/types';

const T = '2026-12-20';
const EXAM = '2027-01-11';
const topic = { id: 't', subjectId: 's', fileId: 'f', title: 'x', from: 1, to: 9, difficulty: 3, importance: 2, minutes: 40, order: 0, doneOn: '' } as Topic;
const lesson = { id: 't:mixed', topicId: 't', mode: 'mixed', mustMemorize: [{ term: 'a', content: 'b', slides: [1] }], mustUnderstand: [{ concept: 'c', why: 'd', slides: [] }] } as unknown as Lesson;
const card = cardsFromLesson(lesson, topic)[0];

describe('cards', () => {
  it('come from the lesson', () => expect(cardsFromLesson(lesson, topic).map((c) => c.front)).toEqual(['a', 'c']));
  it('keep "again" in today and space better ratings further', () => {
    expect(rate(card, 'again', T, EXAM).due).toBe(T);
    const due = (['hard', 'good', 'easy'] as const).map((r) => rate(card, r, T, EXAM).due);
    expect(due).toEqual([addDays(T, 1), addDays(T, 2), addDays(T, 4)]);
  });
  it('always come back before the exam', () => {
    let c: Card = card;
    let day = T;
    for (let i = 0; i < 40 && day < addDays(EXAM, -1); i++) {
      c = rate(c, 'easy', day, EXAM);
      expect(c.due > day && c.due < EXAM).toBe(true);
      day = c.due;
    }
    expect(rate(c, 'good', addDays(EXAM, -1), EXAM).due).toBe(EXAM);
  });
  it('count today’s load', () => {
    const cards = [{ ...card, due: T }, { ...card, due: addDays(T, 3), lastOn: T }, { ...card, due: '' as const }];
    expect(cardLoad(cards, T)).toEqual({ left: 1, done: 1, minutes: 5 });
    expect(dueCards(cards, T).length).toBe(1);
  });
});

const attempt = (at: number, scores: number[], kind: Attempt['kind'] = 'topic'): Attempt => ({
  id: String(at), subjectId: 's', kind, topicId: 't', mode: 'en', date: T, at,
  answers: scores.map((score, i) => ({ question: { id: String(i), topicId: 't' } as never, given: 0, score })),
});

describe('weak topics', () => {
  it('appear after poor results and clear after a strengthening session or better results', () => {
    const bad = attempt(1, [0, 0, 1, 0]);
    expect(weakTopics([bad], [])).toEqual(['t']);
    const done = { kind: 'weak', topicIds: ['t'], doneAt: 5 } as Session;
    expect(weakTopics([bad], [done])).toEqual([]);
    expect(weakTopics([bad, attempt(9, [0, 0])], [done])).toEqual(['t']);
    expect(isWeak(masteryOf([bad, attempt(2, [1, 1, 1, 1, 1, 1])]).get('t'))).toBe(false);
  });
  it('get a session in the plan, and cards reserve time', () => {
    const p = buildPlan({
      today: T, subjects: [{ id: 's', name: 's', examDate: EXAM, mode: 'mixed', quizMode: 'mixed', createdAt: 0 }],
      topics: [{ ...topic, doneOn: T }, ...Array.from({ length: 20 }, (_, i) => ({ ...topic, id: `n${i}`, order: i + 1 }))],
      done: [], examStart: EXAM, hoursPerDay: 2, offWeekdays: [], offDates: [], weak: ['t'], cardMinutes: 15,
    });
    expect(p.sessions[0]).toMatchObject({ kind: 'weak', topicIds: ['t'], date: T });
    expect(p.sessions.filter((s) => s.date === T).reduce((n, s) => n + s.minutes, 0)).toBeLessThanOrEqual(105);
  });
  it('earn points', () => {
    expect(attemptPoints(attempt(1, [1, 0.5, 0]))).toBe(8);
    expect(totalPoints([], [attempt(1, [1])], [{ id: T, cards: 10 }])).toBe(25);
  });
});

describe('quiz validation', () => {
  const base = { type: 'mcq', question: 'What does the scheduler do?', questionAr: 'ماذا يفعل المجدول؟', options: ['a', 'b', 'c', 'd'], answer: 2, model: '', modelAr: '', explanation: 'It picks a process.', explanationAr: 'يختار عملية لتنفيذها.', slides: [3, 99] };
  const q = (o: { options?: string[]; [k: string]: unknown }) => ({ ...base, ...o, optionsAr: (o.options ?? base.options).map((x) => `${x}-ع`) });
  it('keeps the right option after shuffling and drops broken questions', () => {
    const out = quiz.parse({ questions: [q({}), q({ answer: 9 }), q({ options: ['a', 'a', 'b'] }), q({ type: 'tf', options: [], answer: 1 }), q({ type: 'tf', answer: 4 }), q({ type: 'short', model: 'm', modelAr: 'ن' }), q({ type: 'short' })] }, 1, 10, () => 't');
    expect(out.map((x) => x.type)).toEqual(['mcq', 'tf', 'short']);
    expect(out[0].options[out[0].answer]).toBe('c');
    expect(out[0].slides).toEqual([3]);
    // The Arabic options keep the order of the English ones.
    expect(out[0].ar!.options).toEqual(out[0].options.map((x) => `${x}-ع`));
    expect(() => quiz.parse({ questions: [1, 2, 3].map(() => ({ ...q({}), questionAr: '' })) }, 1, 10, () => 't')).toThrow();
  });
  it('keeps only the types of the chosen format', () => {
    const list = { questions: [q({}), q({ options: ['e', 'f', 'g'] , answer: 0 }), q({ options: ['h', 'i', 'j'], answer: 1 }), ...[1, 2, 3].map(() => q({ type: 'short', model: 'm', modelAr: 'ن' })), q({ type: 'tf', answer: 0 })] };
    expect(new Set(quiz.parse(list, 1, 10, () => 't', 'mcq').map((x) => x.type))).toEqual(new Set(['mcq']));
    expect(new Set(quiz.parse(list, 1, 10, () => 't', 'classic').map((x) => x.type))).toEqual(new Set(['short']));
    expect(quiz.parse(list, 1, 10, () => 't', 'auto').length).toBe(7);
  });
  it('stores every format apart and both languages together', () => {
    const s = { quizMode: 'mixed' } as never as Parameters<typeof quizKey>[0];
    expect(quizKey(s, 't', 'topic')).toBe('t:bi');
    expect(quizKey({ ...s, quizMode: 'en', quizFormat: 'mixed' }, 'f', 'mock')).toBe('mock-f:bi');
    expect(quizKey({ ...s, quizFormat: 'mcq' }, 't', 'topic')).toBe('t:bi:mcq');
  });
  it('rejects incomplete grading', () => {
    expect(grading.parse({ grades: [{ n: 1, score: 0.5, feedback: 'ok' }] }, 1)[0].score).toBe(0.5);
    expect(() => grading.parse({ grades: [{ n: 1, score: 0.7 }] }, 1)).toThrow();
    expect(() => grading.parse({ grades: [] }, 1)).toThrow();
  });
});
