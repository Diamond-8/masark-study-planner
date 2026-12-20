import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { allowFiles, resumeNow } from '../lib/generator';
import { lessonKey, quizKey } from '../lib/prompts';
import { useStore } from '../lib/store';
import { Progress } from './ui';

/**
 * Shows what is being prepared, or why it stopped and what to do. While something is
 * missing it never disappears without a reason. `always` also shows that all is ready.
 */
export function GeneratorBar({ always }: { always?: boolean }) {
  const { t, lang } = useT();
  const { generator: g, topics, subjects, lessonIds, quizIds, sync } = useStore();
  if (g.waiting && !g.running && !g.blocked) {
    return <section className="gen gen-blocked"><p>{t.filesWaiting}</p><button className="text-btn" onClick={allowFiles}>{t.continueFiles}</button></section>;
  }
  const ready = topics.filter((x) => lessonIds.has(lessonKey(x.id))).length;
  const quizzes = topics.filter((x) => { const s = subjects.find((k) => k.id === x.subjectId); return s && quizIds.has(quizKey(s, x.id, 'topic')); }).length;
  const missing = !HOSTED && topics.some((x) => !x.lessonError && !lessonIds.has(lessonKey(x.id)));
  const silent = !g.kind && !g.blocked;
  if (silent && !missing && !always) return null;
  // Lessons from before both languages existed stay readable until their new version is ready.
  const older = ready < topics.length && [...lessonIds].some((id) => !id.endsWith(':bi'));
  const time = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(g.resumeAt);
  const stopped = !!g.blocked || (silent && missing && !!sync.error);
  return (
    <section className={stopped ? 'gen gen-blocked' : 'gen'} aria-live="polite">
      {g.blocked ? <p>{t.errors[g.blocked]}{g.resumeAt > 0 && ` ${HOSTED || g.kind === 'ocr' ? t.resumeAt(time) : t.resumeAlone(time)}`}</p>
        : g.kind ? <p>{t.gen[g.kind]}: <bdi>{g.label}</bdi></p>
        : !missing ? <p>{topics.length ? t.allReady : t.nothingToWrite}</p>
        : <p>{sync.error ? t.syncErrors[sync.error] : t.serverStarting}</p>}
      {(g.blocked || (silent && missing)) && <button className="text-btn" onClick={resumeNow}>{t.resumeNow}</button>}
      {!HOSTED && topics.length > 0 && (
        <>
          <Progress value={ready / topics.length} label={t.lessonsReady(ready, topics.length)} />
          <p className="muted small">{t.lessonsReady(ready, topics.length)}</p>
          {(always || ready === topics.length) && <p className="muted small">{t.quizzesReady(quizzes, topics.length)}</p>}
          {g.kind && g.kind !== 'ocr' && !g.blocked && <p className="muted small">{t.closedIsFine}</p>}
          {older && <p className="muted small">{t.rewritingBoth}</p>}
        </>
      )}
    </section>
  );
}
