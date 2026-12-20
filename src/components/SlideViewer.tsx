import { useEffect, useState } from 'react';
import { db, getSlides } from '../lib/db';
import { fetchOriginal } from '../lib/sync';
import { openPdf, renderPdfPage } from '../lib/extract';
import { useT } from '../lib/i18n';
import type { StudyFile } from '../lib/types';
import { Icon, Sheet } from './ui';

/** Shows the real slide behind a reference, so the student can check the AI. */
/** Without onClose it is a fixed panel beside the lesson instead of a window over it. */
export function SlideViewer({ file, start, onClose }: { file: StudyFile; start: number; onClose?: () => void }) {
  const { t } = useT();
  const [n, setN] = useState(start);
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [state, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    let live = true;
    let url = '';
    setStatus('loading');
    setImage('');
    (async () => {
      const [slide] = await getSlides(file.id, n, n);
      if (!live) return;
      setText(slide?.text ?? '');
      if (file.kind !== 'pdf') return setStatus('ready');
      const original = (await (await db()).get('originals', file.id)) ?? (await fetchOriginal(file.id));
      if (!original) return live && setStatus('missing');
      const pdf = await openPdf(original.data);
      try {
        url = URL.createObjectURL(await renderPdfPage(pdf, n, 1500));
        if (live) { setImage(url); setStatus('ready'); } else URL.revokeObjectURL(url);
      } finally {
        await pdf.loadingTask.destroy();
      }
    })().catch(() => live && setStatus('missing'));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [file, n]);

  const body = (
    <>
      <div className="slide-nav">
        <button className="icon-btn" onClick={() => setN(n - 1)} disabled={n <= 1} aria-label={t.slide(n - 1)}><Icon name="back" /></button>
        <span>{t.slide(n)}</span>
        <button className="icon-btn" onClick={() => setN(n + 1)} disabled={n >= file.slideCount} aria-label={t.slide(n + 1)}><Icon name="chevron" /></button>
      </div>
      {file.kind === 'pdf' && (
        <div className="slide-image">
          {image ? <img src={image} alt={t.slide(n)} /> : <p className={state === 'loading' ? 'skeleton' : ''}>{state === 'missing' && t.noOriginal}</p>}
        </div>
      )}
      {text && (file.kind === 'pptx' || state === 'missing'
        ? <div className="slide-text" dir="auto">{text}</div>
        : <details><summary>{t.slideText}</summary><div className="slide-text" dir="auto">{text}</div></details>)}
    </>
  );
  return onClose ? <Sheet title={file.name} onClose={onClose}>{body}</Sheet> : <section className="slide-panel" aria-label={file.name}>{body}</section>;
}
