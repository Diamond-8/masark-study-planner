import { describe, expect, it } from 'vitest';
import { chapterOf, search } from '../src/lib/search';

const file = (id: string, name: string, createdAt = 1, subjectId = 'java') => ({ id, name, createdAt, subjectId }) as never;
const topic = (id: string, fileId: string, title = id, subjectId = 'java') => ({ id, fileId, title, subjectId, order: 0, doneOn: '' }) as never;
const session = (id: string, date: string, topicId: string) => ({ id, date, order: 0, topicIds: [topicId] }) as never;

describe('search', () => {
  it('reads chapter numbers from file names', () => {
    expect(chapterOf('Chapter_02 Arrays.pdf')).toBe(2);
    expect(chapterOf('CH3-Loops.pptx')).toBe(3);
    expect(chapterOf('Lecture 10.pdf')).toBe(10);
    expect(chapterOf('Arrays.pdf')).toBeNull();
  });
  const data = {
    subjects: [{ id: 'java', name: 'Java programming' }, { id: 'os', name: 'Operating system' }] as never[],
    files: [file('f1', 'Chapter 1.pdf'), file('f2', 'Chapter 2 Arrays.pdf'), file('o2', 'ch2 Scheduling.pdf', 1, 'os')],
    topics: [topic('a', 'f2', 'Arrays'), topic('b', 'f2', 'Enhanced for loop'), topic('c', 'f1'), topic('d', 'o2', 'FCFS', 'os')],
    sessions: [session('1', '2026-12-22', 'a'), session('2', '2026-12-23', 'b'), session('3', '2026-12-21', 'c')],
  };
  it('finds the days of a chapter', () => {
    const r = search('Chapter 2', data)!;
    expect(r.topics.map((t) => t.id).sort()).toEqual(['a', 'b', 'd']);
    expect(r.days.map((d) => d.date)).toEqual(['2026-12-22', '2026-12-23']);
    expect(r.unplanned.map((t) => t.id)).toEqual(['d']);
    expect(search('شابتر ٢', data)!.topics.length).toBe(3);
    expect(search('java ch 2', data)!.topics.map((t) => t.id)).toEqual(['a', 'b']);
  });
  it('finds topics by words and uses upload order without numbers', () => {
    expect(search('enhanced', data)!.days.map((d) => d.date)).toEqual(['2026-12-23']);
    const plain = { ...data, files: [file('f1', 'Intro.pdf', 1), file('f2', 'Arrays.pdf', 2)], topics: [topic('a', 'f2'), topic('c', 'f1')] };
    expect(search('chapter 2', plain)!.topics.map((t) => t.id)).toEqual(['a']);
  });
});
