import { useState } from 'react';
import { Segmented, Stepper, Weekdays } from '../components/ui';
import { today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { kick } from '../lib/generator';
import { getState, updateSettings, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { AccessCode } from './Settings';

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function Onboarding() {
  const { t } = useT();
  const { settings: s } = useStore();
  const [step, setStep] = useState(isIos && !installed && !HOSTED ? 0 : 1);
  /** The student already uses the app on another device. */
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState('');
  const join = async () => {
    setProblem('');
    if (!(await syncNow())) return setProblem(t.syncErrors[getState().sync.error || 'server']);
    if (getState().settings.onboarded) return kick();
    setProblem(t.joinEmpty);
  };
  const finish = () => void updateSettings({ onboarded: true }).then(kick);

  return (
    <main className="onboarding">
      <Segmented label={t.uiLang} value={s.lang} onChange={(lang) => void updateSettings({ lang })} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} />
      <div className="onboarding-body">
        {step === 0 && <><h1>{t.install}</h1><p>{t.installText}</p></>}
        {step === 1 && <><div className="ribbon big" aria-hidden="true"><span className="learn is-done" style={{ flexGrow: 5 }} /><span className="review is-done" style={{ flexGrow: 2 }} /><span className="learn" style={{ flexGrow: 4 }} /><span className="final" style={{ flexGrow: 3 }} /></div><h1>{t.welcome}</h1><p>{t.welcomeText}</p></>}
        {step === 2 && <><h1>{t.whenExam}</h1><p>{t.whenExamText}</p><label className="field"><span className="label">{t.examStart}</span><input type="date" min={today()} value={s.examStart} onChange={(e) => void updateSettings({ examStart: e.target.value })} />{s.examStart && s.examStart <= today() && <span className="error">{t.pastDate}</span>}</label></>}
        {step === 3 && <><h1>{t.howMuch}</h1><p>{t.howMuchText}</p><Stepper label={t.hoursPerDay} value={s.hoursPerDay} min={0.5} max={14} step={0.5} format={t.hours} onChange={(hoursPerDay) => void updateSettings({ hoursPerDay })} /><div className="field"><span className="label">{t.offDays}</span><Weekdays value={s.offWeekdays} onChange={(offWeekdays) => void updateSettings({ offWeekdays })} /></div></>}
        {step === 4 && <><h1>{joining ? t.join : t.connect}</h1><p>{joining ? t.joinText : t.connectText}</p><AccessCode onOk={() => (joining ? void join() : finish())} />{joining && s.accessCode && !problem && <p className="muted" role="status">{t.syncing}</p>}{problem && <p className="error" role="status">{problem}</p>}</>}
      </div>
      <div className="onboarding-foot">
        {step === 0 && <button className="btn quiet wide" onClick={() => setStep(1)}>{t.continueHere}</button>}
        {step > 0 && step < 4 && <button className="btn wide" disabled={step === 2 && (!s.examStart || s.examStart <= today())} onClick={() => (HOSTED && step === 3 ? finish() : setStep(step + 1))}>{step === 1 ? t.start : HOSTED && step === 3 ? t.finish : t.next}</button>}
        {step === 1 && !HOSTED && <button className="text-btn center" onClick={() => { setJoining(true); setStep(4); }}>{t.joinLink}</button>}
        {step === 4 && !joining && <button className="text-btn center" onClick={finish}>{t.later}</button>}
        {step > 1 && <button className="text-btn center" onClick={() => { setStep(joining ? 1 : step - 1); setJoining(false); setProblem(''); }}>{t.back}</button>}
      </div>
    </main>
  );
}
