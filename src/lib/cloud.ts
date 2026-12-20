/**
 * Storage for the hosted version. Offers the few IndexedDB operations the app
 * uses, keeps them in memory, and saves to the artifact's database.
 *
 * Rows are grouped in "buckets" (for example all topics of one file) so a
 * rebuild of the plan is a handful of writes, not hundreds. A large bucket is
 * split into parts; its head is written last, so a half-finished save is never read.
 */
import type { StoreName } from './db';
import { openPdf, renderPdfPage } from './extract';
import { useHost, type HostDb } from './platform';

type Row = Record<string, any> & { id: string };
type AnyStore = StoreName | 'settings';

/** Documents are limited to 256 KiB; this many characters is safe even for Arabic with escapes. */
const PART = 55_000;

/** Small rows, loaded at start and kept in memory. */
const EAGER: Partial<Record<AnyStore, (r: Row) => string>> = {
  settings: () => 'all',
  subjects: () => 'all',
  files: (r) => r.id,
  topics: (r) => r.fileId,
  sessions: (r) => r.date,
  cards: (r) => r.topicId,
  attempts: (r) => r.date,
  stats: () => 'all',
};
/** Large rows, loaded when needed. Only their keys are known at start. */
const LAZY: Partial<Record<AnyStore, (key: string) => string>> = {
  lessons: (key) => key.split(':')[0],
  quizzes: (key) => key,
  slides: (key) => key.split(':')[0],
  originals: (key) => key,
};

const safe = (s: string) => s.replace(/:/g, '~');
const newRev = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

let host: HostDb;
const memory = new Map<AnyStore, Map<string, Row>>();
/** Lazy buckets already read. */
const loaded = new Set<string>();
/** Keys of lazy rows: `${store}/${key}`. */
let index = new Set<string>();
const images = new Map<string, Row>();
const revs = new Map<string, { rev: string; n: number }>();
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let flushing: Promise<void> = Promise.resolve();
let onProblem: (failed: boolean) => void = () => {};
let onRemote: () => void = () => {};

const rowsOf = (store: AnyStore) => {
  if (!memory.has(store)) memory.set(store, new Map());
  return memory.get(store)!;
};
const bucketOf = (store: AnyStore, key: string, row?: Row): string => {
  const eager = EAGER[store];
  if (eager) return eager(row ?? rowsOf(store).get(key) ?? ({ id: key } as Row));
  return LAZY[store]!(key);
};
const keysIn = (store: AnyStore, bucket: string) =>
  [...rowsOf(store)].filter(([key, row]) => bucketOf(store, key, row) === bucket);

const headPath = (id: string) => (id.startsWith('settings/') || EAGER[id.split('/')[0] as AnyStore] || id === 'index/all' ? `main/${safe(id.replace('/', '.'))}` : `big/${safe(id.replace('/', '.'))}`);

async function retryOnce<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) {
    if (!['unavailable', 'resource_exhausted'].includes((e as { code?: string })?.code ?? '')) throw e;
    await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
    return f();
  }
}

async function readHead(id: string, head: Record<string, any>): Promise<string> {
  revs.set(id, { rev: head.rev, n: head.n });
  if (head.n === 0) return head.json;
  const parts = await Promise.all(Array.from({ length: head.n }, (_, i) =>
    retryOnce(() => host.doc(`parts/${safe(id.replace('/', '.'))}.${head.rev}.${i}`).get())));
  if (parts.some((p) => !p.exists)) throw new Error(`missing part of ${id}`);
  return parts.map((p) => p.data()!.json).join('');
}

async function writeBucket(id: string): Promise<void> {
  const [store, ...rest] = id.split('/');
  const bucket = rest.join('/');
  const body = store === 'index' ? [...index] : keysIn(store as AnyStore, bucket).map(([key, row]) => [key, row]);
  const old = revs.get(id);
  const name = safe(id.replace('/', '.'));
  const dropOld = async () => {
    for (let i = 0; i < (old?.n ?? 0); i++) await host.doc(`parts/${name}.${old!.rev}.${i}`).delete().catch(() => {});
  };
  if (!body.length) {
    await retryOnce(() => host.doc(headPath(id)).delete());
    revs.delete(id);
    return dropOld();
  }
  const json = JSON.stringify(body);
  const rev = newRev();
  const n = json.length <= PART ? 0 : Math.ceil(json.length / PART);
  for (let i = 0; i < n; i++) {
    await retryOnce(() => host.doc(`parts/${name}.${rev}.${i}`).set({ json: json.slice(i * PART, (i + 1) * PART) }));
  }
  revs.set(id, { rev, n }); // before the write, so our own echo is recognised
  await retryOnce(() => host.doc(headPath(id)).set({ id, rev, n, ...(n ? {} : { json }) }));
  await dropOld();
}

function touch(id: string) {
  dirty.add(id);
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), 250);
}

/** Saves everything that changed. The key index goes last, so it never names a row that is not stored. */
export function flush(): Promise<void> {
  clearTimeout(timer);
  flushing = flushing.then(async () => {
    const batch = [...dirty].sort((a, b) => Number(a === 'index/all') - Number(b === 'index/all'));
    for (const id of batch) {
      dirty.delete(id);
      try { await writeBucket(id); } catch (e) {
        console.error('save failed', id, e);
        dirty.add(id);
        onProblem(true);
        timer = setTimeout(() => void flush(), 15_000);
        return;
      }
    }
    if (batch.length) onProblem(false);
  });
  return flushing;
}

async function applyHead(head: Record<string, any>): Promise<void> {
  const id = String(head.id);
  const [store, ...rest] = id.split('/');
  const body = JSON.parse(await readHead(id, head));
  if (store === 'index') { index = new Set(body); return; }
  if (!EAGER[store as AnyStore]) return;
  for (const [key] of keysIn(store as AnyStore, rest.join('/'))) rowsOf(store as AnyStore).delete(key);
  for (const [key, row] of body) rowsOf(store as AnyStore).set(key, row);
}

/**
 * Connects and loads the small rows. Rejects rather than starting empty when the
 * database cannot be confirmed, so existing data can never be overwritten.
 */
export async function connect(events: { problem: (failed: boolean) => void; remote: () => void }): Promise<void> {
  const found = await useHost('db');
  if (!found) throw new Error('no_database');
  host = found;
  onProblem = events.problem;
  onRemote = events.remote;
  await new Promise<void>((resolve, reject) => {
    let ready = false;
    let work: Promise<unknown> = Promise.resolve();
    const limit = setTimeout(() => reject(new Error('timeout')), 25_000);
    host.collection('main').onSnapshot((snap) => {
      if (snap.metadata.fromCache) return;
      work = work.then(async () => {
        let changed = false;
        const present = new Set<string>();
        for (const doc of snap.docs) {
          const head = doc.data()!;
          present.add(String(head.id));
          // Skip our own writes, and anything we are about to save over.
          if (revs.get(head.id)?.rev === head.rev || dirty.has(head.id)) continue;
          try { await applyHead(head); } catch (e) {
            if (!ready) throw e;
            continue; // another device is mid-save; its next update brings the final state
          }
          if (!EAGER[String(head.id).split('/')[0] as AnyStore]) loaded.clear();
          changed = true;
        }
        for (const id of [...revs.keys()]) {
          const store = id.split('/')[0] as AnyStore;
          if (!ready || !EAGER[store] || present.has(id) || dirty.has(id)) continue;
          for (const [key] of keysIn(store, id.slice(store.length + 1))) rowsOf(store).delete(key);
          revs.delete(id);
          changed = true;
        }
        if (!ready) { ready = true; clearTimeout(limit); resolve(); } else if (changed) onRemote();
      }).catch(reject);
    }, (e) => { clearTimeout(limit); if (ready) onProblem(true); else reject(new Error(e.code)); });
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(); });
}

/** Reads a lazy bucket once. */
async function ensure(store: AnyStore, key: string): Promise<void> {
  if (EAGER[store] || store === 'slideImages') return;
  const id = `${store}/${LAZY[store]!(key)}`;
  if (loaded.has(id) || dirty.has(id) || ![...index].some((k) => k.startsWith(`${id}`))) return;
  const snap = await retryOnce(() => host.doc(headPath(id)).get());
  if (snap.exists) {
    for (const [k, row] of JSON.parse(await readHead(id, snap.data()!))) if (!rowsOf(store).has(k)) rowsOf(store).set(k, row);
  }
  loaded.add(id);
}

const asset = async (id: string): Promise<ArrayBuffer | null> => {
  const res = await fetch(`/_blob/${id}`).catch(() => null);
  return res?.ok ? res.arrayBuffer() : null;
};

async function get(store: AnyStore, key: string): Promise<any> {
  if (store === 'slideImages') return images.get(key) ?? recoverImage(key);
  await ensure(store, key);
  const row = rowsOf(store).get(key);
  if (store !== 'originals' || !row || row.data) return row;
  const data = await asset(row.asset);
  return data ? { id: key, data } : undefined;
}

/** After a reload, a PDF page waiting for OCR is drawn again from the stored file. */
async function recoverImage(key: string): Promise<any> {
  const [fileId, n] = key.split(':');
  const original = await get('originals', fileId);
  if (!original) return undefined;
  const pdf = await openPdf(original.data);
  try {
    return { id: key, fileId, mime: 'image/jpeg', data: await (await renderPdfPage(pdf, Number(n))).arrayBuffer() };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function storeOriginal(row: Row): Promise<void> {
  const head = new TextDecoder('latin1').decode(new Uint8Array(row.data, 0, Math.min(5, row.data.byteLength)));
  rowsOf('originals').set(row.id, row); // usable right away in this visit
  if (head !== '%PDF-') return; // a PPTX is shown as text, so its file is not needed again
  const assets = await useHost('assets');
  const saved = await assets?.upload(new Blob([row.data], { type: 'application/pdf' })).catch((e) => void console.error('upload', e));
  if (!saved || !rowsOf('originals').has(row.id)) return;
  rowsOf('originals').set(row.id, { id: row.id, asset: saved.id });
  index.add(`originals/${row.id}`);
  touch(`originals/${row.id}`);
  touch('index/all');
}

async function put(store: AnyStore, row: any, explicitKey?: string): Promise<void> {
  const key = explicitKey ?? row.id;
  if (store === 'slideImages') return void images.set(key, row);
  if (store === 'originals') return void storeOriginal(row);
  await ensure(store, key);
  const before = rowsOf(store).get(key);
  if (before && bucketOf(store, key, before) !== bucketOf(store, key, row)) touch(`${store}/${bucketOf(store, key, before)}`);
  rowsOf(store).set(key, row);
  touch(`${store}/${bucketOf(store, key, row)}`);
  if (LAZY[store] && !index.has(`${store}/${key}`)) { index.add(`${store}/${key}`); touch('index/all'); }
}

async function remove(store: AnyStore, key: string): Promise<void> {
  if (store === 'slideImages') return void images.delete(key);
  await ensure(store, key);
  const row = rowsOf(store).get(key);
  if (row) {
    const id = `${store}/${bucketOf(store, key, row)}`;
    rowsOf(store).delete(key);
    if (store !== 'originals' || row.asset) touch(id);
    if (store === 'originals' && row.asset) void useHost('assets').then((a) => a?.delete(row.asset)).catch(() => {});
  }
  if (index.delete(`${store}/${key}`)) touch('index/all');
}

const lazyKeys = (store: AnyStore) => [...index].filter((k) => k.startsWith(`${store}/`)).map((k) => k.slice(store.length + 1));
const keys = (store: AnyStore): string[] => (store === 'slideImages' ? [...images.keys()] : EAGER[store] ? [...rowsOf(store).keys()] : lazyKeys(store));
const getAll = async (store: AnyStore): Promise<any[]> => (await Promise.all(keys(store).map((k) => get(store, k)))).filter(Boolean);
const byIndex = (store: AnyStore, value: string) => keys(store).filter((k) => k.startsWith(`${value}:`) || k === value);

/** Same shape as the idb database object, limited to what the app calls. */
export const cloud = {
  get, put, getAll,
  delete: remove,
  getAllKeys: async (store: AnyStore) => keys(store),
  getAllFromIndex: async (store: AnyStore, _index: string, value: string) => (await Promise.all(byIndex(store, value).map((k) => get(store, k)))).filter(Boolean),
  clear: async (store: AnyStore) => { for (const k of keys(store)) await remove(store, k); },
  transaction: (_stores: unknown, _mode: unknown) => {
    // Order matters (clear, then put), so steps run one after another.
    let chain: Promise<unknown> = Promise.resolve();
    const step = <T,>(f: () => Promise<T>) => { const p = chain.then(f); chain = p; return p; };
    return {
      objectStore: (store: AnyStore) => ({
        put: (row: any, key?: string) => step(() => put(store, row, key)),
        delete: (key: string) => step(() => remove(store, key)),
        clear: () => step(() => cloud.clear(store)),
        index: (_: string) => ({ getAllKeys: (value: string) => step(async () => byIndex(store, value)) }),
      }),
      get done() { return chain.then(() => {}); },
    };
  },
};

const tab = newRev();
/** Only one open copy of the app may ask the AI at a time, so nothing is generated twice. */
export async function holdQueue(): Promise<boolean> {
  return (await host.doc('locks/queue').acquire({ holder: tab, ttlMs: 400_000 }).catch(() => ({ acquired: true }))).acquired;
}
