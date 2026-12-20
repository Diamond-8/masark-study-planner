import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { allowFiles, resumeNow } from '../lib/generator';
import { lessonKey } from '../lib/prompts';
import { useStore } from '../lib/store';
import { Progress } from './ui';

/** Shows what is being prepared, or why it stopped and what to do. */
export function GeneratorBar() {
  const { t, lang } = useT();
  const { generator: g, topics, lessonIds } = useStore();
  if (g.waiting && !g.running && !g.blocked) {
    return <section className="gen gen-blocked"><p>{t.filesWaiting}</p><button className="text-btn" onClick={allowFiles}>{t.continueFiles}</button></section>;
  }
  if (!g.kind && !g.blocked) return null;
  const ready = topics.filter((x) => lessonIds.has(lessonKey(x.id))).length;
  // Lessons from before both languages existed stay readable until their new version is ready.
  const older = ready < topics.length && [...lessonIds].some((id) => !id.endsWith(':bi'));
  const time = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(g.resumeAt);
  return (
    <section className={g.blocked ? 'gen gen-blocked' : 'gen'} aria-live="polite">
      {g.blocked ? (
        <>
          <p>{t.errors[g.blocked]}{g.resumeAt > 0 && ` ${HOSTED || g.kind === 'ocr' ? t.resumeAt(time) : t.resumeAlone(time)}`}</p>
          <button className="text-btn" onClick={resumeNow}>{t.resumeNow}</button>
        </>
      ) : (
        <p>{t.gen[g.kind]}: <bdi>{g.label}</bdi></p>
      )}
      {!HOSTED && topics.length > 0 && <><Progress value={ready / topics.length} label={t.lessonsReady(ready, topics.length)} /><p className="muted small">{t.lessonsReady(ready, topics.length)}</p>{g.kind !== 'ocr' && !g.blocked && <p className="muted small">{t.closedIsFine}</p>}{older && <p className="muted small">{t.rewritingBoth}</p>}</>}
    </section>
  );
}
