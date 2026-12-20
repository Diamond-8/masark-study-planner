import { useEffect, useRef, useState } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { HoursCheck } from '../components/HoursCheck';
import { Confirm, Header, Icon, Segmented, Stepper, toast, Weekdays } from '../components/ui';
import { checkAccess } from '../lib/ai';
import { AiError } from '../lib/gemini';
import { createBackup, deliver, restoreBackup } from '../lib/backup';
import { formatDay, today } from '../lib/dates';
import { kick } from '../lib/generator';
import { useT } from '../lib/i18n';
import { APP_VERSION, HOSTED } from '../lib/platform';
import { flush } from '../lib/cloud';
import { syncNow } from '../lib/sync';
import { levelOf, totalPoints } from '../lib/progress';
import { resetPoints, updateSettings, useStore, wipeAll } from '../lib/store';

/** Access code box with a live check. Shared with onboarding. */
export function AccessCode({ onOk }: { onOk?: () => void }) {
  const { t } = useT();
  const { settings } = useStore();
  const [code, setCode] = useState(settings.accessCode);
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    setResult('');
    try {
      await checkAccess(code);
      await updateSettings({ accessCode: code.trim() });
      setResult('ok');
      kick();
      onOk?.();
    } catch (e) {
      setResult(e instanceof AiError ? e.code : 'server');
    }
    setBusy(false);
  };
  return (
    <div className="field">
      <label className="label" htmlFor="code">{t.accessCode}</label>
      <div className="inline"><input id="code" type="password" autoComplete="off" autoCapitalize="none" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" />
        <button type="button" className="btn compact" onClick={() => void check()} disabled={busy || !code.trim()}>{t.check}</button></div>
      <small className="muted">{t.accessCodeHint}</small>
      {result && <p className={result === 'ok' ? 'success' : 'error'} role="status">{result === 'ok' ? t.connected : t.errors[result]}</p>}
    </div>
  );
}

export function SettingsPage() {
  const { t, lang } = useT();
  const { settings: s, sync, sessions, attempts, stats } = useStore();
  const points = totalPoints(sessions, attempts, stats, s.pointsReset);
  const [resetting, setResetting] = useState(false);
  const [withFiles, setWithFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState<File | null>(null);
  const [wiping, setWiping] = useState(false);
  const [used, setUsed] = useState(0);
  const [prepared, setPrepared] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? 0)); }, []);

  // Two taps on purpose: iOS only opens the share sheet directly after a tap, and building the file takes time.
  const build = async () => {
    setBusy(true);
    try { setPrepared(await createBackup(withFiles)); } catch (e) { console.error(e); toast(t.exportFailed); }
    setBusy(false);
  };

  return (
    <main className="wide">
      <Header title={t.settings} />
      <div className="panels">
      <section className="panel"><h2>{t.studyTime}</h2>
        <label className="field"><span className="label">{t.examStart}</span><input type="date" value={s.examStart} onChange={(e) => void updateSettings({ examStart: e.target.value }, { replan: true })} />{s.examStart && s.examStart < today() && <span className="error">{t.pastDate}</span>}</label>
        <div className="field"><span className="label">{t.hoursPerDay}</span><Stepper label={t.hoursPerDay} value={s.hoursPerDay} min={0.5} max={14} step={0.5} format={t.hours} onChange={(hoursPerDay) => void updateSettings({ hoursPerDay }, { replan: true })} /></div>
        <HoursCheck />
        <div className="field"><span className="label">{t.offDays}</span><Weekdays value={s.offWeekdays} onChange={(offWeekdays) => void updateSettings({ offWeekdays }, { replan: true })} /></div>
        <div className="field"><label className="label" htmlFor="off">{t.offDates}</label>
          <input id="off" type="date" min={today()} value="" onChange={(e) => e.target.value && !s.offDates.includes(e.target.value) && void updateSettings({ offDates: [...s.offDates, e.target.value].sort() }, { replan: true })} />
          {s.offDates.filter((d) => d >= today()).length > 0 && <div className="weekdays">{s.offDates.filter((d) => d >= today()).map((d) => <button key={d} type="button" aria-label={`${t.remove} ${d}`} aria-pressed onClick={() => void updateSettings({ offDates: s.offDates.filter((x) => x !== d) }, { replan: true })}>{formatDay(d, lang, { day: 'numeric', month: 'short' })} ×</button>)}</div>}
        </div>
      </section>

      <section className="panel"><h2>{t.appearance}</h2>
        <div className="field"><span className="label">{t.uiLang}</span><Segmented label={t.uiLang} value={s.lang} onChange={(v) => void updateSettings({ lang: v })} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} /></div>
        <div className="field"><span className="label">{t.theme}</span><Segmented label={t.theme} value={s.theme} onChange={(v) => void updateSettings({ theme: v })} options={[{ value: 'auto', label: t.auto }, { value: 'light', label: t.light }, { value: 'dark', label: t.dark }]} /></div>
        <div className="field"><span className="label">{t.textSize}</span><Stepper label={t.textSize} value={Math.round(s.textScale * 100)} min={85} max={145} step={10} format={(v) => `${v}%`} onChange={(v) => void updateSettings({ textScale: v / 100 })} /><div className="prose sample"><p>{t.sample}</p></div></div>
      </section>

      <section className="panel"><h2>{t.pointsTitle}</h2>
        <p className="points-now"><Icon name="star" size={28} /><strong>{t.points(points)}</strong><span className="muted">{t.level(levelOf(points).level)}</span></p>
        <div className="row-actions"><button className="btn quiet" disabled={!points} onClick={() => setResetting(true)}>{t.resetPoints}</button></div>
      </section>

      {!HOSTED && <section className="panel"><h2>{t.writingTitle}</h2><GeneratorBar always /></section>}

      {!HOSTED && <section className="panel"><h2>{t.ai}</h2><AccessCode onOk={() => void syncNow()} /></section>}

      {!HOSTED && s.accessCode && <section className="panel"><h2>{t.sync}</h2><p>{t.syncText}</p>
        <p className="field"><bdi className="sync-link" dir="ltr">{location.host}</bdi></p>
        <p className={sync.error ? 'error' : 'muted small'} role="status">{sync.busy ? t.syncing : sync.error ? t.syncErrors[sync.error] : sync.at ? t.syncedAt(new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(sync.at)) : ''}</p>
        <div className="row-actions"><button className="btn quiet" disabled={sync.busy} onClick={() => void syncNow()}>{t.syncNow}</button></div>
      </section>}

      <section className="panel"><h2>{t.backup}</h2><p>{HOSTED ? t.backupTextHosted : t.backupText}</p>
        <label className="switch"><input type="checkbox" checked={withFiles} onChange={(e) => { setWithFiles(e.target.checked); setPrepared(null); }} /><span>{t.withFiles}</span></label>
        <div className="row-actions">
          {prepared ? <button className="btn" onClick={() => void deliver(prepared).then(() => setPrepared(null))}>{t.save} ({(prepared.size / 1e6).toFixed(1)} MB)</button>
            : <button className="btn" disabled={busy} onClick={() => void build()}>{t.export}</button>}
          <button className="btn quiet" onClick={() => input.current?.click()}>{t.import}</button>
        </div>
        <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={(e) => { setImporting(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        {!HOSTED && used > 0 && <p className="muted small">{t.storage(`${(used / 1e6).toFixed(0)} MB`)}</p>}
        <button className="text-btn danger-text" onClick={() => setWiping(true)}>{t.wipe}</button>
      </section>
      </div>
      <p className="muted small">{t.version(APP_VERSION)}</p>
      {importing && <Confirm text={t.importQ} action={t.replace} onClose={() => setImporting(null)} onConfirm={() => void restoreBackup(importing).then(() => { toast(t.imported); kick(); }, (e) => { console.error(e); toast(t.notBackup); })} />}
      {resetting && <Confirm text={t.resetPointsQ} action={t.resetPoints} onClose={() => setResetting(false)} onConfirm={() => void resetPoints().then(() => toast(t.pointsCleared))} />}
      {wiping && <Confirm text={HOSTED ? t.wipeQHosted : t.wipeQ} action={t.wipe} onClose={() => setWiping(false)} onConfirm={() => void wipeAll().then(() => (HOSTED ? flush() : undefined)).then(() => location.reload())} />}
    </main>
  );
}
