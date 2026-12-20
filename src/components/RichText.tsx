/**
 * Renders AI markdown safely (no raw HTML) with correct bidirectional text:
 * the block follows the explanation language, and every Latin run is isolated
 * so punctuation such as "C++" or "(FIFO)" never jumps to the wrong side.
 */
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useT } from '../lib/i18n';
import type { ContentMode } from '../lib/types';

export const directionOf = (mode: ContentMode) => (mode === 'en' ? 'ltr' : 'rtl');

// A Latin word with attached symbols, then any further Latin words or numbers.
const LATIN = /[A-Za-z][A-Za-z0-9]*(?:[+#]+|[._/'’&-][A-Za-z0-9]+|\([^()\u0600-\u06FF]*\))*(?:[ ](?:[A-Za-z0-9]+(?:[+#]+|[._/'’&-][A-Za-z0-9]+)*|[-–/&=+×<>≤≥](?=[ ][A-Za-z0-9])))*/g;

export function isolate(text: string): ReactNode {
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LATIN)) {
    out.push(text.slice(last, m.index), <bdi key={m.index} dir="ltr">{m[0]}</bdi>);
    last = m.index + m[0].length;
  }
  return last ? [...out, text.slice(last)] : text;
}

const isolateAll = (children: ReactNode): ReactNode => Children.map(children, (c) => (typeof c === 'string' ? isolate(c) : c));

const plain = (node: ReactNode): string =>
  Children.toArray(node).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement(c) ? plain((c as ReactElement<{ children?: ReactNode }>).props.children) : '')).join('');

/** Removes the ➕ marker from the first text inside a blockquote. */
function dropMarker(node: ReactNode): ReactNode {
  let removed = false;
  const walk = (n: ReactNode): ReactNode => Children.map(n, (c) => {
    if (removed) return c;
    if (typeof c === 'string') {
      if (c.includes('➕')) { removed = true; return c.replace(/➕\s*/, ''); }
      return c;
    }
    if (isValidElement(c)) {
      const el = c as ReactElement<{ children?: ReactNode }>;
      return el.props.children ? cloneElement(el, undefined, walk(el.props.children)) : c;
    }
    return c;
  });
  return walk(node);
}

/** Small repairs for habits of weaker models, applied when showing so that stored lessons benefit too. */
export const tidy = (md: string): string =>
  md.split(/(```[\s\S]*?```)/).map((part, i) => i % 2 ? part : part
    // A "steps" label left over when the code fence around a list was forgotten.
    .replace(/^[ \t]*steps[ \t]*$/gm, '')
    // "text [S4]." reads better as "text. [S4]".
    .replace(/((?:\s*\[S\s?\d+(?:\s?[-–]\s?S?\d+)?\])+)([.,،؛:;؟?!]+)/g, '$2$1')).join('');

/** "1. a 2. b 3. c" on one line becomes a list. */
export const splitInlineList = (text: string): string =>
  /^\s*1[.)]\s[\s\S]*?\s2[.)]\s/.test(text) && !/\n\s*2[.)]\s/.test(text) ? text.replace(/\s+(?=\d{1,2}[.)]\s)/g, '\n') : text;

/** Arabic modes are right to left, except for a text that holds no Arabic at all. */
export const textDir = (text: string, mode: ContentMode) => (mode === 'en' || !/[\u0600-\u06FF]/.test(text) ? 'ltr' : 'rtl');

const withRefs = (md: string) =>
  // References inside code would turn into literal link text, so code spans are skipped.
  md.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) =>
    i % 2 ? part : part.replace(/\[S\s?(\d+)(?:\s?[-–]\s?S?(\d+))?\]/g, (_, a, b) => `[${b ? `${a}–${b}` : a}](#slide-${a})`)).join('');

export function SlideRef({ n, label, onOpen }: { n: number; label?: string; onOpen: (n: number) => void }) {
  const { t } = useT();
  return <button type="button" className="ref" onClick={() => onOpen(n)} aria-label={t.slide(label ?? n)}><bdi dir="ltr">{label ?? n}</bdi></button>;
}

export function RichText({ text, mode, onSlide }: { text: string; mode: ContentMode; onSlide: (n: number) => void }) {
  const { t } = useT();
  return (
    <div className="prose" dir={textDir(text, mode)} lang={mode === 'en' ? 'en' : 'ar'}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p>{isolateAll(children)}</p>,
          li: ({ children }) => <li>{isolateAll(children)}</li>,
          td: ({ children }) => <td>{isolateAll(children)}</td>,
          th: ({ children }) => <th>{isolateAll(children)}</th>,
          h1: ({ children }) => <h3>{isolateAll(children)}</h3>,
          h2: ({ children }) => <h3>{isolateAll(children)}</h3>,
          h3: ({ children }) => <h4>{isolateAll(children)}</h4>,
          h4: ({ children }) => <h4>{isolateAll(children)}</h4>,
          strong: ({ children }) => <strong>{isolateAll(children)}</strong>,
          em: ({ children }) => <em>{isolateAll(children)}</em>,
          table: ({ children }) => <div className="table-wrap" tabIndex={0}><table>{children}</table></div>,
          img: () => null,
          a: ({ href, children }) => {
            const ref = href?.match(/^#slide-(\d+)$/);
            return ref ? <SlideRef n={Number(ref[1])} label={plain(children)} onOpen={onSlide} /> : <>{isolateAll(children)}</>;
          },
          blockquote: ({ children }) => plain(children).trim().startsWith('➕')
            ? <aside className="outside"><span className="outside-label" dir="auto">{t.outside}</span>{dropMarker(children)}</aside>
            : <blockquote>{children}</blockquote>,
          pre: ({ children }) => {
            const code = Children.toArray(children)[0] as ReactElement<{ className?: string; children?: ReactNode }>;
            const body = plain(code?.props?.children).trimEnd();
            if (code?.props?.className?.includes('language-steps')) {
              return <ol className="steps">{body.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{isolate(l.replace(/\[S\d+[^\]]*\]/g, '').replace(/^\s*(?:\d+[.)]|[-*])\s*/, ''))}</li>)}</ol>;
            }
            return <pre dir="ltr" tabIndex={0}><code>{body}</code></pre>;
          },
          // Arabic inside a code span follows its own direction; code and formulas stay left to right.
          code: ({ children }) => <code dir={/^[^A-Za-z]*[\u0600-\u06FF]/.test(plain(children)) ? 'rtl' : 'ltr'}>{children}</code>,
        }}
      >{withRefs(tidy(text))}</Markdown>
    </div>
  );
}

/** One line of AI text without markdown blocks. */
export const Line = ({ text, mode, onSlide }: { text: string; mode: ContentMode; onSlide: (n: number) => void }) => <RichText text={splitInlineList(text)} mode={mode} onSlide={onSlide} />;
