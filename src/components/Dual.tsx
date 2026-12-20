/** Text in English with the same text in Arabic under it, or only one of the two. */
import type { ReactNode } from 'react';
import { useT } from '../lib/i18n';
import type { ContentMode, DualText } from '../lib/types';
import { Inline } from './Inline';
import { RichText, textDir } from './RichText';
import { Segmented } from './ui';

/** Content written before both languages existed has no `ar`: it is shown as it is. */
type Text = { en: string; ar?: string };

/** Which texts to show. "mixed" means both. Code has no Arabic version, so it is always shown. */
export function pick({ en, ar }: Text, view: ContentMode): { first: string; second: string } {
  if (!ar || ar === en) return { first: en, second: '' };
  return view === 'en' ? { first: en, second: '' } : view === 'ar' ? { first: ar, second: '' } : { first: en, second: ar };
}

/** Drops a trailing "(English)" that only repeats the line above. */
export const withoutEcho = (ar: string, en: string): string => {
  const m = ar.match(/^(.+?)\s*\(([^()]+)\)\.?$/);
  return m && m[2].trim().toLowerCase() === en.trim().replace(/\.$/, '').toLowerCase() ? m[1] : ar;
};

/** One line, safe inside a button or heading. */
export function DualLine({ en, ar, view }: Text & { view: ContentMode }) {
  const { first, second: arabic } = pick({ en, ar }, view);
  // "الجمود (Deadlock)" right under "Deadlock" says the same word twice.
  const second = withoutEcho(arabic, en);
  return (
    <span className="dual">
      <span className="dual-first" dir={textDir(first, 'mixed')}><Inline text={first} /></span>
      {second && <span className="dual-second" dir="rtl" lang="ar"><Inline text={second} /></span>}
    </span>
  );
}

const REFS = /\s?\[S\s?\d+(?:\s?[-–]\s?S?\d+)?\]/g;

/** Markdown. The slide numbers are shown once, with the English text. */
export function DualRich({ en, ar, view, onSlide }: Text & { view: ContentMode; onSlide: (n: number) => void }) {
  const { first, second } = pick({ en, ar }, view);
  return (
    <div className={second ? 'pair' : 'pair single'}>
      <RichText text={first} mode="mixed" onSlide={onSlide} />
      {second && <div className="pair-ar"><RichText text={second.replace(REFS, '')} mode="ar" onSlide={onSlide} /></div>}
    </div>
  );
}

export const DualBlocks = ({ blocks, view, onSlide }: { blocks: DualText[]; view: ContentMode; onSlide: (n: number) => void }): ReactNode =>
  blocks.map((b, i) => <DualRich key={i} {...b} view={view} onSlide={onSlide} />);

/** Switches at once: both languages are always stored. */
export function LanguageChoice({ label, value, onChange }: { label: string; value: ContentMode; onChange: (v: ContentMode) => void }) {
  const { t } = useT();
  return <div className="language"><Segmented label={label} value={value} onChange={onChange} options={[{ value: 'mixed', label: t.both }, { value: 'en', label: 'English' }, { value: 'ar', label: 'عربي' }]} /></div>;
}
