import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Undo/redo for a value. Rapid changes (a slider drag) within `coalesceMs`
 * collapse into one step. Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z or Ctrl+Y redoes.
 */
export function useHistory<T>(initial: () => T, coalesceMs = 600) {
  const [h, setH] = useState(() => ({ past: [] as T[], present: initial(), future: [] as T[] }));
  const lastPush = useRef(0);

  const set = useCallback((fn: (v: T) => T) => {
    setH((cur) => {
      const next = fn(cur.present);
      if (next === cur.present) return cur;
      const now = Date.now();
      const coalesce = now - lastPush.current < coalesceMs && cur.past.length > 0;
      lastPush.current = now;
      return { past: coalesce ? cur.past : [...cur.past.slice(-99), cur.present], present: next, future: [] };
    });
  }, [coalesceMs]);

  const undo = useCallback(() => {
    lastPush.current = 0;
    setH((cur) => (cur.past.length
      ? { past: cur.past.slice(0, -1), present: cur.past[cur.past.length - 1], future: [cur.present, ...cur.future] }
      : cur));
  }, []);

  const redo = useCallback(() => {
    lastPush.current = 0;
    setH((cur) => (cur.future.length
      ? { past: [...cur.past, cur.present], present: cur.future[0], future: cur.future.slice(1) }
      : cur));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') && (target as HTMLInputElement).type !== 'range') return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  return { value: h.present, set, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}
