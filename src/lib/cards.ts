/** Spaced repetition for flashcards, squeezed to fit the days that remain before the exam. */
import { addDays, daysBetween } from './dates';
import type { Card, ContentMode, Day, Lesson, Rating, Topic } from './types';

/** Average time for one card, used to plan the day. */
export const SECONDS_PER_CARD = 20;

const FRESH = { due: '' as const, interval: 0, ease: 2.3, reps: 0, lastOn: '' as const };

/** Cards need no extra AI request: the lesson already holds what to memorise and understand. */
export function cardsFromLesson(lesson: Lesson, topic: Topic): Card[] {
  const make = (kind: string, i: number, front: string, back: string, slides: number[], ar?: Card['ar']): Card => ({
    id: `${lesson.id}:${kind}${i}`, subjectId: topic.subjectId, topicId: topic.id, mode: lesson.mode, own: false, front, back, slides, ...(ar && { ar }), ...FRESH,
  });
  return [
    ...lesson.mustMemorize.map((m, i) => make('m', i, m.term, m.content, m.slides, m.ar && { front: m.ar.term, back: m.ar.content })),
    ...lesson.mustUnderstand.map((u, i) => make('u', i, u.concept, u.why, u.slides, u.ar && { front: u.ar.concept, back: u.ar.why })),
  ];
}

export const newCard = (topic: Topic, mode: ContentMode, front: string, back: string): Card =>
  ({ id: crypto.randomUUID(), subjectId: topic.subjectId, topicId: topic.id, mode, own: true, front, back, slides: [], ...FRESH });

/** Next state after a rating. "again" keeps the card in today's pile. */
export function rate(card: Card, rating: Rating, today: Day, exam: Day | ''): Card {
  let { interval, ease } = card;
  if (rating === 'again') { interval = 0; ease = Math.max(1.3, ease - 0.2); }
  else if (interval < 1) interval = { hard: 1, good: 2, easy: 4 }[rating];
  else if (rating === 'hard') { interval = Math.max(interval + 0.5, interval * 1.2); ease = Math.max(1.3, ease - 0.15); }
  else { interval *= rating === 'easy' ? ease * 1.3 : ease; if (rating === 'easy') ease += 0.15; }
  if (exam > today) {
    // Never wait longer than half the remaining time, and see every card by the day before the exam.
    const left = daysBetween(today, exam);
    if (interval > 0) interval = Math.min(interval, Math.max(1, left / 2));
    if (left === 1 && rating !== 'again') return { ...card, interval, ease, reps: card.reps + 1, lastOn: today, due: exam };
  }
  return { ...card, interval, ease, reps: card.reps + 1, lastOn: today, due: addDays(today, Math.round(interval)) };
}

/** Cards in both languages, the student's own, and older cards in the subject's language. */
export const isShown = (c: Card, mode: ContentMode | undefined): boolean => c.own || !!c.ar || c.mode === mode;
export const visible = (cards: Card[], modes: Map<string, ContentMode>): Card[] =>
  cards.filter((c) => isShown(c, modes.get(c.subjectId)));

export const dueCards = (cards: Card[], today: Day): Card[] =>
  cards.filter((c) => c.due && c.due <= today).sort((a, b) => a.due.localeCompare(b.due) || a.ease - b.ease);

/** Today's card work: what is left and what is already done. */
export function cardLoad(cards: Card[], today: Day) {
  const left = dueCards(cards, today).length;
  const done = cards.filter((c) => c.lastOn === today && c.due > today).length;
  return { left, done, minutes: Math.ceil(((left + done) * SECONDS_PER_CARD) / 300) * 5 };
}
