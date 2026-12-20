/**
 * The same app runs in two places:
 *  - "web": our own Cloudflare site with Gemini, IndexedDB and offline support
 *  - "claude": a private page inside Claude, with Claude for the AI and cloud storage
 */
export const HOSTED = import.meta.env.VITE_TARGET === 'claude';

/** Shown in Settings so the student can tell whether an update arrived. Raise it with every release. */
export const APP_VERSION = 11;

/* The small part of the host API that this app uses. */
interface Snap { id: string; exists: boolean; data(): Record<string, any> | undefined; metadata: { fromCache: boolean } }
interface DocRef {
  get(): Promise<Snap>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  acquire(o: { holder: string; ttlMs: number }): Promise<{ acquired: boolean }>;
}
export interface HostDb {
  doc(path: string): DocRef;
  collection(path: string): {
    onSnapshot(next: (s: { docs: Snap[]; metadata: { fromCache: boolean } }) => void, error: (e: { code: string }) => void): () => void;
  };
}
export interface HostSample {
  json(input: string, options: { images?: Blob[]; cache: false }): Promise<unknown>;
  limits(): Promise<{ images?: { maxCount: number } }>;
}
interface HostAssets { upload(blob: Blob, o?: { type: string }): Promise<{ id: string }>; delete(id: string): Promise<unknown> }
interface HostDownloads { save(o: { filename: string; data: Blob }): Promise<unknown> }
interface Capabilities { db: HostDb; sample: HostSample; assets: HostAssets; downloads: HostDownloads }

/** Resolves to null when the page is opened outside Claude or the ability is not granted. */
export async function useHost<K extends keyof Capabilities>(name: K): Promise<Capabilities[K] | null> {
  const claude = (window as { claude?: { use?(n: string): Promise<any> } }).claude;
  return (await claude?.use?.(name)) ?? null;
}

/** How many images one AI request may carry. 0 means this view cannot send images. */
export async function imagesPerRequest(preferred: number): Promise<number> {
  if (!HOSTED) return preferred;
  const limits = await (await useHost('sample'))?.limits().catch(() => null);
  return Math.min(preferred, limits?.images?.maxCount ?? 0);
}
