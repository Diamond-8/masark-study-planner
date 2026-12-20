import { useEffect, useState } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { DualBlocks, DualLine, DualRich, LanguageChoice } from '../components/Dual';
import { SlideRef, splitInlineList } from '../components/RichText';
import { SlideViewer } from '../components/SlideViewer';
import { Confirm, Empty, Header, Icon, Segmented, toast } from '../components/ui';
import { db } from '../lib/db';
import { regenerateLesson, request } from '../lib/generator';
import { useWide } from '../lib/desktop';
import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { go, goBack } from '../lib/router';
import { lessonKey } from '../lib/prompts';
import { isShown } from '../lib/cards';
import { save, setTopicDone, useStore } from '../lib/store';
import type { Lesson } from '../lib/types';

type Tab = 'explanation' | 'memorize' | 'understand' | 'summary';

export function LessonPage({ id, initial }: { id: string; initial?: string }) {
  const { t } = useT();
  const { topics, subjects, files, lessonIds, generator, cards } = useStore();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [tab, setTab] = useState<Tab>(initial === 'summary' ? 'summary' : 'explanation');
  const [slide, openSlide] = useState(0);
  /** Counts clicks on references, so the panel returns to a slide that was clicked twice. */
  const [clicks, setClicks] = useState(0);
  const setSlide = (n: number) => { openSlide(n); setClicks((c) => c + 1); };
  const wide = useWide();
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [rewriting, setRewriting] = useState(false);

  const topic = topics.find((x) => x.id === id);
  const subject = subjects.find((s) => s.id === topic?.subjectId);
  const file = files.find((f) => f.id === topic?.fileId);
  const ready = lessonIds.has(lessonKey(id));
  // Until the version in both languages is written, the older one stays readable.
  const older = [`${id}:${subject?.mode}`, `${id}:mixed`, `${id}:ar`, `${id}:en`].find((k) => lessonIds.has(k));
  const lessonId = ready || !older ? lessonKey(id) : older;
  const stored = lessonIds.has(lessonId);

  useEffect(() => {
    let live = true;
    setLesson(null);
    setShown(new Set());
    if (stored) void db().then((d) => d.get('lessons', lessonId)).then((l) => live && setLesson(l ?? null));
    return () => { live = false; };
  }, [lessonId, stored]);

  // The lesson being read goes to the front of the queue.
  const ask = !HOSTED && !ready && !!topic && !topic.lessonError;
  useEffect(() => { if (ask) void request('lesson', id); }, [ask, id]);

  if (!topic || !subject || !file) return <main><Header title={t.topicsTitle} onBack={() => goBack('today')} /></main>;
  const mode = subject.mode;
  const writing = generator.running && generator.kind === 'lesson' && generator.label === topic.title;
  const change = (v: Tab) => { setTab(v); window.scrollTo({ top: 0 }); };

  const actions = (
    <>
          <div className="subject-tools">
            <button className="btn quiet" onClick={() => go(`quiz/${id}`)}><Icon name="quiz" size={20} />{t.quizMe}</button>
            <button className="btn quiet" onClick={() => go(`cards/${id}`)}><Icon name="cards" size={20} />{t.cards} ({cards.filter((c) => c.topicId === id && isShown(c, mode)).length})</button>
          </div>
          <button className={topic.doneOn ? 'btn quiet wide' : 'btn wide'} onClick={() => void setTopicDone(id, !topic.doneOn).then(() => !topic.doneOn && toast(t.topicDone))}>{topic.doneOn ? t.reopenTopic : t.finishTopic}</button>
          <button className="text-btn center" onClick={() => setRewriting(true)}>{t.rewrite}</button>
    </>
  );

  return (
    <main className="lesson split">
      <div className="split-main">
      <Header title={topic.title} onBack={() => goBack(`subject/${subject.id}`)} />
      <p className="lesson-meta muted small"><bdi>{subject.name}</bdi><button className="text-btn" onClick={() => setSlide(topic.from)}>{t.slidesRange(topic.from, topic.to)}</button><span>{t.minutes(topic.minutes)}</span><span>{t.difficulty} {topic.difficulty}/5</span></p>

      {lesson ? (
        <>
          <LanguageChoice label={t.explainLang} value={mode} onChange={(v) => void save('subjects', { ...subject, mode: v })} />
          <div className="tabs-sticky"><Segmented label={topic.title} value={tab} onChange={change} options={[
            { value: 'explanation', label: t.explanation }, { value: 'memorize', label: t.memorize }, { value: 'understand', label: t.understand }, { value: 'summary', label: t.summary },
          ]} /></div>

          {!ready && <div className="rewriting"><p className="muted small">{t.olderLesson}</p><GeneratorBar /></div>}

          {tab === 'explanation' && <DualBlocks blocks={lesson.blocks ?? [{ en: lesson.explanation, ar: '' }]} view={mode} onSlide={setSlide} />}

          {tab === 'memorize' && (
            // Answers start hidden: trying to recall first is what makes them stick.
            <ul className="recall prose">
              {lesson.mustMemorize.map((m, i) => (
                <li key={i}>
                  <button className="recall-term" aria-expanded={shown.has(i)} onClick={() => setShown((old) => { const s = new Set(old); if (!s.delete(i)) s.add(i); return s; })}><DualLine en={m.term} ar={m.ar?.term} view={mode} /></button>
                  {shown.has(i) ? <div className="recall-answer"><DualRich en={splitInlineList(m.content)} ar={m.ar && splitInlineList(m.ar.content)} view={mode} onSlide={setSlide} /><span className="refs">{m.slides.map((n) => <SlideRef key={n} n={n} onOpen={setSlide} />)}</span></div>
                    : <p className="recall-hint muted small" dir="auto">{t.showAnswer}</p>}
                </li>
              ))}
            </ul>
          )}

          {tab === 'understand' && (
            <div className="prose ideas">
              {lesson.mustUnderstand.map((u, i) => (
                <section key={i}><h3><DualLine en={u.concept} ar={u.ar?.concept} view={mode} /></h3><DualRich en={splitInlineList(u.why)} ar={u.ar && splitInlineList(u.ar.why)} view={mode} onSlide={setSlide} /><span className="refs">{u.slides.map((n) => <SlideRef key={n} n={n} onOpen={setSlide} />)}</span></section>
              ))}
            </div>
          )}

          {tab === 'summary' && <ul className="summary-list">{lesson.summary.map((s, i) => <li key={i}><DualRich en={s} ar={lesson.summaryAr?.[i]} view={mode} onSlide={setSlide} /></li>)}</ul>}

          <p className="muted small note">{t.aiNote}</p>
          {!wide && actions}
        </>
      ) : stored ? <div className="skeleton tall" />
        : topic.lessonError ? <Empty title={t.lessonFailed} text={t.errors[topic.lessonError] ?? ''}><button className="btn" onClick={() => void request('lesson', topic.id)}>{t.retry}</button></Empty>
        : HOSTED && !writing ? <><Empty title={t.lessonNone} text={t.usesClaude}><button className="btn" onClick={() => void request('lesson', topic.id)}>{t.writeLesson}</button></Empty><GeneratorBar /></>
        : <><Empty title={writing ? t.lessonWriting : t.lessonWaiting} text={writing ? t.lessonWritingText : t.lessonWaitingText} /><GeneratorBar />{writing && <div className="skeleton tall" />}</>}

      </div>
      {wide && <aside className="split-side"><SlideViewer key={clicks} file={file} start={slide || topic.from} />{lesson && actions}</aside>}
      {!wide && slide > 0 && <SlideViewer file={file} start={slide} onClose={() => setSlide(0)} />}
      {rewriting && <Confirm text={t.rewriteQ} action={t.rewrite} onClose={() => setRewriting(false)} onConfirm={() => void regenerateLesson(topic, lessonId)} />}
    </main>
  );
}
