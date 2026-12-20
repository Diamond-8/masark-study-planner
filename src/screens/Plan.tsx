import { GeneratorBar } from '../components/GeneratorBar';
import { HoursCheck } from '../components/HoursCheck';
import { Empty, Header, toast } from '../components/ui';
import { useWide } from '../lib/desktop';
import { formatDay, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { examOf } from '../lib/planner';
import { replan, sessionsOn, useStore } from '../lib/store';
import type { Session } from '../lib/types';
import { OutlookList, SessionRow } from './Today';

function ShortageNotice() {
  const { t, duration } = useT();
  const { shortages, topics } = useStore();
  if (!shortages.length) return null;
  const missing = shortages.reduce((n, s) => n + s.missingMinutes, 0);
  const left = shortages.flatMap((s) => s.topicIds).map((id) => topics.find((x) => x.id === id)).filter((x) => !!x);
  return (
    <section className="notice">
      <h2>{t.shortTitle}</h2>
      <p>{t.shortText(duration(missing))}</p>
      <p>{t.shortHint}</p>
      <ul>{left.slice(0, 4).map((x) => <li key={x.id} dir="auto">{x.title}</li>)}{left.length > 4 && <li>{t.more(left.length - 4)}</li>}</ul>
    </section>
  );
}

const lessonsOn = (list: Session[]) => list.filter((s) => s.kind === 'learn').length;

export function Plan() {
  const { t, lang, duration } = useT();
  const { sessions, subjects, settings } = useStore();
  const wide = useWide();
  const from = today();
  const exams = subjects.map((s) => ({ name: s.name, date: examOf(s, settings.examStart) })).filter((x) => x.date >= from);
  const days = [...new Set([...sessions.filter((s) => s.date >= from).map((s) => s.date), ...exams.map((e) => e.date)])].sort();

  const overview = <><GeneratorBar /><HoursCheck /><ShortageNotice /><OutlookList /></>;

  return (
    <main className="split">
      <div className="split-main">
      <Header title={t.plan} />
      {!wide && overview}
      {sessions.some((s) => s.date >= from) ? (
        <>
          {days.map((day) => {
            const list = sessionsOn(sessions, day);
            return (
              <section className="plan-day" key={day}>
                <div className="plan-day-head"><h2>{day === from ? t.today : formatDay(day, lang)}</h2>
                  {list.length > 0 && <span>{lessonsOn(list) > 0 && `${t.lessonCount(lessonsOn(list))}، `}{t.aboutTime(duration(list.reduce((n, s) => n + s.minutes, 0)))}</span>}</div>
                {exams.filter((e) => e.date === day).map((e) => <p className="exam-mark" key={e.name}>{t.examOf(e.name)}</p>)}
                {list.length > 0 && <div className="plan-sessions">{list.map((s) => <SessionRow key={s.id} session={s} readOnly />)}</div>}
              </section>
            );
          })}
          <button className="btn quiet wide" onClick={() => void replan().then(() => toast(t.rebalanced))}>{t.rebalance}</button>
        </>
      ) : <Empty title={t.nothingLeft} text={t.emptyPlan} />}
      </div>
      {wide && <aside className="split-side">{overview}</aside>}
    </main>
  );
}
