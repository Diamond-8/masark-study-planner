/** What the app does differently on a computer screen. Must match the width in styles.css. */
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';

const query = matchMedia('(min-width: 1100px)');
export const useWide = (): boolean =>
  useSyncExternalStore((l) => (query.addEventListener('change', l), () => query.removeEventListener('change', l)), () => query.matches);

/**
 * Keyboard shortcuts of the open screen. Return true when the key was used.
 * Typing is never captured, and Space or Enter on a focused button stays with that button.
 */
export function useKeys(handle: (key: string) => boolean): void {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]') || at.closest('input, textarea, select')) return;
      if ((e.key === ' ' || e.key === 'Enter') && at.closest('button, a, summary')) return;
      // Arabic keyboards may type ١ ٢ ٣ ٤.
      const key = /^[٠-٩]$/.test(e.key) ? String(e.key.charCodeAt(0) - 0x660) : e.key;
      if (latest.current(key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Lets files be dragged from a folder onto an element. */
export function useFileDrop(onFiles: (files: File[]) => void, disabled: boolean) {
  const [over, setOver] = useState(false);
  const accept = (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(!disabled); } };
  return {
    over,
    target: {
      onDragEnter: accept, onDragOver: accept, onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files].filter((f) => /\.(pdf|pptx)$/i.test(f.name));
        if (!disabled && files.length) onFiles(files);
      },
    },
  };
}
