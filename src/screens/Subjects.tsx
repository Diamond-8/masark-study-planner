import { useRef, useState, type FormEvent } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { DualBlocks, LanguageChoice } from '../components/Dual';
import { SlideViewer } from '../components/SlideViewer';
import { Confirm, Empty, Header, Icon, Progress, Segmented, Sheet } from '../components/ui';
import { useFileDrop, useWide } from '../lib/desktop';
import { isShown } from '../lib/cards';
import { daysBetween, formatDay, today } from '../lib/dates';
import { ExtractError } from '../lib/extract';
import { allowFiles, request, retryFile } from '../lib/generator';
import { HOSTED } from '../lib/platform';
import { useT } from '../lib/i18n';
import { examOf } from '../lib/planner';
import { isWeak, masteryOf, progressOf } from '../lib/progress';
import { go, goBack, replace } from '../lib/router';
import { addFile, addSubject, removeFile, removeSubject, replan, save, useStore } from '../lib/store';
import type { ContentMode, StudyFile, Subject } from '../lib/types';

export function Subjects() {
  const { t, lang } = useT();
  const { subjects, topics, sessions, settings } = useStore();
  return (
    <main className="wide">
      <Header title={t.subjects} action={<button className="btn compact" onClick={() => go('add')}><Icon name="plus" size={20} />{t.addSubject}</button>} />
      <GeneratorBar />
      {!subjects.length && <Empty title={t.noSubjects} text={t.noSubjectsText} />}
      <ul className="subject-list">
        {subjects.map((s) => {
          const mine = topics.filter((x) => x.subjectId === s.id);
          const value = progressOf(mine, sessions);
          const exam = examOf(s, settings.examStart);
          const left = exam ? daysBetween(today(), exam) : -1;
          return (
            <li key={s.id}>
              <button onClick={() => go(`subject/${s.id}`)}>
                <span className="subject-top"><strong dir="auto">{s.name}</strong><span className="percent">{Math.round(value * 100)}%</span></span>
                <Progress value={value} label={s.name} />
                <span className="subject-foot muted small"><span>{t.topics(mine.length)}</span>
                  {exam && <span>{formatDay(exam, lang, { day: 'numeric', month: 'long' })}{left > 1 && ` (${t.examIn(t.days(left))})`}</span>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

function QuizLanguage({ value, onChange }: { value: ContentMode; onChange: (m: ContentMode) => void }) {
  const { t } = useT();
  return <div className="field"><span className="label">{t.quizLang}</span><Segmented label={t.quizLang} value={value} onChange={onChange} options={[{ value: 'mixed', label: t.both }, { value: 'en', label: 'English' }, { value: 'ar', label: t.arabic }]} /></div>;
}

function ModePicker({ value, onChange }: { value: ContentMode; onChange: (m: ContentMode) => void }) {
  const { t } = useT();
  const options: [ContentMode, string, string][] = [['mixed', t.both, t.mixedHint], ['en', t.english, t.englishHint], ['ar', t.arabic, t.arabicHint]];
  return (
    <fieldset className="choices"><legend>{t.explainLang}</legend>
      {options.map(([id, label, hint]) => (
        <label key={id}><input type="radio" name="mode" checked={value === id} onChange={() => onChange(id)} /><span><strong>{label}</strong><small>{hint}</small></span></label>
      ))}
    </fieldset>
  );
}

const errorCode = (e: unknown) =>
  e instanceof ExtractError ? e.code : (e as Error)?.name === 'QuotaExceededError' ? 'storage' : 'corrupt';

/** Reads files one after another, so a phone never holds two large files in memory. */
function useUploads() {
  const { t } = useT();
  const [current, setCurrent] = useState<{ name: string; done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<{ name: string; text: string }[]>([]);
  const upload = async (subjectId: string, files: File[]) => {
    const failed: { name: string; text: string }[] = [];
    for (const f of files) {
      setCurrent({ name: f.name, done: 0, total: 1 });
      try {
        await addFile(subjectId, f, (done, total) => setCurrent({ name: f.name, done, total }));
        allowFiles();
      } catch (e) {
        console.error(e);
        failed.push({ name: f.name, text: t.errors[errorCode(e)] });
      }
    }
    setCurrent(null);
    setErrors(failed);
    return failed;
  };
  const status = (
    <>
      {current && <div className="upload" aria-live="polite"><p>{t.readingFile('')}<bdi>{current.name}</bdi></p><Progress value={current.done / current.total} label={current.name} /></div>}
      {errors.map((e) => <p className="error" role="alert" key={e.name}><bdi>{e.name}</bdi>: {e.text}</p>)}
    </>
  );
  return { upload, status, busy: !!current, hasErrors: errors.length > 0 };
}

// iOS greys out .pptx in the picker when only the extension is given.
const ACCEPT = '.pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation';

export function AddSubject() {
  const { t } = useT();
  const { settings } = useStore();
  const [name, setName] = useState('');
  const [examDate, setExamDate] = useState('');
  const [mode, setMode] = useState<ContentMode>('mixed');
  const [quizMode, setQuizMode] = useState<ContentMode>('mixed');
  const [files, setFiles] = useState<File[]>([]);
  const [created, setCreated] = useState<Subject | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { upload, status, busy, hasErrors } = useUploads();

  const add = (picked: File[]) => setFiles((old) => [...old, ...picked.filter((p) => !old.some((o) => o.name === p.name && o.size === p.size))]);
  const { over, target } = useFileDrop(add, busy);
  const wide = useWide();

  const dateError = examDate ? (examDate <= today() ? t.pastDate : '') : settings.examStart <= today() ? t.needDate : '';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    void navigator.storage?.persist?.();
    const subject = created ?? (await addSubject({ name: name.trim(), examDate, mode, quizMode }));
    setCreated(subject);
    const failed = await upload(subject.id, files);
    setFiles([]);
    if (!failed.length) replace(`subject/${subject.id}`);
  };

  return (
    <main>
      <Header title={t.addSubject} onBack={() => goBack('subjects')} />
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span className="label">{t.files}</span>
          <button type="button" className={over ? 'drop is-over' : 'drop'} {...target} onClick={() => input.current?.click()} disabled={busy}><Icon name="file" /><strong>{t.addFiles}</strong><small>{t.fileTypes}{wide && ` (${t.orDrop})`}</small></button>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = '';
          }} />
          {files.length > 0 && <ul className="picked">{files.map((f) => <li key={f.name}><bdi>{f.name}</bdi>{!busy && <button type="button" className="icon-btn" aria-label={`${t.remove} ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}><Icon name="close" size={18} /></button>}</li>)}</ul>}
          {status}
        </div>
        <label className="field"><span className="label">{t.subjectName}</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.subjectNamePh} required maxLength={80} dir="auto" disabled={!!created} /></label>
        <label className="field"><span className="label">{t.examDate}</span><input type="date" value={examDate} min={today()} onChange={(e) => setExamDate(e.target.value)} disabled={!!created} />{dateError ? <span className="error">{dateError}</span> : <small className="muted">{t.examDateHint}</small>}</label>
        {!created && <><ModePicker value={mode} onChange={setMode} /><QuizLanguage value={quizMode} onChange={setQuizMode} /></>}
        <button className="btn wide" disabled={busy || !name.trim() || !files.length || !!dateError}>{t.createSubject}</button>
        {created && hasErrors && <button type="button" className="btn quiet wide" onClick={() => replace(`subject/${created.id}`)}>{created.name}</button>}
      </form>
    </main>
  );
}

function EditSubject({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const { t } = useT();
  const [draft, setDraft] = useState(subject);
  const [confirm, setConfirm] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await save('subjects', { ...draft, name: draft.name.trim() || subject.name });
    if (draft.examDate !== subject.examDate) await replan();
    onClose();
  };
  if (confirm) return <Confirm text={t.deleteSubjectQ} action={t.deleteSubject} onClose={() => setConfirm(false)} onConfirm={() => { replace('subjects'); void removeSubject(subject.id); }} />;
  return (
    <Sheet title={t.editSubject} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="label">{t.subjectName}</span><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required maxLength={80} dir="auto" /></label>
        <label className="field"><span className="label">{t.examDate}</span><input type="date" value={draft.examDate} onChange={(e) => setDraft({ ...draft, examDate: e.target.value })} />{draft.examDate && draft.examDate < today() && <span className="error">{t.pastDate}</span>}<small className="muted">{t.examDateHint}</small></label>
        <ModePicker value={draft.mode} onChange={(mode) => setDraft({ ...draft, mode })} />
        <QuizLanguage value={draft.quizMode} onChange={(quizMode) => setDraft({ ...draft, quizMode })} />
        <button className="btn wide">{t.save}</button>
        <button type="button" className="text-btn danger-text" onClick={() => setConfirm(true)}>{t.deleteSubject}</button>
      </form>
    </Sheet>
  );
}

export function SubjectPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const { subjects, files, topics, sessions, settings, attempts, cards } = useStore();
  const mastery = masteryOf(attempts);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState<StudyFile | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { upload, status, busy } = useUploads();
  const { over, target } = useFileDrop((picked) => void upload(id, picked), busy);
  const wide = useWide();
  const subject = subjects.find((s) => s.id === id);
  if (!subject) return <main><Header title={t.subjects} onBack={() => goBack('subjects')} /><Empty title={t.noSubjects} text={t.noSubjectsText} /></main>;
  const mine = topics.filter((x) => x.subjectId === id);
  const value = progressOf(mine, sessions);
  const exam = examOf(subject, settings.examStart);
  const overview = (
    <>
      <div className="subject-summary"><Progress value={value} label={subject.name} />
        <p className="muted small"><span>{Math.round(value * 100)}%</span>{exam && <span>{t.examDate}: {formatDay(exam, lang)}</span>}</p></div>
      <GeneratorBar />
      {mine.length > 0 && <div className="subject-tools">
        <button className="btn quiet" onClick={() => go(`mock/${id}`)}><Icon name="exam" size={20} />{t.mockExam}</button>
        <button className="btn quiet" onClick={() => go(`deck/${id}`)}><Icon name="cards" size={20} />{t.cards} ({cards.filter((c) => c.subjectId === id && isShown(c, subject.mode)).length})</button>
      </div>}
    </>
  );
  const more = <>{status}<button className="btn quiet wide" disabled={busy} onClick={() => input.current?.click()}><Icon name="plus" size={20} />{t.addFiles}</button></>;

  return (
    <main className={over ? 'split is-over' : 'split'} {...target}>
      <div className="split-main">
      <Header title={subject.name} onBack={() => goBack('subjects')} action={<button className="icon-btn" onClick={() => setEditing(true)} aria-label={t.editSubject}><Icon name="edit" /></button>} />
      {!wide && overview}
      {files.filter((f) => f.subjectId === id).map((f) => (
        <section className="file" key={f.id}>
          <div className="file-head"><div><h2 dir="auto">{f.name}</h2><p className="muted small">{t.slides(f.slideCount)}</p></div>
            <button className="icon-btn" onClick={() => setDeleting(f)} aria-label={`${t.deleteFile} ${f.name}`}><Icon name="trash" size={20} /></button></div>
          {!!f.unread && <p className="notice small">{t.unread(t.slides(f.unread))}</p>}
          {f.status === 'ocr' && <p className="muted pending">{t.fileOcr}</p>}
          {f.status === 'analyze' && <p className="muted pending">{t.fileAnalyze}</p>}
          {f.status === 'error' && <p className="error">{t.errors[f.error ?? 'server']} <button className="text-btn" onClick={() => void retryFile(f)}>{t.retry}</button></p>}
          {f.status === 'ready' && (
            <ul className="topic-list">
              {topics.filter((x) => x.fileId === f.id).sort((a, b) => a.order - b.order).map((x) => (
                <li key={x.id}><button onClick={() => go(`topic/${x.id}`)} className={x.doneOn ? 'is-done' : ''}>
                  <span className="dot">{x.doneOn && <Icon name="check" size={16} />}</span>
                  <span className="topic-name"><span dir="auto">{x.title}</span><small className="muted">{t.slidesRange(x.from, x.to)}{isWeak(mastery.get(x.id)) && <span className="weak-tag">{t.weakTag}</span>}</small></span>
                  <small className="muted">{t.minutes(x.minutes)}</small></button></li>
              ))}
              <li><button onClick={() => go(`file/${f.id}`)}><span className="dot"><Icon name="file" size={16} /></span><span className="topic-name">{t.deckSummary}</span><Icon name="chevron" size={18} /></button></li>
            </ul>
          )}
        </section>
      ))}
      {!wide && more}
      <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { const picked = [...(e.target.files ?? [])]; e.target.value = ''; void upload(id, picked); }} />
      </div>
      {wide && <aside className="split-side">{overview}{more}<p className="muted small">{t.orDropPage}</p></aside>}
      {editing && <EditSubject subject={subject} onClose={() => setEditing(false)} />}
      {deleting && <Confirm text={t.deleteFileQ} action={t.delete} onClose={() => setDeleting(null)} onConfirm={() => void removeFile(deleting.id).then(() => replan())} />}
    </main>
  );
}

export function FilePage({ id }: { id: string }) {
  const { t } = useT();
  const { files, subjects, generator } = useStore();
  const [slide, setSlide] = useState(0);
  const file = files.find((f) => f.id === id);
  const subject = subjects.find((s) => s.id === file?.subjectId);
  if (!file || !subject) return <main><Header title={t.deckSummary} onBack={() => goBack('subjects')} /></main>;
  const older = file.summaries[subject.mode] ?? file.summaries.mixed ?? file.summaries.ar ?? file.summaries.en;
  const blocks = file.summaryBlocks ?? (older ? [{ en: older, ar: '' }] : null);
  return (
    <main>
      <Header title={file.name} onBack={() => goBack(`subject/${subject.id}`)} />
      <h2 className="page-sub">{t.deckSummary}</h2>
      {blocks ? <><LanguageChoice label={t.explainLang} value={subject.mode} onChange={(mode) => void save('subjects', { ...subject, mode })} /><DualBlocks blocks={blocks} view={subject.mode} onSlide={setSlide} /><p className="muted small note">{t.aiNote}</p></>
        : file.summaryError ? <Empty title={t.errors[file.summaryError]} text=""><button className="btn" onClick={() => void request('summary', file.id)}>{t.retry}</button></Empty>
        : HOSTED ? <><GeneratorBar />{!(generator.running && generator.kind === 'summary') && <Empty title={t.summaryNone} text={t.usesClaude}><button className="btn" onClick={() => void request('summary', file.id)}>{t.writeSummary}</button></Empty>}</>
        : <><GeneratorBar /><p className="muted">{t.summaryWaiting}</p></>}
      {slide > 0 && <SlideViewer file={file} start={slide} onClose={() => setSlide(0)} />}
    </main>
  );
}
