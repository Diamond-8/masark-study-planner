import { expect, it } from 'vitest';
import { splitInlineList, textDir, tidy } from '../src/components/RichText';
import { pick, withoutEcho } from '../src/components/Dual';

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
it('shows both languages, one of them, or older text as it is', () => {
  const x = { en: 'Process', ar: 'عملية' };
  expect(pick(x, 'mixed')).toEqual({ first: 'Process', second: 'عملية' });
  expect(pick(x, 'en')).toEqual({ first: 'Process', second: '' });
  expect(pick(x, 'ar')).toEqual({ first: 'عملية', second: '' });
  expect(pick({ en: 'x = 1', ar: '' }, 'ar').first).toBe('x = 1');
  expect(pick({ en: '42', ar: '42' }, 'mixed').second).toBe('');
});
it('does not repeat the English term right under itself', () => {
  expect(withoutEcho('عدم الانتزاع (No preemption)', 'No preemption')).toBe('عدم الانتزاع');
  expect(withoutEcho('الجمود (Deadlock) حالة انتظار', 'A deadlock is waiting')).toBe('الجمود (Deadlock) حالة انتظار');
});
