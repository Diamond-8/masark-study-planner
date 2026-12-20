import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { cloud } from './cloud';
import { HOSTED } from './platform';
import type { Attempt, Card, DayStats, Lesson, Quiz, Session, Settings, Slide, SlideImage, StudyFile, Subject, Topic } from './types';

/** What the server last had for one row. `k` is "store/id"; keys starting with "_" hold other sync state. */
export interface SyncRow { k: string; rev: number; hash: string }

interface MasarDB extends DBSchema {
  settings: { key: string; value: Settings };
  subjects: { key: string; value: Subject };
  files: { key: string; value: StudyFile };
  topics: { key: string; value: Topic };
  sessions: { key: string; value: Session };
  lessons: { key: string; value: Lesson; indexes: { topicId: string } };
  slides: { key: string; value: Slide; indexes: { fileId: string } };
  slideImages: { key: string; value: SlideImage; indexes: { fileId: string } };
  cards: { key: string; value: Card };
  quizzes: { key: string; value: Quiz };
  attempts: { key: string; value: Attempt };
  stats: { key: string; value: DayStats };
  /** Original uploads, used to show the real slide behind a reference. */
  originals: { key: string; value: { id: string; data: ArrayBuffer } };
  sync: { key: string; value: SyncRow };
}

export type StoreName = 'subjects' | 'files' | 'topics' | 'sessions' | 'lessons' | 'slides' | 'slideImages' | 'originals' | 'cards' | 'quizzes' | 'attempts' | 'stats';
export const DATA_STORES: StoreName[] = ['subjects', 'files', 'topics', 'sessions', 'lessons', 'slides', 'cards', 'quizzes', 'attempts', 'stats'];

let instance: Promise<IDBPDatabase<MasarDB>> | null = null;

export const db = (): Promise<IDBPDatabase<MasarDB>> =>
  HOSTED ? Promise.resolve(cloud as unknown as IDBPDatabase<MasarDB>) : (instance ??= openDB<MasarDB>('masar', 3, {
    // A newer version of the app is waiting in another tab.
    blocking: (_now, _next, e) => { (e.target as IDBDatabase).close(); location.reload(); },
    upgrade(d, from) {
      if (from < 3) d.createObjectStore('sync', { keyPath: 'k' });
      if (from < 2) for (const s of ['cards', 'quizzes', 'attempts', 'stats'] as const) d.createObjectStore(s, { keyPath: 'id' });
      if (from >= 1) return;
      d.createObjectStore('settings');
      for (const s of ['subjects', 'files', 'topics', 'sessions', 'originals'] as const) d.createObjectStore(s, { keyPath: 'id' });
      d.createObjectStore('lessons', { keyPath: 'id' }).createIndex('topicId', 'topicId');
      d.createObjectStore('slides', { keyPath: 'id' }).createIndex('fileId', 'fileId');
      d.createObjectStore('slideImages', { keyPath: 'id' }).createIndex('fileId', 'fileId');
    },
  }));

/** Slides from..to of one file, in order. */
export async function getSlides(fileId: string, from = 1, to = Infinity): Promise<Slide[]> {
  const all = await (await db()).getAllFromIndex('slides', 'fileId', fileId);
  return all.filter((s) => s.n >= from && s.n <= to).sort((a, b) => a.n - b.n);
}
