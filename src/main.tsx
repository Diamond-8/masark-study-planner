import '@fontsource-variable/readex-pro/wght.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './styles.css';
import { Component, StrictMode, useEffect, useLayoutEffect, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon, Toaster, toast, type IconName } from './components/ui';
import { today } from './lib/dates';
import { startGenerator } from './lib/generator';
import { useT } from './lib/i18n';
import { HOSTED } from './lib/platform';
import { useWide } from './lib/desktop';
import { progressOf } from './lib/progress';
import { go, useRoute } from './lib/router';
import { ensurePlan, getState, start, useStore } from './lib/store';
import { startSync, syncNow } from './lib/sync';
import { CardsPage, DeckPage } from './screens/Cards';
import { LessonPage } from './screens/LessonPage';
import { Onboarding } from './screens/Onboarding';
import { Plan } from './screens/Plan';
import { AttemptPage, MockPage, QuizPage } from './screens/Quiz';
import { SettingsPage } from './screens/Settings';
import { AddSubject, FilePage, SubjectPage, Subjects } from './screens/Subjects';
import { Today } from './screens/Today';

const TABS = ['today', 'plan', 'subjects', 'settings'] as const satisfies readonly IconName[];
type Tab = (typeof TABS)[number];

/** On a computer the side menu also lists the subjects, one click away. */
function SubjectLinks({ current }: { current: string }) {
  const { subjects, topics, sessions } = useStore();
  if (!subjects.length) return null;
  return (
    <ul className="nav-subjects">{subjects.map((s) => (
      <li key={s.id}><button aria-current={s.id === current ? 'page' : undefined} onClick={() => go(`subject/${s.id}`)}><span dir="auto">{s.name}</span><small>{Math.round(progressOf(topics.filter((x) => x.subjectId === s.id), sessions) * 100)}%</small></button></li>
    ))}</ul>
  );
}

function App() {
  const { ready, settings, storage, topics, files } = useStore();
  const wide = useWide();
  const { t } = useT();
  const route = useRoute();
  const [page = 'today', id = '', sub] = route;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dir = settings.lang === 'ar' ? 'rtl' : 'ltr';
    root.style.setProperty('--read', String(settings.textScale));
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'auto' && (HOSTED && root.dataset.theme ? root.dataset.theme === 'dark' : media.matches));
      root.dataset.mode = dark ? 'dark' : 'light';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0E1A33' : '#F5F7FB');
    };
    apply();
    media.addEventListener('change', apply);
    // Inside Claude the viewer announces its own theme on the root element.
    const host = new MutationObserver(apply);
    host.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { media.removeEventListener('change', apply); host.disconnect(); };
  }, [settings.lang, settings.theme, settings.textScale]);

  useEffect(() => { window.scrollTo(0, 0); }, [page, id]);

  // The app often stays open overnight: rebuild the plan when the day changes.
  useEffect(() => {
    const onVisible = () => {
      const planned = getState().settings.plannedOn;
      if (document.visibilityState !== 'visible' || !planned || planned === today()) return;
      const missed = getState().sessions.some((s) => !s.doneAt && s.date < today());
      void ensurePlan().then(() => missed && toast(t.missed));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [t]);

  if (!ready) return <main className="empty"><p>{HOSTED ? t.loading : ''}</p></main>;
  if (storage === 'failed') return <main className="empty"><h2>{t.storageFailed}</h2><p>{t.storageFailedText}</p><button className="btn" onClick={() => location.reload()}>{t.retry}</button></main>;
  if (!settings.onboarded) return <><Onboarding /><Toaster /></>;

  const tab: Tab = TABS.includes(page as Tab) ? (page as Tab) : page === 'day' || (page === 'cards' && !id) ? 'today' : 'subjects';
  const subjectId = ['subject', 'deck', 'mock'].includes(page) ? id : ['topic', 'quiz', 'cards'].includes(page) ? topics.find((x) => x.id === id)?.subjectId : page === 'file' ? files.find((f) => f.id === id)?.subjectId : '';
  return (
    <>
      {storage === 'unsaved' && <p className="unsaved" role="status">{t.unsaved}</p>}
      {page === 'cards' ? <CardsPage key={id} topicId={id} /> : page === 'deck' ? <DeckPage id={id} /> : page === 'quiz' ? <QuizPage key={id} id={id} /> : page === 'mock' ? <MockPage key={id} id={id} /> : page === 'attempt' ? <AttemptPage key={id} id={id} />
        : page === 'plan' ? <Plan /> : page === 'subjects' ? <Subjects /> : page === 'settings' ? <SettingsPage />
        : page === 'add' ? <AddSubject /> : page === 'subject' ? <SubjectPage key={id} id={id} /> : page === 'topic' ? <LessonPage key={id} id={id} initial={sub} />
        : page === 'file' ? <FilePage key={id} id={id} /> : <Today selected={page === 'day' ? id : ''} />}
      <nav className="tabs" style={{ '--i': TABS.indexOf(tab) } as CSSProperties}>
        {!wide && <span className="glass-pill" aria-hidden="true" />}
        {wide && <p className="brand">{t.brand}</p>}
        {TABS.map((name) => (
          <a key={name} href={HOSTED ? undefined : `#/${name}`} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go(name)} onClick={(e) => { e.preventDefault(); go(name); }} aria-current={tab === name ? 'page' : undefined}><Icon name={name} size={26} /><span>{t[name]}</span></a>
        ))}
        {wide && <SubjectLinks current={subjectId ?? ''} />}
      </nav>
      <Toaster />
    </>
  );
}

/** A crash must never look like lost data. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    const ar = getState().settings.lang === 'ar';
    return (
      <main className="empty"><h2>{ar ? 'توقفت هذه الشاشة' : 'This screen stopped working'}</h2><p>{ar ? 'بياناتك محفوظة. أعد فتح التطبيق.' : 'Your data is safe. Reopen the app.'}</p>
        <button className="btn" onClick={() => location.reload()}>{ar ? 'إعادة الفتح' : 'Reopen'}</button></main>
    );
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Guard><App /></Guard></StrictMode>);
void start(async () => {
  // Take what another device did before planning a new day, but never make the student wait for the network.
  await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 5000))]);
}).then(() => {
  if (getState().storage === 'failed') return;
  startSync();
  startGenerator();
});
