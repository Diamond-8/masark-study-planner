import type { Day, UiLang } from './types';

export const toDay = (d: Date): Day =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const today = (): Day => toDay(new Date());

/** Noon avoids daylight-saving edge cases when adding days. */
export const parseDay = (day: Day): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

export const addDays = (day: Day, n: number): Day => {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
};

export const daysBetween = (a: Day, b: Day): number =>
  Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);

export const weekday = (day: Day): number => parseDay(day).getDay();

const locale = (lang: UiLang) => (lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB');

export const formatDay = (day: Day, lang: UiLang, opts?: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale(lang), opts ?? { weekday: 'long', day: 'numeric', month: 'long' }).format(parseDay(day));
