import { Fragment } from 'react';
import { isolate } from './RichText';

/** One line of AI text that may hold `code`, safe to use inside a button. */
export const Inline = ({ text }: { text: string }) => (
  <>{text.split(/(`[^`]+`)/).map((part, i) => (i % 2 ? <code key={i} className="inline-code" dir="ltr">{part.slice(1, -1)}</code> : <Fragment key={i}>{isolate(part)}</Fragment>))}</>
);
