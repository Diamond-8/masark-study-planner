import { expect, it } from 'vitest';
import { splitInlineList, textDir, tidy } from '../src/components/RichText';
import { lessonInWrongLanguage } from '../src/lib/prompts';

it('repairs a forgotten steps label and punctuation after references', () => {
  expect(tidy('حالات:\n\nsteps\n\n1. أ')).not.toContain('steps');
  expect(tidy('جملة [S4]. التالية [S10] [S11].')).toBe('جملة. [S4] التالية. [S10] [S11]');
  expect(tidy('```steps\na\n```')).toBe('```steps\na\n```');
});
it('turns an inline list into lines but leaves ordinary text alone', () => {
  expect(splitInlineList('1. Running to waiting. 2. Running to ready. 3. Ends.')).toBe('1. Running to waiting.\n2. Running to ready.\n3. Ends.');
  expect(splitInlineList('الإصدار 2. ثم غيره')).toBe('الإصدار 2. ثم غيره');
});
it('shows pure English left to right', () => {
  expect(textDir('What is Dispatch latency?', 'mixed')).toBe('ltr');
  expect(textDir('ما هو الـ Dispatch latency؟', 'mixed')).toBe('rtl');
});
it('detects English memory items inside an Arabic lesson', () => {
  const l = { mode: 'mixed' as const, explanation: 'شرح '.repeat(40), mustMemorize: [{ term: 'What is Turnaround time?', content: 'x', slides: [] }], mustUnderstand: [] };
  expect(lessonInWrongLanguage(l)).toBe(true);
  expect(lessonInWrongLanguage({ ...l, mustMemorize: [{ term: 'ما هو الـ Turnaround time؟', content: 'x', slides: [] }] })).toBe(false);
  expect(lessonInWrongLanguage({ ...l, mustMemorize: [] })).toBe(false);
});
