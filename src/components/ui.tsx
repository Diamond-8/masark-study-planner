import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../lib/i18n';

const PATHS = {
  today: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  plan: 'M4 6.5h16M4 12h10M4 17.5h13',
  subjects: 'M5 4.5h5a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1ZM19 4.5h-5a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h5a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1Z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  back: 'M15 5l-7 7 7 7', chevron: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', close: 'M6 6l12 12M18 6 6 18',
  file: 'M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20V3.5ZM14 3.5v4h4', trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13', edit: 'M5 19h3L18.5 8.5l-3-3L5 16v3Z',
  flame: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.500 1.300 2 2 2C11.500 8.500 11 6 12 3Z',
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
  <svg className={name === 'back' || name === 'chevron' ? 'icon mirror' : 'icon'} width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export function Header({ title, onBack, action }: { title: string; onBack?: () => void; action?: ReactNode }) {
  const { t } = useT();
  return (
    <header className={onBack ? 'top top-sub' : 'top'}>
      {onBack && <button className="icon-btn" onClick={onBack} aria-label={t.back}><Icon name="back" /></button>}
      <h1 dir="auto">{title}</h1>
      {action}
    </header>
  );
}

export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="empty"><h2>{title}</h2><p>{text}</p>{children}</div>
);

export const Progress = ({ value, label }: { value: number; label: string }) => (
  <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
    <span style={{ inlineSize: `${value * 100}%` }} />
  </div>
);

export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Bottom sheet on the native dialog element: focus trapping and Escape come for free. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useT();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="sheet-body">
        <div className="sheet-head"><h2 dir="auto">{title}</h2>
          <button type="button" className="icon-btn" onClick={() => ref.current?.close()} aria-label={t.close}><Icon name="close" /></button></div>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ text, action, onConfirm, onClose }: { text: string; action: string; onConfirm: () => void; onClose: () => void }) {
  const { t } = useT();
  return (
    <Sheet title={action} onClose={onClose}>
      <p>{text}</p>
      <div className="row-actions">
        <button className="btn danger" onClick={() => { onClose(); onConfirm(); }}>{action}</button>
        <button className="btn quiet" onClick={onClose}>{t.cancel}</button>
      </div>
    </Sheet>
  );
}

let show: (m: string) => void = () => {};
export const toast = (m: string) => show(m);
export function Toaster() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    show = (m) => { setMessage(m); clearTimeout(timer); timer = setTimeout(() => setMessage(''), 3500); };
    return () => clearTimeout(timer);
  }, []);
  return <div className="toaster" role="status">{message && <div className="toast">{message}</div>}</div>;
}

/** Hours picker used in onboarding and settings. */
export function Stepper({ value, min, max, step, onChange, format, label }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string; label: string;
}) {
  const { lang } = useT();
  const less = lang === 'ar' ? 'أقل' : 'Less';
  const more = lang === 'ar' ? 'أكثر' : 'More';
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} aria-label={less}>−</button>
      <output>{format(value)}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max} aria-label={more}>+</button>
    </div>
  );
}

export function Weekdays({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const { lang, t } = useT();
  const order = [6, 0, 1, 2, 3, 4, 5];
  const name = (d: number) => new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(new Date(2026, 1, 1 + d));
  return (
    <div className="weekdays" role="group" aria-label={t.offDays}>
      {order.map((d) => (
        <button key={d} type="button" aria-pressed={value.includes(d)}
          // At least one study day must remain.
          onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : value.length < 6 ? [...value, d] : value)}>{name(d)}</button>
      ))}
    </div>
  );
}
