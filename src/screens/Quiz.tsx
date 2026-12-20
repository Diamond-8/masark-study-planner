import { useEffect, useState } from 'react';
import { GeneratorBar } from '../components/GeneratorBar';
import { DualLine, LanguageChoice } from '../components/Dual';
import { SlideRef } from '../components/RichText';
import { SlideViewer } from '../components/SlideViewer';
import { Confirm, Empty, Header, Progress, toast } from '../components/ui';
import { generateJson } from '../lib/ai';
import { useKeys } from '../lib/desktop';
import { formatDay, today } from '../lib/dates';
import { db } from '../lib/db';
import { regenerateQuiz, request } from '../lib/generator';
import { useT } from '../lib/i18n';
import { HOSTED } from '../lib/platform';
import { attemptPoints, isWeak, masteryOf } from '../lib/progress';
import { grading, quizKey } from '../lib/prompts';
import { go, goBack, replace } from '../lib/router';
import { getState, save, saveAttempt, useStore } from '../lib/store';
import type { Attempt, ContentMode, GivenAnswer, Question, Quiz, QuizFormat, Subject } from '../lib/types';

const MOCK_LENGTH = 30;
/** Written answers take far longer than choices. */
const CLASSIC_MOCK_LENGTH = 10;

/** Grades any number of short answers in one request. */
const gradeAll = async (items: { q: Question; text: string }[]) =>
  grading.parse(await generateJson(getState().settings.accessCode, grading.system,
    [{ text: items.map(({ q, text }, i) => `### Answer ${i + 1}\nQuestion: ${q.question}\nModel answer: ${q.model}\nStudent's answer: """${text.slice(0, 4000)}"""`).join('\n\n') }], grading.schema), items.length);

const TRUE_FALSE = [{ en: 'True', ar: 'صحيح' }, { en: 'False', ar: 'خطأ' }];
const choicesOf = (q: Question): { en: string; ar?: string }[] => (q.type === 'tf' ? TRUE_FALSE : q.options.map((en, i) => ({ en, ar: q.ar?.options[i] })));

/** The language of the questions can be changed at any moment, also in the middle of a quiz. */
function QuizLanguage({ subjectId }: { subjectId: string }) {
  const { t } = useT();
  const subject = useStore().subjects.find((s) => s.id === subjectId);
  return subject ? <LanguageChoice label={t.quizLang} value={subject.quizMode} onChange={(quizMode) => void save('subjects', { ...subject, quizMode })} /> : null;
}

/** Verdict, right answer and explanation for one answered question. */
function Feedback({ a, view, onSlide }: { a: GivenAnswer; view: ContentMode; onSlide: (q: Question, n: number) => void }) {
  const { t } = useT();
  const q = a.question;
  const [label, tone] = a.score === 1 ? [t.right, 'good'] : a.score > 0 ? [t.partly, 'half'] : [t.wrong, 'bad'];
  return (
    <div className="feedback" role="status">
      <strong className={tone}>{label}</strong>
      <div className="prose">
        {a.feedback && <DualLine en={a.feedback} ar={a.feedbackAr} view={view} />}
        {q.type === 'short' && <><strong>{t.modelAnswer}</strong><DualLine en={q.model} ar={q.ar?.model} view={view} /></>}
        <DualLine en={q.explanation} ar={q.ar?.explanation} view={view} />
        {q.slides.length > 0 && <span className="refs">{q.slides.map((n) => <SlideRef key={n} n={n} onOpen={(x) => onSlide(q, x)} />)}</span>}
      </div>
    </div>
  );
}

/** Opens the slide behind a question, whichever file it comes from. */
function useSlides() {
  const { topics, files } = useStore();
  const [open, setOpen] = useState<{ q: Question; n: number } | null>(null);
  const file = open && files.find((f) => f.id === topics.find((x) => x.id === open.q.topicId)?.fileId);
  return { show: (q: Question, n: number) => setOpen({ q, n }), viewer: open && file ? <SlideViewer file={file} start={open.n} onClose={() => setOpen(null)} /> : null };
}

interface RunnerProps {
  title: string; questions: Question[]; mode: ContentMode; subjectId: string; topicId: string; kind: Attempt['kind']; onLeave: () => void;
}

/** Asks the questions. Topic quizzes explain after every answer; a mock exam explains at the end. */
function Runner({ title, questions, mode, subjectId, topicId, kind, onLeave }: RunnerProps) {
  const { t } = useT();
  const exam = kind === 'mock';
  const view = useStore().subjects.find((s) => s.id === subjectId)?.quizMode ?? mode;
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Record<string, GivenAnswer>>({});
  const [drafts, setDrafts] = useState<Record<string, number | string>>({});
  const [busy, setBusy] = useState(false);
  const [selfGrade, setSelfGrade] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { show, viewer } = useSlides();
  const q = questions[i];
  const answer = answers[q.id];
  const draft = drafts[q.id];
  const last = i === questions.length - 1;
  const set = (a: GivenAnswer) => setAnswers((old) => ({ ...old, [a.question.id]: a }));

  const finish = async (list: GivenAnswer[]) => {
    const attempt: Attempt = { id: crypto.randomUUID(), subjectId, topicId, kind, mode, date: today(), at: Date.now(), answers: list };
    await saveAttempt(attempt);
    replace(`attempt/${attempt.id}`);
  };

  const submitExam = async () => {
    setBusy(true);
    const given = (x: Question) => drafts[x.id] ?? '';
    const written = questions.filter((x) => x.type === 'short' && String(given(x)).trim());
    const grades = written.length ? await gradeAll(written.map((x) => ({ q: x, text: String(given(x)) }))).catch(() => null) : [];
    if (!grades) toast(t.ungraded);
    await finish(questions
      // Written answers that could not be graded are left out, not counted as wrong.
      .filter((x) => grades || !written.includes(x))
      .map((x): GivenAnswer => ({
        question: x, given: given(x),
        ...(written.includes(x) ? grades![written.indexOf(x)] : { score: x.type !== 'short' && given(x) === x.answer ? 1 : 0 }),
      })));
  };

  const checkShort = async () => {
    setBusy(true);
    try { set({ question: q, given: String(draft), ...(await gradeAll([{ q, text: String(draft) }]))[0] }); } catch { setSelfGrade(true); }
    setBusy(false);
  };
  const next = () => { setSelfGrade(false); if (last) void finish(questions.map((x) => answers[x.id] ?? { question: x, given: '', score: 0 })); else { setI(i + 1); window.scrollTo(0, 0); } };

  const choose = (n: number) => { setDrafts({ ...drafts, [q.id]: n }); if (!exam) set({ question: q, given: n, score: n === q.answer ? 1 : 0 }); };
  useKeys((key) => {
    if (busy) return false;
    if (key === 'Enter') {
      // Handing in a mock exam stays a deliberate click.
      if (exam ? last : !answer) return false;
      if (exam) { setI(i + 1); window.scrollTo(0, 0); } else next();
      return true;
    }
    const n = Number(key) - 1;
    if (q.type === 'short' || (!exam && answer) || !(n >= 0 && n < choicesOf(q).length)) return false;
    choose(n);
    return true;
  });

  return (
    <main>
      <Header title={title} onBack={() => (Object.keys(answers).length || Object.keys(drafts).length ? setLeaving(true) : onLeave())} />
      <Progress value={(i + (answer ? 1 : 0)) / questions.length} label={title} />
      <p className="muted small">{t.questionOf(i + 1, questions.length)}</p>
      <QuizLanguage subjectId={subjectId} />
      <h2 className="question"><DualLine en={q.question} ar={q.ar?.question} view={view} /></h2>

      {q.type !== 'short' ? (
        <div className="options">
          {choicesOf(q).map((o, n) => (
            <button key={n} disabled={!exam && !!answer} aria-pressed={exam ? draft === n : answer?.given === n}
              className={answer ? (n === q.answer ? 'is-right' : n === answer.given ? 'is-wrong' : '') : draft === n ? 'picked' : ''}
              onClick={(e) => { e.currentTarget.blur(); choose(n); }}><DualLine {...o} view={view} /><kbd>{n + 1}</kbd></button>
          ))}
        </div>
      ) : (
        <label className="field"><span className="label">{t.yourAnswer}</span>
          <textarea value={String(draft ?? '')} placeholder={t.writeAnswer} dir="auto" disabled={!exam && (!!answer || busy || selfGrade)} onChange={(e) => setDrafts({ ...drafts, [q.id]: e.target.value })} /></label>
      )}

      {!exam && q.type === 'short' && !answer && !selfGrade && (
        <div className="quiz-nav">
          <button className="btn" disabled={busy || !String(draft ?? '').trim()} onClick={() => void checkShort()}>{busy ? t.checking : t.checkAnswer}</button>
          <button className="btn quiet" disabled={busy} onClick={() => set({ question: q, given: '', score: 0 })}>{t.dontKnow}</button>
        </div>
      )}
      {selfGrade && !answer && (
        <div className="feedback"><p>{t.selfGrade}</p><div className="prose"><DualLine en={q.model} ar={q.ar?.model} view={view} /></div>
          <div className="quiz-nav">{([[1, t.right], [0.5, t.partly], [0, t.wrong]] as const).map(([score, label]) => <button key={score} className="btn quiet" onClick={() => set({ question: q, given: String(draft), score })}>{label}</button>)}</div></div>
      )}
      {!exam && answer && <><Feedback a={answer} view={view} onSlide={show} /><button className="btn wide" onClick={next}>{last ? t.seeResult : t.nextQuestion}</button></>}
      {exam && (
        <div className="quiz-nav">
          <button className="btn quiet" disabled={i === 0 || busy} onClick={() => setI(i - 1)}>{t.previous}</button>
          {last ? <button className="btn" disabled={busy} onClick={() => void submitExam()}>{busy ? t.checking : t.finishExam}</button> : <button className="btn" onClick={() => { setI(i + 1); window.scrollTo(0, 0); }}>{t.nextQuestion}</button>}
        </div>
      )}
      {q.type !== 'short' && <p className="keys muted small">{answer || (exam && draft !== undefined && !last) ? t.keysNext : t.keysChoose(choicesOf(q).length)}</p>}
      {viewer}
      {leaving && <Confirm text={t.leaveQuizQ} action={t.leave} onClose={() => setLeaving(false)} onConfirm={onLeave} />}
    </main>
  );
}

/** Asks what the exam will look like. The answer is remembered per subject and can be changed every time. */
function FormatPicker({ subject }: { subject: Subject }) {
  const { t } = useT();
  const options: [QuizFormat, string, string][] = [
    ['mcq', t.formatMcq, t.formatMcqHint], ['classic', t.formatClassic, t.formatClassicHint], ['mixed', t.formatMixed, t.formatMixedHint], ['auto', t.formatUnknown, t.formatUnknownHint],
  ];
  return (
    <fieldset className="choices format"><legend>{t.formatQuestion}</legend>
      {options.map(([id, label, hint]) => (
        <label key={id}><input type="radio" name="format" checked={subject.quizFormat === id} onChange={() => void save('subjects', { ...subject, quizFormat: id })} /><span><strong>{label}</strong><small>{hint}</small></span></label>
      ))}
    </fieldset>
  );
}

/** Loads one stored quiz and follows it when it is written again. */
function useQuiz(id: string): Quiz | null {
  const { quizIds } = useStore();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const stored = quizIds.has(id);
  useEffect(() => {
    let live = true;
    setQuiz(null);
    if (stored) void db().then((d) => d.get('quizzes', id)).then((q) => live && setQuiz(q ?? null));
    return () => { live = false; };
  }, [id, stored]);
  // After a change of format the old quiz is still in state for one render.
  return quiz?.id === id ? quiz : null;
}

const scoreText = (a: Attempt) => {
  const n = a.answers.reduce((s, x) => s + x.score, 0);
  return String(Number.isInteger(n) ? n : n.toFixed(1));
};
const share = (a: Attempt) => a.answers.reduce((s, x) => s + x.score, 0) / Math.max(1, a.answers.length);

function History({ list }: { list: Attempt[] }) {
  const { t, lang } = useT();
  if (!list.length) return null;
  return (
    <section><h2 className="deck-topic">{t.history}</h2>
      <ul className="history">{[...list].sort((a, b) => b.at - a.at).slice(0, 10).map((a) => <li key={a.id}><button onClick={() => go(`attempt/${a.id}`)}><span>{formatDay(a.date, lang, { day: 'numeric', month: 'long' })}</span><strong>{t.scoreOf(scoreText(a), a.answers.length)}</strong></button></li>)}</ul>
    </section>
  );
}

export function QuizPage({ id }: { id: string }) {
  const { t } = useT();
  const { topics, subjects, attempts, quizIds, generator } = useStore();
  const [started, setStarted] = useState(false);
  const topic = topics.find((x) => x.id === id);
  const subject = subjects.find((s) => s.id === topic?.subjectId);
  const quizId = subject ? quizKey(subject, id, 'topic') : '';
  const quiz = useQuiz(quizId);
  if (!topic || !subject) return <main><Header title={t.quiz} onBack={() => goBack('subjects')} /></main>;
  // "Start" may have to wait for the questions; the quiz then opens by itself.
  if (started && quiz) return <Runner key={quiz.id} title={topic.title} questions={quiz.questions} mode={quiz.mode} subjectId={subject.id} topicId={id} kind="topic" onLeave={() => setStarted(false)} />;
  const ready = quizIds.has(quizId);
  const writing = generator.running && generator.kind === 'quiz' && generator.label === topic.title;
  const past = attempts.filter((a) => a.topicId === id);
  const begin = () => { setStarted(true); if (!ready) void request('quiz', id); };
  const waiting = started && !ready && !topic.quizError;
  return (
    <main>
      <Header title={topic.title} onBack={() => goBack(`topic/${id}`)} />
      {waiting ? <><Empty title={writing ? t.quizWriting : t.quizWaiting} text={t.quizOpens} /><GeneratorBar /></> : (
        <>
          <FormatPicker subject={subject} />
          <p className="label">{t.quizLang}</p><QuizLanguage subjectId={subject.id} />
          {topic.quizError && !ready && started && <p className="error" role="alert">{t.quizFailed}: {t.errors[topic.quizError] ?? ''}</p>}
          <button className="btn wide" disabled={!subject.quizFormat} onClick={begin}>{ready ? t.startQuiz : t.writeAndStart}</button>
          {!ready && subject.quizFormat && HOSTED && <p className="muted small">{t.usesClaude}</p>}
          {ready && past.length > 0 && <button className="text-btn center" onClick={() => { setStarted(true); void regenerateQuiz(topic, quizId); }}>{t.newQuestions}</button>}
        </>
      )}
      <History list={past} />
    </main>
  );
}

export function MockPage({ id }: { id: string }) {
  const { t } = useT();
  const { subjects, files, topics, attempts, quizIds } = useStore();
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const subject = subjects.find((s) => s.id === id);
  if (!subject) return <main><Header title={t.mockExam} onBack={() => goBack('subjects')} /></main>;
  const mine = files.filter((f) => f.subjectId === id && f.status === 'ready');
  const key = (fileId: string) => quizKey(subject, fileId, 'mock');
  const length = subject.quizFormat === 'classic' ? CLASSIC_MOCK_LENGTH : MOCK_LENGTH;
  const ready = mine.filter((f) => quizIds.has(key(f.id)));
  const failed = mine.filter((f) => f.mockError && !quizIds.has(key(f.id)));

  // Takes the same share of every file, core topics first, then mixes the order.
  const begin = async () => {
    const d = await db();
    const sets = (await Promise.all(ready.map((f) => d.get('quizzes', key(f.id))))).filter((x) => !!x);
    const weight = (q: Question) => (topics.find((x) => x.id === q.topicId)?.importance ?? 2) + Math.random() * 2;
    const each = Math.ceil(length / Math.max(1, sets.length));
    const picked = sets.flatMap((s) => [...s.questions].sort((a, b) => weight(b) - weight(a)).slice(0, each));
    const order = { tf: 0, mcq: 1, short: 2 };
    setQuestions(picked.map((q) => ({ q, r: Math.random() })).sort((a, b) => order[a.q.type] - order[b.q.type] || a.r - b.r).map((x) => x.q).slice(0, Math.max(length, sets.length)));
  };
  if (questions?.length) return <Runner title={`${t.mockExam}: ${subject.name}`} questions={questions} mode={subject.quizMode} subjectId={id} topicId="" kind="mock" onLeave={() => setQuestions(null)} />;

  return (
    <main>
      <Header title={`${t.mockExam}: ${subject.name}`} onBack={() => goBack(`subject/${id}`)} />
      <p>{t.mockIntro}</p>
      <br />
      <FormatPicker subject={subject} />
      <p className="label">{t.quizLang}</p><QuizLanguage subjectId={id} />
      <br />
      {subject.quizFormat && mine.length > 0 && <><Progress value={ready.length / mine.length} label={t.mockExam} /><p className="muted small">{t.mockReady(ready.length, mine.length)}</p></>}
      {failed.map((f) => <p className="error" key={f.id}><bdi>{f.name}</bdi>: {t.errors[f.mockError!]}</p>)}
      <GeneratorBar />
      {subject.quizFormat && ready.length < mine.length && <><button className="btn wide" onClick={() => void request('mock', ...mine.filter((f) => !ready.includes(f)).map((f) => f.id))}>{t.mockPrepare}</button>{HOSTED && <p className="muted small">{t.usesClaude}</p>}</>}
      {subject.quizFormat && ready.length > 0 && <button className={ready.length < mine.length ? 'btn quiet wide' : 'btn wide'} onClick={() => void begin()}>{t.mockStart}</button>}
      <History list={attempts.filter((a) => a.subjectId === id && a.kind === 'mock')} />
    </main>
  );
}

export function AttemptPage({ id }: { id: string }) {
  const { t } = useT();
  const { attempts, topics, subjects } = useStore();
  const [retrying, setRetrying] = useState(false);
  const { show, viewer } = useSlides();
  const a = attempts.find((x) => x.id === id);
  if (!a) return <main><Header title={t.result} onBack={() => goBack('subjects')} /></main>;
  const view = subjects.find((s) => s.id === a.subjectId)?.quizMode ?? a.mode;
  const back = () => goBack(a.topicId ? `topic/${a.topicId}` : `mock/${a.subjectId}`);
  const wrong = a.answers.filter((x) => x.score < 1).map((x) => x.question);
  const title = topics.find((x) => x.id === a.topicId)?.title ?? `${t.mockExam}: ${subjects.find((s) => s.id === a.subjectId)?.name ?? ''}`;
  if (retrying) return <Runner title={title} questions={wrong} mode={a.mode} subjectId={a.subjectId} topicId={a.topicId} kind="retry" onLeave={() => setRetrying(false)} />;
  const mastery = masteryOf(attempts);
  const weak = [...new Set(a.answers.map((x) => x.question.topicId))].filter((x) => isWeak(mastery.get(x))).map((x) => topics.find((k) => k.id === x)).filter((x) => !!x?.doneOn);
  return (
    <main>
      <Header title={title} onBack={back} />
      <section className="score"><p>{t.result}</p><strong>{t.scoreOf(scoreText(a), a.answers.length)}</strong><Progress value={share(a)} label={t.result} /><p>{t.earnedPoints(t.points(attemptPoints(a)))}</p></section>
      {weak.length ? <section className="notice"><p>{t.weakNow}</p><ul className="weak-list">{weak.map((x) => <li key={x!.id}><bdi>{x!.title}</bdi></li>)}</ul></section> : <p>{wrong.length ? t.keepGoing : t.allGood}</p>}
      {wrong.length > 0 && <button className="btn wide" onClick={() => setRetrying(true)}>{t.retryWrong} ({wrong.length})</button>}
      <h2 className="deck-topic">{t.answersReview}</h2>
      <QuizLanguage subjectId={a.subjectId} />
      <ol className="answers">{a.answers.map((x) => (
        <li key={x.question.id}>
          <p className="question"><DualLine en={x.question.question} ar={x.question.ar?.question} view={view} /></p>
          <div className="given"><span className="muted">{t.yourAnswer}</span>{x.given === '' ? <span>{t.noAnswer}</span> : typeof x.given === 'number' ? <DualLine {...choicesOf(x.question)[x.given]} view={view} /> : <span dir="auto">{x.given}</span>}</div>
          {x.question.type !== 'short' && x.score < 1 && <div className="given"><span className="muted">{t.correctIs}</span><DualLine {...choicesOf(x.question)[x.question.answer]} view={view} /></div>}
          <Feedback a={x} view={view} onSlide={show} />
        </li>
      ))}</ol>
      {viewer}
    </main>
  );
}
