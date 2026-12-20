import { useState } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { DayStrip, openDay } from '../components/DayStrip';
import { HoursCheck } from '../components/HoursCheck';
import { Empty, Icon } from '../components/ui';
import { addDays, daysBetween, formatDay, today, weekday } from '../lib/dates';
import { cardLoad, visible } from '../lib/cards';
import { useWide } from '../lib/desktop';
import { request } from '../lib/generator';
import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { BREAK_MINUTES, examOf } from '../lib/planner';
import { levelOf, pointsFor, streak, totalPoints } from '../lib/progress';
import { outlooks } from '../lib/outlook';
import { go } from '../lib/router';
import { sessionsOn, toggleSession, useStore } from '../lib/store';
import type { Session } from '../lib/types';

/** The lessons of one day: today, or any day picked from the strip. */
export function Today({ selected }: { selected: string }) {
  const { t, lang, duration } = useT();
  const { settings, subjects, topics, files, sessions, cards, attempts, stats, lessonIds, generator } = useStore();
  const wide = useWide();
  const now = today();
  const day = /^\d{4}-\d\d-\d\d$/.test(selected) ? selected : now;
  const isToday = day === now;
  const list = sessionsOn(sessions, day);
  // Cards belong to the day they are reviewed, so other days show only their sessions.
  const load = isToday ? cardLoad(visible(cards, new Map(subjects.map((s) => [s.id, s.mode]))), now) : { left: 0, done: 0, minutes: 0 };
  const cardsDone = load.left ? Math.floor((load.minutes * load.done) / (load.done + load.left)) : load.minutes;
  const total = list.reduce((n, s) => n + s.minutes, 0) + load.minutes;
  const done = list.filter((s) => s.doneAt).reduce((n, s) => n + s.minutes, 0) + cardsDone;
  const lessons = list.filter((s) => s.kind === 'learn');
  const openLessons = lessons.filter((s) => !s.doneAt).length;
  const others = list.length - lessons.length + (load.minutes > 0 ? 1 : 0);
  const openOthers = list.filter((s) => s.kind !== 'learn' && !s.doneAt).length + (load.left ? 1 : 0);
  // Once the lessons are done, what is left to do takes the headline.
  const lessonsFirst = lessons.length > 0 && (openLessons > 0 || openOthers === 0);
  const nameOf = (d: string) => (d === addDays(now, 1) ? t.tomorrow : d === addDays(now, -1) ? t.yesterday : formatDay(d, lang));
  const nextDay = sessions.filter((s) => !s.doneAt && s.date > day).map((s) => s.date).sort()[0];
  const nextButton = nextDay && <button className="btn quiet" onClick={() => openDay(nextDay)}>{t.nextDay(nameOf(nextDay))}</button>;
  const finished = total > 0 && done === total && !load.left;
  const points = totalPoints(sessions, attempts, stats, settings.pointsReset);
  const modeOf = new Map(subjects.map((s) => [s.id, s.mode]));
  // Hosted version: lessons are written on request, so offer today's in one tap.
  const missing = [...new Set(list.filter((s) => !s.doneAt && s.kind === 'learn').map((s) => s.topicIds[0]))]
    .filter((id) => { const x = topics.find((k) => k.id === id); return x && !lessonIds.has(`${id}:${modeOf.get(x.subjectId)}`); });
  const level = levelOf(points);
  const run = streak(sessions, settings, now, [...attempts.map((a) => a.date), ...stats.map((s) => s.id)]);
  const isOff = settings.offWeekdays.includes(weekday(day)) || settings.offDates.includes(day);
  const exams = subjects.map((s) => ({ s, date: examOf(s, settings.examStart) })).filter((x) => x.date && x.date >= now).sort((a, b) => a.date.localeCompare(b.date));

  const notices = (
    <>
      <GeneratorBar />
      <HoursCheck onlyProblems />

      {HOSTED && missing.length > 0 && !generator.running && (
        <section className="gen"><p>{t.prepareToday(missing.length)}</p><p className="muted small">{t.usesClaude}</p><button className="text-btn" onClick={() => void request('lesson', ...missing)}>{t.prepareButton}</button></section>
      )}
    </>
  );

  return (
    <main className="split">
      <div className="split-main">
      <div className="day-head">
        <p>{formatDay(day, lang)}</p>
        <p className="stats">
          {run > 0 && <span className="streak"><Icon name="flame" size={18} />{t.streak(t.days(run))}</span>}
          <span>{t.level(level.level)}</span><span>{t.points(points)}</span>
        </p>
      </div>

      {topics.length > 0 && <DayStrip selected={day} />}
      {exams.filter((e) => e.date === day).map((e) => <p className="exam-mark" key={e.s.id}>{t.examOf(e.s.name)}</p>)}

      {total > 0 ? (
        <section className="hero">
          <p>{isToday ? (finished ? t.finishedToday : t.mustFinish) : finished ? t.finishedOf(nameOf(day)) : t.lessonsOf(nameOf(day))}</p>
          <h1>{lessonsFirst ? t.lessonCount(lessons.length) : t.tasks(finished ? others : openOthers)}</h1>
          {/* One block per thing to finish today. */}
          <div className="ribbon" aria-hidden="true">
            {load.minutes > 0 && <span className={load.left ? 'cards' : 'cards is-done'}  />}
            {list.map((s) => <span key={s.id} className={s.doneAt ? `${s.kind} is-done` : s.kind} />)}
          </div>
          <p className="hero-foot">{finished ? (isToday ? t.dayDone : t.dayComplete) : <>{openLessons < lessons.length && openLessons > 0 && <span>{t.remaining(t.lessonCount(openLessons))}</span>}{lessonsFirst && others > 0 && <span>{t.tasks(others)}</span>}<span>{t.aboutTime(duration(total - done))}</span></>}</p>
        </section>
      ) : !subjects.length ? (
        <Empty title={t.noTopics} text={t.noTopicsText}><button className="btn" onClick={() => go('add')}>{t.addSubject}</button></Empty>
      ) : !topics.length ? (
        files.length ? <Empty title={t.preparing} text={t.preparingText} /> : <Empty title={t.noFiles} text={t.noFilesText}><button className="btn" onClick={() => go('subjects')}>{t.subjects}</button></Empty>
      ) : isOff && nextDay ? (
        <Empty title={t.dayOff} text={t.dayOffText}>{nextButton}</Empty>
      ) : !isToday ? (
        <Empty title={t.freeDay} text={t.freeDayText}>{nextButton}</Empty>
      ) : (
        <Empty title={t.nothingLeft} text={exams.length || settings.examStart ? t.nothingLeftText : t.noDate}>
          {nextButton}
        </Empty>
      )}

      {!wide && notices}

      {total > 0 && (
        <ol className="sessions">
          {load.minutes > 0 && (
            <li>
              <article className={`session cards${load.left ? '' : ' is-done'}`}>
                <span className="check" role="img" aria-label={load.left ? t.cardsToday(load.left) : t.cardsDone}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9" pathLength="1" /></svg></span>
                <div className="session-main">{load.left ? <button className="session-title" onClick={() => go('cards')}>{t.cardsToday(load.left)}</button> : <p className="session-title">{t.cardsDone}</p>}</div>
                <span className="session-time">{duration(load.minutes)}</span>
              </article>
              {list.length > 0 && <p className="break">{t.breakFor(t.minutes(BREAK_MINUTES))}</p>}
            </li>
          )}
          {list.map((s, i) => (
            <li key={s.id}>
              <SessionRow session={s} locked={day < now} />
              {i < list.length - 1 && <p className="break">{t.breakFor(t.minutes(BREAK_MINUTES))}</p>}
            </li>
          ))}
        </ol>
      )}

      {finished && (
        <section className="finished"><p>{isToday ? t.dayDoneText : t.dayComplete}</p>{nextButton}</section>
      )}

      {!wide && <OutlookList />}
      </div>
      {wide && <aside className="split-side">{notices}<OutlookList /></aside>}
    </main>
  );
}

/** Answers "will I make it?" for every exam, every day. */
export function OutlookList() {
  const { t, lang } = useT();
  const { subjects, topics, sessions, shortages, settings } = useStore();
  const day = today();
  const list = outlooks(subjects, topics, sessions, shortages.map((x) => x.subjectId), settings.examStart, day);
  if (!list.length) return null;
  const label = { ok: t.stateOk, tight: t.stateTight, short: t.stateShort };
  return (
    <section className="exams"><h2>{t.exams}</h2>
      <ul>{list.map((o) => {
        const left = daysBetween(day, o.exam);
        return (
          <li key={o.subject.id}>
            <div><strong dir="auto">{o.subject.name}</strong><span>{left === 0 ? t.examToday : left === 1 ? t.examTomorrow : t.examIn(t.days(left))}</span></div>
            <p className={`outlook ${o.state}`}>{label[o.state]}</p>
            {o.state !== 'short' && <p className="muted small">{o.learnedBy ? t.learnedBy(formatDay(o.learnedBy, lang, { weekday: 'long', day: 'numeric', month: 'long' }), t.days(o.spare)) : t.allLearned}</p>}
          </li>
        );
      })}</ul>
    </section>
  );
}

/** `locked` keeps the mark of a past day visible but unchangeable. */
export function SessionRow({ session: s, readOnly, locked }: { session: Session; readOnly?: boolean; locked?: boolean }) {
  const { t, duration } = useT();
  const { subjects, topics, attempts } = useStore();
  const [earned, setEarned] = useState(false);
  const subject = subjects.find((x) => x.id === s.subjectId);
  const list = s.topicIds.map((id) => topics.find((x) => x.id === id)).filter((x) => !!x);
  const single = s.kind === 'learn' || s.kind === 'weak';
  const tried = list[0] && attempts.find((a) => a.topicId === list[0].id && a.kind === 'topic');
  const title = s.kind === 'weak' ? `${t.strengthen}: ${list[0]?.title ?? ''}` : s.kind === 'learn' ? list[0]?.title ?? t.learn : `${s.kind === 'final' ? t.final : t.review}: ${t.topics(list.length)}`;

  return (
    <article className={`session ${s.kind}${s.doneAt ? ' is-done' : ''}`}>
      {!readOnly && (
        <button className="check" disabled={locked} aria-pressed={!!s.doneAt} aria-label={`${s.doneAt ? t.undo : t.markDone}: ${title}`}
          onClick={() => { setEarned(!s.doneAt); void toggleSession(s.id); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.500l4 4 8-9" pathLength="1" /></svg>
          {earned && s.doneAt && <span className="earned" dir="ltr" aria-hidden="true">+{pointsFor(s)}</span>}
        </button>
      )}
      <div className="session-main">
        {single && list[0] ? <button className="session-title" onClick={() => go(`topic/${list[0].id}`)} dir="auto">{title}</button> : <p className="session-title">{title}</p>}
        <p className="muted small"><bdi>{subject?.name}</bdi>{s.parts && s.parts > 1 ? <span>{t.part(s.part!, s.parts)}</span> : null}</p>
        {single && !readOnly && s.doneAt && list[0]?.doneOn && (!tried || (s.kind === 'weak' && tried.at < s.doneAt)) && <button className="text-btn" onClick={() => go(`quiz/${list[0].id}`)}>{t.quizMe}</button>}
        {!single && !readOnly && <ul className="review-topics">{list.map((x) => <li key={x.id}><button dir="auto" onClick={() => go(`topic/${x.id}/summary`)}>{x.title}</button></li>)}</ul>}
      </div>
      <span className="session-time">{duration(s.minutes)}</span>
    </article>
  );
}
