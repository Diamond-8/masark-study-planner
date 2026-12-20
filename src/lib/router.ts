/**
 * Tiny router. On our own site it uses the address hash, which keeps the iOS
 * back swipe working. Inside Claude the address belongs to the host, so the
 * history is kept in memory.
 */
import { useSyncExternalStore } from 'react';
import { HOSTED } from './platform';

const listeners = new Set<() => void>();
const saved = HOSTED ? (window as any).claude?.hot?.data?.route : undefined;
let stack: string[] = [typeof saved === 'string' ? saved : 'today'];
if (HOSTED) (window as any).claude?.hot?.snapshot?.(() => ({ route: stack.at(-1) }));

const update = (next: string[]) => { stack = next; listeners.forEach((l) => l()); };
const read = () => (HOSTED ? stack.at(-1)! : location.hash.replace(/^#\/?/, ''));

export const useRoute = (): string[] =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    window.addEventListener('hashchange', l);
    return () => { listeners.delete(l); window.removeEventListener('hashchange', l); };
  }, read).split('/').filter(Boolean);

let depth = 0;
export const go = (path: string): void => {
  if (HOSTED) return update([...stack, path]);
  depth++;
  location.hash = `/${path}`;
};
export const replace = (path: string): void => (HOSTED ? update([...stack.slice(0, -1), path]) : location.replace(`#/${path}`));
export const goBack = (fallback: string): void => {
  if (HOSTED) return update(stack.length > 1 ? stack.slice(0, -1) : [fallback]);
  if (depth > 0) { depth--; history.back(); } else replace(fallback);
};
