import { expect, it } from 'vitest';
import { msUntilQuotaReset, parseJson } from '../src/lib/gemini';
import { cleanText } from '../src/lib/extract';
import { analysis, dropBadRefs, isBilingual, lesson } from '../src/lib/prompts';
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

it('validates lessons in both languages', () => {
  const topic = { id: 't', from: 3, to: 6 } as Topic;
  const en = 'A deadlock is a state where processes wait for each other forever [S4] [S99].';
  const ar = 'الجمود (Deadlock) حالة تنتظر فيها العمليات بعضها إلى ما لا نهاية [S4].';
  const raw = { blocks: [{ en: '## What is it?', ar: '## ما هو؟' }, { en, ar }, { en: '```c\nfork();\n```', ar: '' }], mustMemorize: [{ term: 'What is a deadlock?', termAr: 'ما هو الجمود؟', content: 'Circular waiting', contentAr: 'انتظار دائري', slides: [4, 40, '5'] }, { term: '' }], summary: [{ en: 'They wait.', ar: 'تنتظر العمليات.' }] };
  const l = lesson.parse(raw, topic);
  expect(l.id).toBe('t:bi');
  expect(l.blocks![1].en).toBe('A deadlock is a state where processes wait for each other forever [S4].');
  expect(l.mustMemorize).toEqual([{ term: 'What is a deadlock?', content: 'Circular waiting', slides: [4, 5], ar: { term: 'ما هو الجمود؟', content: 'انتظار دائري' } }]);
  expect(l.summaryAr).toEqual(['تنتظر العمليات.']);
  // A lesson in one language only is written again.
  expect(() => lesson.parse({ ...raw, blocks: [{ en, ar: en }, { en, ar: '' }] }, topic)).toThrow();
  expect(() => lesson.parse({ ...raw, blocks: [{ en: ar + ar, ar }] }, topic)).toThrow();
  expect(() => lesson.parse({ blocks: [] }, topic)).toThrow();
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

it('tells whether both languages are there', () => {
  expect(isBilingual([{ en: 'The scheduler picks a process', ar: 'يختار المجدول عملية (process)' }])).toBe(true);
  expect(isBilingual([{ en: 'The scheduler picks a process', ar: 'The scheduler picks a process' }])).toBe(false);
  expect(isBilingual([{ en: 'الـ scheduler يختار process واحدة', ar: 'يختار المجدول عملية' }])).toBe(false);
  expect(isBilingual([{ en: 'The scheduler picks a process' }])).toBe(false);
});
