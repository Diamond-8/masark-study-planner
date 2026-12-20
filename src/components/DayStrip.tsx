import { useEffect, useRef } from 'react';
import { addDays, daysBetween, formatDay, today, weekday } from '../lib/dates';
import { useT } from '../lib/i18n';
import { examOf } from '../lib/planner';
import { replace } from '../lib/router';
import { useStore } from '../lib/store';
import type { Day } from '../lib/types';
import { Icon } from './ui';

const PAST_DAYS = 14;
export const openDay = (day: Day) => replace(day === today() ? 'today' : `day/${day}`);

/** One calendar leaf per day, from the first days of study to the last exam. */
export function DayStrip({ selected }: { selected: Day }) {
  const { t, lang } = useT();
  const { sessions, subjects, settings } = useStore();
  const strip = useRef<HTMLDivElement>(null);
  const now = today();
  const exams = subjects.map((s) => examOf(s, settings.examStart)).filter((d) => d >= now);
  const used = sessions.map((s) => s.date).filter((d) => d >= addDays(now, -PAST_DAYS));
  const all = [...used, ...exams, now, selected].sort();
  const days = Array.from({ length: daysBetween(all[0], all.at(-1)!) + 1 }, (_, i) => addDays(all[0], i));

  const first = days[0];
  useEffect(() => {
    const box = strip.current;
    const leaf = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !leaf) return;
    const a = box.getBoundingClientRect();
    const b = leaf.getBoundingClientRect();
    box.scrollBy({ left: b.left + b.width / 2 - a.left - a.width / 2 });
  }, [selected, first]);

  return (
    <div className="days" role="group" aria-label={t.chooseDay} ref={strip}>
      {days.map((d) => {
        const list = sessions.filter((s) => s.date === d);
        const done = list.filter((s) => s.doneAt).length;
        const exam = exams.includes(d);
        const off = settings.offWeekdays.includes(weekday(d)) || settings.offDates.includes(d);
        const finished = list.length > 0 && done === list.length;
        const kind = exam ? 'exam' : finished ? 'done' : !list.length ? 'off' : d === now ? 'now' : 'study';
        const lessons = list.filter((s) => s.kind === 'learn').length;
        const state = exam ? t.chipExam : finished ? t.dayComplete : list.length ? (lessons ? t.lessonCount(lessons) : t.tasks(list.length)) : off ? t.chipOff : t.freeDay;
        return (
          <button key={d} className={`leaf ${kind}`} aria-current={d === selected ? 'date' : undefined} aria-label={`${formatDay(d, lang)}: ${state}`} onClick={() => openDay(d)}>
            <span className="leaf-top">{d === now ? t.today : formatDay(d, lang, { weekday: 'short' })}</span>
            <strong>{Number(d.slice(8))}</strong>
            <span className="leaf-foot">{exam ? t.chipExam : finished ? <Icon name="check" size={16} /> : list.length ? <i><b style={{ inlineSize: `${(done / list.length) * 100}%` }} /></i> : off ? <Icon name="moon" size={14} /> : null}</span>
          </button>
        );
      })}
    </div>
  );
}
