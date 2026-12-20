import { useEffect, useState } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { isolate, Line, RichText, SlideRef, directionOf, textDir } from '../components/RichText';
import { SlideViewer } from '../components/SlideViewer';
import { Confirm, Empty, Header, Icon, Segmented, toast } from '../components/ui';
import { db } from '../lib/db';
import { regenerateLesson, request } from '../lib/generator';
import { useWide } from '../lib/desktop';
import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { go, goBack } from '../lib/router';
import { setTopicDone, useStore } from '../lib/store';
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
  const lessonId = `${id}:${subject?.mode}`;
  const stored = lessonIds.has(lessonId);

  useEffect(() => {
    let live = true;
    setLesson(null);
    setShown(new Set());
    if (stored) void db().then((d) => d.get('lessons', lessonId)).then((l) => live && setLesson(l ?? null));
    return () => { live = false; };
  }, [lessonId, stored, topic?.refresh]);

  if (!topic || !subject || !file) return <main><Header title={t.topicsTitle} onBack={() => goBack('today')} /></main>;
  const mode = subject.mode;
  const writing = generator.running && generator.kind === 'lesson' && generator.label === topic.title;
  const change = (v: Tab) => { setTab(v); window.scrollTo({ top: 0 }); };

  const actions = (
    <>
          <div className="subject-tools">
            <button className="btn quiet" onClick={() => go(`quiz/${id}`)}><Icon name="quiz" size={20} />{t.quizMe}</button>
            <button className="btn quiet" onClick={() => go(`cards/${id}`)}><Icon name="cards" size={20} />{t.cards} ({cards.filter((c) => c.topicId === id && (c.own || c.mode === mode)).length})</button>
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
          <div className="tabs-sticky"><Segmented label={topic.title} value={tab} onChange={change} options={[
            { value: 'explanation', label: t.explanation }, { value: 'memorize', label: t.memorize }, { value: 'understand', label: t.understand }, { value: 'summary', label: t.summary },
          ]} /></div>

          {tab === 'explanation' && <RichText text={lesson.explanation} mode={mode} onSlide={setSlide} />}

          {tab === 'memorize' && (
            // Answers start hidden: trying to recall first is what makes them stick.
            <ul className="recall prose" dir={directionOf(mode)}>
              {lesson.mustMemorize.map((m, i) => (
                <li key={i} dir={textDir(`${m.term} ${m.content}`, mode)}>
                  <button className="recall-term" aria-expanded={shown.has(i)} onClick={() => setShown((old) => { const s = new Set(old); if (!s.delete(i)) s.add(i); return s; })}>{isolate(m.term)}</button>
                  {shown.has(i) ? <div className="recall-answer"><Line text={m.content} mode={mode} onSlide={setSlide} /><span className="refs">{m.slides.map((n) => <SlideRef key={n} n={n} onOpen={setSlide} />)}</span></div>
                    : <p className="recall-hint muted small" dir="auto">{t.showAnswer}</p>}
                </li>
              ))}
            </ul>
          )}

          {tab === 'understand' && (
            <div className="prose ideas" dir={directionOf(mode)}>
              {lesson.mustUnderstand.map((u, i) => (
                <section key={i} dir={textDir(`${u.concept} ${u.why}`, mode)}><h3>{isolate(u.concept)}</h3><Line text={u.why} mode={mode} onSlide={setSlide} /><span className="refs">{u.slides.map((n) => <SlideRef key={n} n={n} onOpen={setSlide} />)}</span></section>
              ))}
            </div>
          )}

          {tab === 'summary' && <RichText text={lesson.summary.map((s) => `- ${s}`).join('\n')} mode={mode} onSlide={setSlide} />}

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
