import { useMemo, useState, type FormEvent } from 'react';
import { DualLine } from '../components/Dual';
import { SlideRef } from '../components/RichText';
import { SlideViewer } from '../components/SlideViewer';
import { Confirm, Empty, Header, Icon, Progress, Sheet } from '../components/ui';
import { dueCards, isShown, newCard, rate, visible } from '../lib/cards';
import { useKeys } from '../lib/desktop';
import { daysBetween, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { examOf } from '../lib/planner';
import { go, goBack } from '../lib/router';
import { modes, rateCard, removeCard, save, useStore } from '../lib/store';
import type { Card, Rating, Subject } from '../lib/types';

const RATINGS: Rating[] = ['again', 'hard', 'good', 'easy'];

/** Reviews the cards due today, or every card of one topic. */
export function CardsPage({ topicId }: { topicId: string }) {
  const { t } = useT();
  const { cards, subjects, topics, files, settings } = useStore();
  // The pile is fixed when the screen opens; only "again" puts a card back.
  const initial = useMemo(() => {
    const all = visible(cards, modes());
    return (topicId ? all.filter((c) => c.topicId === topicId) : dueCards(all, today())).map((c) => c.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [pile, setPile] = useState(initial);
  const [turned, setTurned] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [slide, setSlide] = useState(0);

  const card = cards.find((c) => c.id === pile[0]);
  const topic = topics.find((x) => x.id === card?.topicId);
  const subject = subjects.find((s) => s.id === card?.subjectId);
  const file = files.find((f) => f.id === topic?.fileId);
  const back = () => goBack(topicId ? `topic/${topicId}` : 'today');
  const title = topicId ? topics.find((x) => x.id === topicId)?.title ?? t.cards : t.cards;

  const answer = (rating: Rating) => {
    if (!card) return;
    void rateCard(card, rating);
    setTurned(false);
    setReviewed(reviewed + 1);
    // Let the card turn back before the next one appears, so its answer is never shown early.
    setTimeout(() => setPile((p) => (rating === 'again' ? [...p.slice(1), p[0]] : p.slice(1))), 180);
  };
  useKeys((key) => {
    if (!card) return false;
    if (key === ' ' || key === 'Enter') { setTurned(!turned); return true; }
    const rating = RATINGS[Number(key) - 1];
    if (!turned || !rating) return false;
    answer(rating);
    return true;
  });

  if (!card || !subject) {
    return (
      <main><Header title={title} onBack={back} />
        {reviewed ? <Empty title={t.pileDone} text={t.pileDoneText(t.cardsCount(reviewed))}><button className="btn" onClick={back}>{t.back}</button></Empty>
          : <Empty title={topicId ? t.noCards : t.noneDue} text={topicId ? t.noCardsText : t.noneDueText} />}
      </main>
    );
  }

  const exam = examOf(subject, settings.examStart);
  const when = (r: Rating) => {
    const days = daysBetween(today(), rate(card, r, today(), exam).due || today());
    return days < 1 ? t.later_ : t.inDays(days);
  };

  return (
    <main>
      <Header title={title} onBack={back} />
      <div className="pile-count muted small"><bdi>{topic?.title}</bdi><span>{t.cardsCount(pile.length)}</span></div>
      <Progress value={(initial.length - pile.length) / initial.length} label={t.cards} />
      <br />
      <button className={turned ? 'flip turned' : 'flip'} onClick={(e) => { e.currentTarget.blur(); setTurned(!turned); }} aria-label={t.flip}>
        <span className="flip-inner">
          <span className="face front" aria-hidden={turned}><DualLine en={card.front} ar={card.ar?.front} view={subject.mode} /><span className="face-hint">{t.flip}</span></span>
          <span className="face back" aria-hidden={!turned}><DualLine en={card.back} ar={card.ar?.back} view={subject.mode} /></span>
        </span>
      </button>
      <div className="rating-area">
        {turned && <>
          <p className="muted small">{t.howWell} {card.slides.map((n) => <SlideRef key={n} n={n} onOpen={setSlide} />)}</p>
          <div className="ratings">{RATINGS.map((r, i) => <button key={r} className={r} onClick={(e) => { e.currentTarget.blur(); answer(r); }}>{t[r]}<kbd>{i + 1}</kbd><small>{when(r)}</small></button>)}</div>
        </>}
        <p className="keys muted small">{turned ? t.keysRate : t.keysFlip}</p>
      </div>
      {slide > 0 && file && <SlideViewer file={file} start={slide} onClose={() => setSlide(0)} />}
    </main>
  );
}

function CardForm({ subject, card, onClose }: { subject: Subject; card: Card | null; onClose: () => void }) {
  const { t } = useT();
  const { topics } = useStore();
  const mine = topics.filter((x) => x.subjectId === subject.id).sort((a, b) => a.order - b.order);
  const [topicId, setTopicId] = useState(card?.topicId ?? mine[0]?.id ?? '');
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [ar, setAr] = useState(card?.ar);
  const [deleting, setDeleting] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const topic = mine.find((x) => x.id === topicId);
    if (!topic) return;
    if (card) await save('cards', { ...card, front: front.trim(), back: back.trim(), ...(ar && { ar: { front: ar.front.trim(), back: ar.back.trim() } }), topicId, own: true });
    else await save('cards', { ...newCard(topic, subject.mode, front.trim(), back.trim()), due: topic.doneOn ? today() : '' });
    onClose();
  };
  if (deleting && card) return <Confirm text={card.front} action={t.deleteCard} onClose={() => setDeleting(false)} onConfirm={() => { void removeCard(card.id); onClose(); }} />;
  return (
    <Sheet title={card ? t.editCard : t.addCard} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field"><span className="label">{t.front}</span><textarea value={front} onChange={(e) => setFront(e.target.value)} required dir="auto" /></label>
        {ar && <label className="field"><span className="label">{t.front} ({t.arabic})</span><textarea value={ar.front} onChange={(e) => setAr({ ...ar, front: e.target.value })} dir="rtl" /></label>}
        <label className="field"><span className="label">{t.backSide}</span><textarea value={back} onChange={(e) => setBack(e.target.value)} required dir="auto" /></label>
        {ar && <label className="field"><span className="label">{t.backSide} ({t.arabic})</span><textarea value={ar.back} onChange={(e) => setAr({ ...ar, back: e.target.value })} dir="rtl" /></label>}
        <label className="field"><span className="label">{t.topic}</span><select value={topicId} onChange={(e) => setTopicId(e.target.value)}>{mine.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
        <button className="btn wide" disabled={!front.trim() || !back.trim()}>{t.save}</button>
        {card && <button type="button" className="text-btn danger-text" onClick={() => setDeleting(true)}>{t.deleteCard}</button>}
      </form>
    </Sheet>
  );
}

export function DeckPage({ id }: { id: string }) {
  const { t } = useT();
  const { subjects, topics, cards } = useStore();
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  const subject = subjects.find((s) => s.id === id);
  if (!subject) return <main><Header title={t.cards} onBack={() => goBack('subjects')} /></main>;
  const mine = cards.filter((c) => c.subjectId === id && isShown(c, subject.mode));
  return (
    <main className="wide">
      <Header title={`${t.cards}: ${subject.name}`} onBack={() => goBack(`subject/${id}`)} action={<button className="icon-btn" aria-label={t.addCard} onClick={() => setEditing('new')}><Icon name="plus" /></button>} />
      {!mine.length && <Empty title={t.noCards} text={t.noCardsText}><button className="btn" onClick={() => setEditing('new')}>{t.addCard}</button></Empty>}
      {topics.filter((x) => mine.some((c) => c.topicId === x.id)).sort((a, b) => a.order - b.order).map((x) => (
        <section key={x.id}>
          <h2 className="deck-topic" dir="auto">{x.title}</h2>
          <button className="text-btn" onClick={() => go(`cards/${x.id}`)}>{t.practice}</button>
          <ul className="card-list">{mine.filter((c) => c.topicId === x.id).map((c) => (
            <li key={c.id}><button onClick={() => setEditing(c)} aria-label={`${t.editCard}: ${c.front}`}><strong><DualLine en={c.front} ar={c.ar?.front} view={subject.mode} /></strong><span className="muted"><DualLine en={c.back} ar={c.ar?.back} view={subject.mode} /></span></button></li>
          ))}</ul>
        </section>
      ))}
      {editing && <CardForm subject={subject} card={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </main>
  );
}
