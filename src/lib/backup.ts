/** One .zip with all content and progress. The original files are optional because they can be large. */
import JSZip from 'jszip';
import { DATA_STORES, db, type StoreName } from './db';
import { HOSTED, useHost } from './platform';
import { load } from './store';
import { today } from './dates';

const VERSION = 2;

export async function createBackup(includeOriginals: boolean): Promise<File> {
  const d = await db();
  const data: Record<string, unknown[]> = {};
  for (const s of DATA_STORES) data[s] = await d.getAll(s);
  // The access code is a secret, so it stays on this device.
  const settings = { ...(await d.get('settings', 'main')), accessCode: '' };
  // Slides still waiting for OCR need their images, with or without the originals.
  const images = await d.getAll('slideImages');
  const zip = new JSZip();
  for (const { data: bytes, id } of images) zip.file(`images/${id.replace(':', '_')}`, bytes);
  if (includeOriginals) for (const key of await d.getAllKeys('originals')) zip.file(`originals/${key}`, (await d.get('originals', key))!.data);
  zip.file('data.json', JSON.stringify({
    app: 'masar', version: VERSION, settings, data, images: images.map(({ data: _, ...meta }) => meta),
  }));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return new File([blob], `masar-backup-${today()}.zip`, { type: 'application/zip' });
}

/** Opens the iOS share sheet ("Save to Files"), or downloads where sharing is not available. */
export async function deliver(file: File): Promise<void> {
  if (HOSTED) return void (await (await useHost('downloads'))?.save({ filename: file.name, data: file }).catch((e) => console.warn('save', e.code)));
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Replaces everything on this device. Nothing is deleted until the whole backup has been read. */
export async function restoreBackup(file: File): Promise<void> {
  const zip = await JSZip.loadAsync(file);
  const raw = await zip.file('data.json')?.async('string');
  const backup = raw && JSON.parse(raw);
  if (!backup || backup.app !== 'masar' || backup.version > VERSION || !Array.isArray(backup.data?.subjects)) {
    throw new Error('not_a_backup');
  }
  const images = await Promise.all((backup.images as any[]).map(async (m) => ({
    ...m, data: await zip.file(`images/${m.id.replace(':', '_')}`)!.async('arraybuffer'),
  })));
  const originals = await Promise.all(zip.file(/^originals\//).map(async (f) => ({
    id: f.name.slice('originals/'.length), data: await f.async('arraybuffer'),
  })));
  const d = await db();
  const accessCode = (await d.get('settings', 'main'))?.accessCode ?? '';
  const everything: StoreName[] = [...DATA_STORES, 'slideImages', 'originals'];
  const scope: (StoreName | 'settings')[] = [...everything, 'settings'];
  const tx = d.transaction(scope, 'readwrite');
  for (const s of everything) void tx.objectStore(s).clear();
  for (const s of DATA_STORES) for (const row of backup.data[s] ?? []) void tx.objectStore(s).put(row as never);
  for (const i of images) void tx.objectStore('slideImages').put(i);
  for (const o of originals) void tx.objectStore('originals').put(o);
  void tx.objectStore('settings').put({ ...backup.settings, onboarded: true, accessCode }, 'main');
  await tx.done;
  await load();
}
