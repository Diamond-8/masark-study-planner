import { describe, expect, it } from 'vitest';
import { byOrder, hash, merge, planIsStale, planRow } from '../src/lib/merge';
import type { Session, Topic } from '../src/lib/types';

const session = (id: string, x: Partial<Session> = {}): Session => ({ id, date: '2027-01-01', order: 0, kind: 'learn', subjectId: 's', topicIds: ['t'], minutes: 30, ...x });

describe('sync rules', () => {
  it('keeps a finished topic finished, whichever device finished it', () => {
    expect(merge('topics', { doneOn: '2027-01-02' }, { doneOn: '', title: 'x' })).toEqual({ doneOn: '2027-01-02', title: 'x' });
    expect(merge('topics', { doneOn: '' }, { doneOn: '2027-01-02' }).doneOn).toBe('2027-01-02');
  });
  it('keeps the card review that happened last and the edited text', () => {
    const base = { own: false, front: 'f', due: 'a', interval: 1, ease: 2, reps: 1, lastOn: '2027-01-01' };
    const r = merge('cards', { ...base, own: true, front: 'mine' }, { ...base, reps: 3, due: 'b', lastOn: '2027-01-03' });
    expect([r.front, r.reps, r.due, r.own]).toEqual(['mine', 3, 'b', true]);
  });
  it('joins summaries and prefers a file that is ready', () => {
    const r = merge('files', { status: 'ready', summaries: { ar: 'x' } }, { status: 'analyze', summaries: { en: 'y' } });
    expect(r).toEqual({ status: 'ready', summaries: { ar: 'x', en: 'y' } });
  });
  it('sends files before topics and the plan last', () => {
    expect(['plan/main', 'topics/1', 'files/1', 'settings/main'].sort(byOrder)).toEqual(['files/1', 'topics/1', 'settings/main', 'plan/main']);
  });
  it('treats the unfinished sessions as one row in a fixed order', () => {
    expect(planRow('d', [session('b'), session('a'), session('c', { doneAt: 1 })]).sessions.map((s) => s.id)).toEqual(['a', 'b']);
  });
  it('notices a planned lesson that is already finished', () => {
    const topic = { id: 't', doneOn: '2027-01-01' } as Topic;
    expect(planIsStale([session('a')], [topic])).toBe(true);
    expect(planIsStale([session('a', { kind: 'review' })], [topic])).toBe(false);
    expect(planIsStale([session('a')], [{ ...topic, doneOn: '' }])).toBe(false);
  });
  it('hashes different text differently', () => {
    expect(new Set(Array.from({ length: 5000 }, (_, i) => hash(`درس ${i}`))).size).toBe(5000);
  });
});
