import { expect, it } from 'vitest';
import { msUntilQuotaReset, parseJson } from '../src/lib/ai';
import { cleanText } from '../src/lib/extract';
import { analysis, dropBadRefs, lesson, wrongLanguage } from '../src/lib/prompts';
import type { Topic } from '../src/lib/types';

it('repairs gaps, overlaps and out-of-range topics', () => {
  const t = (title: string, from: number, to: number) => ({ title, from, to, difficulty: 9, importance: 2, minutes: 33 });
  const out = analysis.parse({ topics: [t('B', 12, 20), t('A', 2, 8), t('C', 18, 400), t('', 1, 3)] }, 50);
  expect(out.map((x) => [x.title, x.from, x.to])).toEqual([['A', 1, 11], ['B', 12, 20], ['C', 21, 50]]);
  expect(out[0]).toMatchObject({ difficulty: 5, minutes: 35 });
  expect(() => analysis.parse({ topics: [] }, 10)).toThrow();
});

it('removes invented slide references and splits lists', () => {
  expect(dropBadRefs('x [S5] y [S99] z [S5-7] [S3, S6]', 3, 10)).toBe('x [S5] y z [S5-7] [S3] [S6]');
});

it('validates lessons', () => {
  const topic = { id: 't', from: 3, to: 6 } as Topic;
  const l = lesson.parse({ explanation: 'شرح '.repeat(30), mustMemorize: [{ term: 'أ', content: 'b', slides: [4, 40, '5'] }, { term: '' }], summary: ['s'] }, topic, 'mixed');
  expect(l.id).toBe('t:mixed');
  expect(l.mustMemorize).toEqual([{ term: 'أ', content: 'b', slides: [4, 5] }]);
  expect(() => lesson.parse({ explanation: '' }, topic, 'ar')).toThrow();
});

it('keeps superscripts but repairs Arabic presentation forms', () => {
  expect(cleanText('x²  + ﻣﺮﺣﺒﺎ')).toBe('x² + مرحبا');
});

it('reads fenced JSON and rejects broken JSON', () => {
  expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  expect(() => parseJson('{"a":')).toThrow();
});

it('finds the next Pacific midnight', () => {
  expect(msUntilQuotaReset(new Date('2026-12-20T07:00:00Z'))).toBe(3_600_000 + 60_000);
});

it('detects a lesson written in the wrong language', () => {
  expect(wrongLanguage('A data object represents an entity in the data set.', 'mixed')).toBe(true);
  expect(wrongLanguage('الـ Deadlock هو حالة توقف فيها مجموعة processes', 'mixed')).toBe(false);
  expect(wrongLanguage('Plain English', 'en')).toBe(false);
});
