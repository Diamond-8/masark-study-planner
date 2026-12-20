/**
 * Keeps the student's devices the same. IndexedDB stays the source of truth on
 * each device, so the app works offline. A sync compares every row with what the
 * server last had, sends the differences and takes what other devices changed.
 */
import { db, DATA_STORES, type StoreName, type SyncRow } from './db';
import { byOrder, hash, idOf, isKnown, merge, planIsStale, planRow, sharedSettings, storeOf, type PlanRow, type SharedSettings } from './merge';
import { isLocalWork } from './generator';
import { HOSTED } from './platform';
import { DEFAULT_SETTINGS, ensurePlan, getState, mirror, removeLeftovers, replan, setState, subscribe, type GeneratorState } from './store';
import type { Session, Settings, StudyFile } from './types';

interface Reply {
  epoch: string; reset?: boolean; accepted: Record<string, number>; tooLarge?: string[];
  rows: { k: string; rev: number; body: string | null }[]; rev: number; more: boolean;
  /** What the server is writing. */
  work?: Pick<GeneratorState, 'running' | 'kind' | 'label' | 'resumeAt'> & { blocked: GeneratorState['blocked'] };
}

const BATCH_CHARS = 800_000;
const BATCH_ROWS = 300;
const PART_BYTES = 1_500_000;
/** Large rows that change rarely. They are compared only when something about them changed. */
const HEAVY: StoreName[] = ['slides', 'lessons', 'quizzes'];
const LIGHT = DATA_STORES.filter((s) => !HEAVY.includes(s));

class SyncError extends Error { constructor(public code: 'offline' | 'bad_access_code' | 'server') { super(code); } }

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const code = getState().settings.accessCode;
  if (!navigator.onLine) throw new SyncError('offline');
  const res = await fetch(`/api/sync${path}`, { ...init, headers: { 'x-access-code': encodeURIComponent(code.trim()) }, signal: AbortSignal.timeout(60_000) })
    .catch(() => { throw new SyncError('offline'); });
  if (res.status === 401) throw new SyncError('bad_access_code');
  return res;
}
async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await call(path, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) throw new SyncError('server');
  return res.json() as Promise<T>;
}

/** Every row of this device as text, keyed "store/id". */
async function scan(heavy: boolean): Promise<Map<string, string>> {
  const d = await db();
  const rows = new Map<string, string>();
  // A file whose pictures still need reading stays here until it is done: only this device has the pictures.
  const unread = new Set((await d.getAllKeys('slideImages')).map((k) => k.split(':')[0]));
  const settings = await d.get('settings', 'main');
  for (const store of heavy ? DATA_STORES : LIGHT) {
    const all: { id: string }[] = await d.getAll(store as 'topics');
    if (store === 'sessions') {
      for (const s of all as unknown as Session[]) if (s.doneAt) rows.set(`sessions/${s.id}`, JSON.stringify(s));
      if (settings?.plannedOn) rows.set('plan/main', JSON.stringify(planRow(settings.plannedOn, all as unknown as Session[])));
      continue;
    }
    for (const r of all as { id: string; fileId?: string }[]) {
      if (store === 'files' ? unread.has(r.id) : store === 'slides' && unread.has(r.fileId!)) continue;
      rows.set(`${store}/${r.id}`, JSON.stringify(r));
    }
  }
  if (settings?.onboarded) rows.set('settings/main', JSON.stringify(sharedSettings(settings)));
  return rows;
}

/** Stores one reply. Anything the student changed in the meantime is merged, never overwritten. */
async function apply(reply: Reply, sent: Map<string, string | null>): Promise<{ changed: boolean; planConflict: boolean; newTopics: boolean }> {
  const d = await db();
  const tx = d.transaction([...DATA_STORES, 'settings', 'sync', 'originals'] as const, 'readwrite');
  const meta = tx.objectStore('sync');
  let changed = false;
  let planConflict = false;
  let newTopics = false;
  for (const [k, rev] of Object.entries(reply.accepted)) {
    const body = sent.get(k);
    if (body == null) { void meta.delete(k); void meta.delete(`file:${idOf(k)}`); } else void meta.put({ k, rev, hash: hash(body) });
  }
  // Compared as it was before this reply: a finished session that arrives below also leaves the plan.
  const before = await tx.objectStore('settings').get('main');
  const myPlan = before?.plannedOn ? JSON.stringify(planRow(before.plannedOn, await tx.objectStore('sessions').getAll())) : '';
  const otherHasTopics = reply.rows.some((r) => r.k.startsWith('topics/') && r.body) ||
    (await meta.getAllKeys(IDBKeyRange.bound('topics/', 'topics0'))).length > 0;

  for (const { k, rev, body } of reply.rows) {
    const store = storeOf(k);
    const id = idOf(k);
    const known = await meta.get(k);
    if (known && known.rev >= rev) continue;
    if (body === null) { void meta.delete(k); void meta.delete(`file:${idOf(k)}`); } else void meta.put({ k, rev, hash: hash(body) });

    if (k === 'plan/main') {
      if (!body) continue;
      const theirs = JSON.parse(body) as PlanRow;
      const settings = { ...DEFAULT_SETTINGS, ...(await tx.objectStore('settings').get('main')) } as Settings;
      const all = await tx.objectStore('sessions').getAll();
      if (myPlan === body) continue;
      if (myPlan && known?.hash !== hash(myPlan)) planConflict = true;
      const done = new Set(all.filter((s) => s.doneAt).map((s) => s.id));
      for (const s of all) if (!s.doneAt) void tx.objectStore('sessions').delete(s.id);
      for (const s of theirs.sessions) if (!done.has(s.id)) void tx.objectStore('sessions').put(s);
      void tx.objectStore('settings').put({ ...settings, plannedOn: theirs.on }, 'main');
      changed = true;
      continue;
    }
    if (k === 'settings/main') {
      if (!body) continue;
      const settings = { ...DEFAULT_SETTINGS, ...(await tx.objectStore('settings').get('main')) } as Settings;
      const mine = JSON.stringify(sharedSettings(settings));
      if (settings.onboarded && mine === body) continue;
      const edited = settings.onboarded && (known ? known.hash !== hash(mine) : !otherHasTopics);
      const theirs = JSON.parse(body) as SharedSettings;
      void tx.objectStore('settings').put({ ...settings, ...(edited ? merge('settings', sharedSettings(settings), theirs) : theirs), onboarded: true }, 'main');
      changed = true;
      continue;
    }

    if (!DATA_STORES.includes(store as StoreName)) continue; // written by a newer version of the app
    const table = tx.objectStore(store as 'topics');
    const local = await table.get(id);
    if (body === null) {
      // An unfinished session belongs to the plan row, which follows.
      if (local && !(store === 'sessions' && !(local as unknown as Session).doneAt)) { void table.delete(id); changed = true; }
      if (store === 'files') void tx.objectStore('originals').delete(id);
      continue;
    }
    const mine = local && JSON.stringify(local);
    if (mine === body) continue;
    const theirs = JSON.parse(body);
    // An unfinished session is part of the plan, so a finished one simply replaces it.
    // The server split a file of ours into topics: they need a place in the plan.
    if (store === 'files' && local && (local as unknown as StudyFile).status !== 'ready' && theirs.status === 'ready') newTopics = true;
    const edited = mine && !(store === 'sessions' && !(local as unknown as Session).doneAt) && known?.hash !== hash(mine);
    void table.put(edited ? merge(store, local, theirs) : theirs);
    changed = true;
  }
  void meta.put({ k: '_cursor', rev: reply.rev, hash: reply.epoch });
  await tx.done;
  return { changed, planConflict, newTopics };
}

/** Shows the server's progress, unless this device is reading scanned slides itself. */
function showWork(work: NonNullable<Reply['work']>): void {
  const now = getState().generator;
  if (isLocalWork() || (Object.keys(work) as (keyof typeof work)[]).every((k) => now[k] === work[k])) return;
  setState({ generator: { ...now, ...work } });
}

let heavySeen: unknown[] = [];
const heavyNow = () => { const s = getState(); return [s.lessonIds, s.quizIds, s.files]; };
const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Rows the server refused because of their size. They stay on this device. */
const refused = new Set<string>();

/** One full exchange: take everything new, then send until nothing is left. */
async function exchange(onlyIfChanged: boolean): Promise<void> {
  const d = await db();
  let changed = false;
  let planConflict = false;
  let pulled = false;
  for (let round = 0; round < 200; round++) {
    const meta = new Map((await d.getAll('sync')).map((m) => [m.k, m]));
    const cursor: SyncRow | undefined = meta.get('_cursor');
    const sent = new Map<string, string | null>();
    let left = 0;
    // A device that joins listens first, so it never sends over something it has not seen.
    if (cursor && (pulled || (onlyIfChanged && round === 0))) {
      const now = heavyNow();
      const heavy = !same(now, heavySeen);
      const rows = await scan(heavy);
      const out: string[] = [];
      for (const [k, body] of rows) if (!refused.has(k) && meta.get(k)?.hash !== hash(body)) out.push(k);
      for (const k of meta.keys()) {
        if (k.startsWith('_') || !isKnown(k) || rows.has(k) || k === 'plan/main' || k === 'settings/main') continue;
        if (heavy || !HEAVY.includes(storeOf(k) as StoreName)) out.push(k);
      }
      out.sort(byOrder);
      let size = 0;
      for (const k of out) {
        if (sent.size && (size > BATCH_CHARS || sent.size >= BATCH_ROWS)) { left++; continue; }
        const body = rows.get(k) ?? null;
        sent.set(k, body);
        size += body?.length ?? 0;
      }
      if (!left && heavy && !sent.size) heavySeen = now;
      if (!sent.size && (onlyIfChanged || pulled)) break;
    }
    const reply = await post<Reply>('', {
      epoch: cursor?.hash ?? '', since: cursor?.rev ?? 0,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      changes: [...sent].map(([k, body]) => ({ k, base: meta.get(k)?.rev ?? 0, body })),
    });
    if (reply.reset) { await d.clear('sync'); pulled = false; onlyIfChanged = false; heavySeen = []; continue; }
    reply.tooLarge?.forEach((k) => refused.add(k));
    const result = await apply(reply, sent);
    changed ||= result.changed;
    planConflict ||= result.planConflict || result.newTopics;
    if (reply.work) showWork(reply.work);
    pulled = !reply.more;
  }
  if (changed) await mirror();
  // Only after everything has arrived: before that, a missing topic proves nothing.
  const cleaned = pulled && (await removeLeftovers());
  if (!changed && !cleaned) return;
  channel?.postMessage('changed');
  const { sessions, topics, settings } = getState();
  if (settings.onboarded && topics.length && (cleaned || planConflict || planIsStale(sessions, topics))) await replan();
  await ensurePlan();
}

/** Sends original PDFs, so slides can be opened on every device. Small parts survive a weak connection. */
async function sendOriginals(): Promise<void> {
  const d = await db();
  const have = new Set(await d.getAllKeys('originals'));
  for (const f of getState().files) {
    if (f.kind !== 'pdf' || !have.has(f.id) || !(await d.get('sync', `files/${f.id}`)) || (await d.get('sync', `file:${f.id}`))) continue;
    const data = (await d.get('originals', f.id))?.data;
    if (!data) continue;
    const n = Math.ceil(data.byteLength / PART_BYTES);
    // The first part goes last: without it the file does not exist for other devices.
    for (let i = n - 1; i >= 0; i--) {
      const res = await call(`/file?id=${f.id}&i=${i}&n=${n}`, { method: 'PUT', body: data.slice(i * PART_BYTES, (i + 1) * PART_BYTES) });
      if (!res.ok) throw new SyncError('server');
    }
    await d.put('sync', { k: `file:${f.id}`, rev: n, hash: '' });
  }
}

/** Gets an original file that was uploaded on another device, and keeps it here. */
export async function fetchOriginal(id: string): Promise<{ id: string; data: ArrayBuffer } | undefined> {
  if (HOSTED || !getState().settings.accessCode) return undefined;
  const parts: ArrayBuffer[] = [];
  for (let i = 0, n = 1; i < n; i++) {
    const res = await call(`/file?id=${id}&i=${i}`);
    if (!res.ok) return undefined;
    n = Number(res.headers.get('x-parts')) || 1;
    parts.push(await res.arrayBuffer());
  }
  const row = { id, data: await new Blob(parts).arrayBuffer() };
  const d = await db();
  await d.put('sync', { k: `file:${id}`, rev: parts.length, hash: '' });
  await d.put('originals', row);
  return row;
}

// ---------- When to sync ----------

const channel = HOSTED || typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('masar-sync');
let queue: Promise<unknown> = Promise.resolve();

/** Resolves to false when it did not work; the reason is in the state. Runs one at a time, also across tabs. */
export function syncNow(onlyIfChanged = false): Promise<boolean> {
  if (HOSTED || !getState().settings.accessCode) return Promise.resolve(false);
  const run = async () => {
    try {
      if (!onlyIfChanged) setState({ sync: { ...getState().sync, busy: true } });
      await navigator.locks.request('masar-sync', () => exchange(onlyIfChanged));
      setState({ sync: { busy: false, error: '', at: Date.now() } });
      return true;
    } catch (e) {
      if (!(e instanceof SyncError)) console.error('sync', e);
      setState({ sync: { ...getState().sync, busy: false, error: e instanceof SyncError ? e.code : 'server' } });
      return false;
    }
  };
  const result = queue.then(run);
  queue = result;
  return result;
}

let sending = false;
async function syncAll(): Promise<void> {
  if (!(await syncNow()) || sending) return;
  sending = true;
  await sendOriginals().catch((e) => console.warn('originals', e));
  sending = false;
}

export function startSync(): void {
  if (HOSTED) return;
  channel?.addEventListener('message', () => void mirror());
  const watched = () => { const s = getState(); return [s.subjects, s.files, s.topics, s.sessions, s.cards, s.attempts, s.stats, s.settings, s.lessonIds, s.quizIds]; };
  let seen = watched();
  let timer: ReturnType<typeof setTimeout> | undefined;
  subscribe(() => {
    const now = watched();
    if (same(now, seen)) return;
    seen = now;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(true), 1500);
  });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.visibilityState === 'visible') void syncAll(); else void syncNow(true);
  });
  window.addEventListener('online', () => void syncAll());
  // Every 15 seconds, and more often while the server is writing something the student may be waiting for.
  setInterval(() => {
    const { sync, generator } = getState();
    if (document.visibilityState === 'visible' && !sync.busy && Date.now() - sync.at > (generator.running || generator.label ? 4000 : 14_000)) void syncAll();
  }, 5000);
  void syncAll();
}

// ---------- Work for the server ----------

/** Puts something at the front of the server's queue, as "kind:id". `force` ends a pause early. */
export async function askServer(want: string[], force = false): Promise<void> {
  try {
    await syncNow(true); // the server must know the newest state first
    await post('/work', { want, force });
    await syncNow();
  } catch (e) {
    if (!(e instanceof SyncError)) console.error('work', e);
  }
}
