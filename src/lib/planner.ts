/**
 * Plan builder. Pure and deterministic: the same inputs always give the same
 * plan, it needs no AI, and finished sessions are never touched.
 *
 * Each day, in order:
 *   1. Final revision for a subject whose exam is the next study day
 *   2. Weak topics from quiz results, then spaced reviews (capped, so new material still moves)
 *   3. New lessons, always from the subject under the most time pressure
 *
 * A day is a list of whole lessons to finish. Hours only decide how many lessons
 * a day gets; a lesson is split over days only when it is longer than a full day.
 */
import { addDays, daysBetween, weekday } from './dates';
import type { Day, Session, Subject, Topic } from './types';

export const MAX_BLOCK = 50;
export const BREAK_MINUTES = 10;
const MIN_BLOCK = 15;
/** A lesson may run this far over the day's hours rather than be cut in two. */
export const OVERRUN = 15;
const REVIEW_PER_TOPIC = 6;
const REVIEW_SHARE = 0.3;
const WEAK_MINUTES = 20;
const CARD_SHARE = 0.2;
const CARD_MINUTES_LATER = 10;
/** Review schedules in days after learning, from ideal to none. */
const REVIEW_GAPS = [[1, 4, 9], [1, 6], [2], []];

export interface PlanInput {
  today: Day;
  subjects: Subject[];
  topics: Topic[];
  /** Finished sessions only. */
  done: Session[];
  examStart: Day;
  hoursPerDay: number;
  offWeekdays: number[];
  offDates: Day[];
  /** Minutes left until midnight, so a late rebuild never overfills today. */
  minutesLeftToday?: number;
  /** Extra minutes the student asked for today. */
  extraToday?: number;
  /** Topics with poor quiz results, weakest first. */
  weak?: string[];
  /** Flashcard minutes due today; later days get a small fixed share. */
  cardMinutes?: number;
}

export interface Shortage {
  subjectId: string;
  missingMinutes: number;
  /** Topics that do not fit, least important last. */
  topicIds: string[];
}

export interface Plan {
  sessions: Session[];
  shortages: Shortage[];
  /** Hours per study day that would fit everything, when short. */
  neededHours: number;
}

export const examOf = (s: Subject, examStart: Day): Day => s.examDate || examStart;

/** Minutes already spent on a topic in finished "learn" sessions. */
export const learnedMinutes = (topicId: string, done: Session[]): number =>
  done.filter((s) => s.kind === 'learn' && s.topicIds.includes(topicId)).reduce((sum, s) => sum + s.minutes, 0);

/** Splits minutes into blocks of at most MAX_BLOCK, none shorter than MIN_BLOCK when avoidable. */
export function splitBlocks(minutes: number): number[] {
  const count = Math.max(1, Math.ceil(minutes / MAX_BLOCK));
  const base = Math.floor(minutes / count / 5) * 5;
  const blocks = Array<number>(count).fill(base);
  // Hand out the remainder in steps of five so no block becomes much longer than the others.
  for (let rest = minutes - base * count, i = 0; rest > 0; rest -= 5, i = (i + 1) % count) blocks[i] += Math.min(5, rest);
  return blocks;
}

/**
 * Uses the richest review schedule that still leaves time for every topic.
 * When nothing fits everything, the schedule that leaves the least material out wins.
 */
export function buildPlan(input: PlanInput): Plan {
  let best: Plan | null = null;
  let least = Infinity;
  for (const gaps of REVIEW_GAPS) {
    const plan = buildWith(input, gaps);
    const missing = plan.shortages.reduce((n, s) => n + s.missingMinutes, 0);
    if (missing < least) { best = plan; least = missing; }
    if (!missing) break;
  }
  return best!;
}

function buildWith(input: PlanInput, gaps: number[]): Plan {
  const { today, topics, done, examStart } = input;
  const subjects = input.subjects.filter((s) => {
    const exam = examOf(s, examStart);
    return exam && exam > today && topics.some((t) => t.subjectId === s.id);
  });
  if (!subjects.length) return { sessions: [], shortages: [], neededHours: 0 };

  const exam = new Map(subjects.map((s) => [s.id, examOf(s, examStart)]));
  const lastExam = [...exam.values()].sort().at(-1)!;
  const horizon = Array.from({ length: daysBetween(today, lastExam) }, (_, i) => addDays(today, i));

  const doneToday = done.filter((s) => s.date === today).reduce((n, s) => n + s.minutes, 0);
  const capacityOf = (day: Day): number => {
    const full = Math.round(input.hoursPerDay * 60);
    const extra = day === today ? (input.extraToday ?? 0) : 0;
    const isOff = input.offWeekdays.includes(weekday(day)) || input.offDates.includes(day);
    // On an exam day only half the time is realistic, and only for other subjects.
    const base = isOff ? 0 : [...exam.values()].includes(day) ? Math.round(full / 2) : full;
    const cards = Math.min(base * CARD_SHARE, day === today ? (input.cardMinutes ?? 0) : input.cardMinutes === undefined ? 0 : CARD_MINUTES_LATER);
    const free = Math.floor(base - cards);
    if (day !== today) return free;
    return Math.max(0, Math.min(Math.max(0, free - doneToday) + extra, input.minutesLeftToday ?? Infinity));
  };
  const capacity = new Map(horizon.map((d) => [d, capacityOf(d)]));

  // Work still to learn, per subject. Lessons are kept in slide order.
  type Work = { topic: Topic; left: number; started: number };
  const queues = new Map<string, Work[]>();
  for (const s of subjects) {
    queues.set(s.id, topics
      .filter((t) => t.subjectId === s.id && !t.doneOn)
      .sort((a, b) => a.order - b.order)
      .map((topic): Work => ({
        topic,
        left: Math.max(MIN_BLOCK, topic.minutes - learnedMinutes(topic.id, done)),
        started: done.filter((x) => x.kind === 'learn' && x.topicIds.includes(topic.id)).length,
      })));
  }
  const minutesIn = (list: Work[]) => list.reduce((n, w) => n + w.left, 0);
  const fullDay = Math.max(...capacity.values());

  // The last day with study time before each exam is reserved for final revision.
  const finalDay = new Map<string, Day>();
  const finalMinutes = new Map<string, number>();
  for (const s of subjects) {
    const usable = horizon.filter((d) => d < exam.get(s.id)! && capacity.get(d)! > 0);
    const day = usable.at(-1);
    if (!day) continue;
    const sharing = subjects.filter((o) => exam.get(o.id) === exam.get(s.id)).length;
    const count = topics.filter((t) => t.subjectId === s.id).length;
    // With very few days left, learning matters more than a long revision.
    const share = usable.length <= 2 ? 0.35 : 0.8;
    finalDay.set(s.id, day);
    finalMinutes.set(s.id, Math.round(Math.min((capacity.get(day)! * share) / sharing, Math.max(40, count * 8)) / 5) * 5);
  }

  // If a subject cannot fit, drop the least important topics rather than the last ones.
  const overloaded = new Set<string>();
  const totalBefore = (limit: Day) =>
    horizon.filter((d) => d < limit).reduce((n, d) => n + capacity.get(d)!, 0);
  for (const s of subjects) {
    const rivals = subjects.filter((o) => exam.get(o.id)! <= exam.get(s.id)!);
    const need = rivals.reduce((n, o) => n + minutesIn(queues.get(o.id)!) * 1.15 + (finalMinutes.get(o.id) ?? 0), 0);
    if (need > totalBefore(exam.get(s.id)!)) overloaded.add(s.id);
  }
  for (const id of overloaded) {
    queues.get(id)!.sort((a, b) => b.topic.importance - a.topic.importance || a.topic.order - b.topic.order);
  }

  // Reviews: day each topic was learned -> follow-ups after growing gaps.
  const reviewsDue = new Map<string, { subjectId: string; due: Day; stage: number }>();
  const scheduleReview = (topicId: string, subjectId: string, learnedOn: Day, stage: number) => {
    const gap = gaps[stage];
    if (gap === undefined) return reviewsDue.delete(topicId);
    const last = finalDay.get(subjectId);
    // Compress the gap when the exam is close; skip it if revision covers it.
    const room = last ? daysBetween(learnedOn, last) : 0;
    const due = addDays(learnedOn, Math.max(1, Math.min(gap, Math.ceil(room / 2))));
    if (!last || due >= last) return reviewsDue.delete(topicId);
    reviewsDue.set(topicId, { subjectId, due, stage });
  };
  for (const t of topics) {
    if (!t.doneOn || !exam.has(t.subjectId)) continue;
    const past = done.filter((s) => s.kind === 'review' && s.topicIds.includes(t.id)).map((s) => s.date).sort();
    scheduleReview(t.id, t.subjectId, past.at(-1) ?? t.doneOn, past.length);
  }

  const sessions: Session[] = [];
  const add = (date: Day, s: Omit<Session, 'id' | 'date' | 'order'>) => {
    const order = sessions.filter((x) => x.date === date).length + 100;
    sessions.push({ ...s, id: `${date}:${s.kind}:${s.subjectId}:${s.topicIds[0]}:${s.part ?? 0}:${order}`, date, order });
  };

  const weak = (input.weak ?? []).map((id) => topics.find((t) => t.id === id)).filter((t) => !!t);

  for (const day of horizon) {
    let left = capacity.get(day)!;
    if (left <= 0) continue;
    const open = subjects.filter((s) => exam.get(s.id)! > day);

    // 1. Final revision, unless it was already done today.
    for (const s of open) {
      if (finalDay.get(s.id) !== day) continue;
      if (day === today && done.some((d) => d.kind === 'final' && d.subjectId === s.id && d.date === day)) continue;
      const ids = topics.filter((t) => t.subjectId === s.id).sort((a, b) => a.order - b.order).map((t) => t.id);
      const blocks = splitBlocks(Math.min(left, finalMinutes.get(s.id)!));
      const size = Math.ceil(ids.length / blocks.length);
      blocks.forEach((minutes, i) => {
        const part = ids.slice(i * size, (i + 1) * size);
        if (!part.length || minutes <= 0 || minutes > left) return;
        add(day, { kind: 'final', subjectId: s.id, topicIds: part, minutes, part: i + 1, parts: blocks.length });
        left -= minutes;
      });
    }

    // 2. Weak topics first: at most a third of the day, so they never block new material.
    let weakRoom = Math.max(WEAK_MINUTES, Math.floor(capacity.get(day)! / 3));
    for (const t of [...weak]) {
      if (left < WEAK_MINUTES || weakRoom < WEAK_MINUTES) break;
      if (!open.some((s) => s.id === t.subjectId)) continue;
      add(day, { kind: 'weak', subjectId: t.subjectId, topicIds: [t.id], minutes: WEAK_MINUTES });
      weak.splice(weak.indexOf(t), 1);
      left -= WEAK_MINUTES;
      weakRoom -= WEAK_MINUTES;
    }

    // Then spaced reviews, one combined session per subject.
    let reviewRoom = Math.floor(Math.min(left, capacity.get(day)! * REVIEW_SHARE));
    for (const s of open) {
      if (finalDay.get(s.id) === day) continue;
      const due = [...reviewsDue].filter(([, r]) => r.subjectId === s.id && r.due <= day).sort((a, b) => a[1].due.localeCompare(b[1].due));
      const fit = due.slice(0, Math.floor(Math.min(reviewRoom, MAX_BLOCK) / REVIEW_PER_TOPIC));
      if (!fit.length) continue;
      const minutes = Math.min(Math.max(10, Math.ceil((fit.length * REVIEW_PER_TOPIC) / 5) * 5), left);
      add(day, { kind: 'review', subjectId: s.id, topicIds: fit.map(([id]) => id), minutes });
      left -= minutes;
      reviewRoom -= minutes;
      for (const [id, r] of fit) scheduleReview(id, s.id, day, r.stage + 1);
    }

    // 3. New lessons from the subject with the least slack. If its next lesson
    // does not fit into the rest of the day, another subject may fill the gap.
    const full = left;
    while (left > 0) {
      const pressure = (s: Subject) => {
        const work = minutesIn(queues.get(s.id)!);
        if (!work) return -1;
        const hard = queues.get(s.id)![0].topic.difficulty;
        const room = horizon.filter((d) => d >= day && d < exam.get(s.id)!).reduce((n, d) => n + capacity.get(d)!, 0);
        return (work * (1 + (hard - 3) * 0.05)) / Math.max(1, room - (finalMinutes.get(s.id) ?? 0));
      };
      const candidates = open
        .map((s) => ({ s, p: pressure(s) }))
        .filter((x) => x.p > 0)
        .sort((a, b) => b.p - a.p || exam.get(a.s.id)!.localeCompare(exam.get(b.s.id)!));
      if (!candidates.length) break;
      const fits = candidates.find(({ s }) => queues.get(s.id)![0].left <= left + OVERRUN);
      const tooLong = candidates[0];
      const splittable = left === full && left >= MIN_BLOCK && queues.get(tooLong.s.id)![0].left > fullDay + OVERRUN;
      const next = fits ?? (splittable ? tooLong : undefined);
      if (!next) break;
      const queue = queues.get(next.s.id)!;
      const work = queue[0];
      const minutes = fits ? work.left : Math.min(left, work.left - MIN_BLOCK);
      work.left -= minutes;
      work.started++;
      const split = work.left > 0 || work.started > 1;
      add(day, { kind: 'learn', subjectId: next.s.id, topicIds: [work.topic.id], minutes, part: split ? work.started : undefined, parts: split ? work.started : undefined });
      left -= minutes;
      if (!work.left) {
        queue.shift();
        scheduleReview(work.topic.id, next.s.id, day, 0);
      }
    }
  }

  // The number of parts is only known once the last one is placed.
  for (const s of sessions) {
    if (s.kind !== 'learn' || !s.part) continue;
    s.parts = Math.max(...sessions.filter((x) => x.kind === 'learn' && x.topicIds[0] === s.topicIds[0]).map((x) => x.part ?? 1));
  }

  const shortages = subjects
    .map((s) => ({ subjectId: s.id, missingMinutes: minutesIn(queues.get(s.id)!), topicIds: queues.get(s.id)!.map((w) => w.topic.id) }))
    .filter((x) => x.missingMinutes > 0);
  const studyDays = horizon.filter((d) => capacity.get(d)! > 0).length;
  const missing = shortages.reduce((n, x) => n + x.missingMinutes, 0);
  const neededHours = missing ? Math.ceil((input.hoursPerDay + (missing * 1.15) / 60 / Math.max(1, studyDays)) * 2) / 2 : 0;
  return { sessions, shortages, neededHours };
}
