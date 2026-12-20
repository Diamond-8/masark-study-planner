import { useMemo } from 'react';
import { today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { lessonsPerDay, safeHours } from '../lib/outlook';
import { examOf } from '../lib/planner';
import { planInput, updateSettings, useStore } from '../lib/store';
import { toast } from './ui';

/** Says whether the chosen hours are enough, and offers the number that is. */
export function HoursCheck({ onlyProblems }: { onlyProblems?: boolean }) {
  const { t } = useT();
  const { settings, subjects, topics, sessions, files, attempts, cards } = useStore();
  const day = today();
  const active = subjects.some((s) => examOf(s, settings.examStart) > day && topics.some((x) => x.subjectId === s.id && !x.doneOn));
  // Today may be partly over, so the check looks at whole days and ignores the clock.
  const result = useMemo(() => {
    if (!active) return null;
    const input = { ...planInput(), minutesLeftToday: undefined };
    const needed = safeHours(input);
    return { needed, daily: needed ? lessonsPerDay(input, needed) : 0, withoutBreaks: settings.offWeekdays.length ? safeHours({ ...input, offWeekdays: [] }) : null };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, day, settings.examStart, settings.offWeekdays, settings.offDates, subjects, topics, sessions, attempts, cards]);
  if (!result) return null;

  const { needed, withoutBreaks, daily } = result;
  const left = topics.filter((x) => !x.doneOn && subjects.some((s) => s.id === x.subjectId && examOf(s, settings.examStart) > day)).length;
  const enough = needed !== null && settings.hoursPerDay >= needed;
  if (enough && onlyProblems) return null;
  const counted = files.filter((f) => f.status === 'ready').length;
  const waiting = files.length - counted;
  const set = (hoursPerDay: number, offWeekdays = settings.offWeekdays) => void updateSettings({ hoursPerDay, offWeekdays }, { replan: true }).then(() => toast(t.rebalanced));
  const mine = t.perDay(t.hours(settings.hoursPerDay));

  return (
    <section className={enough ? 'hours-check is-enough' : 'hours-check'} aria-live="polite">
      <h2>{enough ? t.hoursEnough(mine) : t.hoursNotEnough(mine)}</h2>
      <p>{enough ? (needed < settings.hoursPerDay ? t.hoursCouldBe(t.hours(needed)) : t.hoursJustRight) : needed === null ? t.hoursImpossible : t.hoursNeed(t.lessonCount(left), t.lessonCount(daily), t.hours(needed))}</p>
      {!enough && <div className="row-actions">
        {needed !== null && <button className="btn compact" onClick={() => set(needed)}>{t.makeIt(t.hours(needed))}</button>}
        {withoutBreaks !== null && (needed === null || withoutBreaks < needed) && <button className="btn quiet compact" onClick={() => set(Math.max(withoutBreaks, settings.hoursPerDay), [])}>{t.noDaysOff(t.hours(Math.max(withoutBreaks, settings.hoursPerDay)))}</button>}
      </div>}
      <p className="muted small">{t.basedOn(counted)}{waiting > 0 && ` ${t.notCounted(t.filesCount(waiting))}`}</p>
    </section>
  );
}
