import { useCallback, useEffect, useState } from 'react';

export type ThemeChoice = 'auto' | 'light' | 'dark';
/** Shared by every Five08 tool on the site, so a theme picked in one carries to the others. */
const KEY = 'five08:site-theme';
const EVENT = 'eurorack-themechange';

function apply(choice: ThemeChoice) {
  if (choice === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  window.dispatchEvent(new Event(EVENT));
}

function stored(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // Storage blocked: follow the system.
  }
  return 'auto';
}

/** Theme preference: follows the system ("auto") or is pinned to light or dark. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(stored);
  useEffect(() => apply(choice), [choice]);
  const cycle = useCallback(() => {
    setChoice((c) => {
      const next: ThemeChoice = c === 'auto' ? 'light' : c === 'light' ? 'dark' : 'auto';
      try {
        if (next === 'auto') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch {
        // Not critical.
      }
      return next;
    });
  }, []);
  return { choice, cycle };
}

/** Reads CSS custom properties, re-reading whenever the theme or system scheme changes. */
export function useCssVars<T extends string>(names: readonly T[]): Record<T, string> {
  const read = useCallback(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(n).trim()])) as Record<T, string>;
  }, [names]);
  const [vars, setVars] = useState(read);
  useEffect(() => {
    const update = () => setVars(read());
    const media = window.matchMedia('(prefers-color-scheme: light)');
    window.addEventListener(EVENT, update);
    media.addEventListener('change', update);
    return () => {
      window.removeEventListener(EVENT, update);
      media.removeEventListener('change', update);
    };
  }, [read]);
  return vars;
}

/**
 * For a view embedded in another Five08 page on this site: take the shared theme now, and
 * follow it when the host page changes it (a storage event reaches every page on the origin).
 */
export function useSharedTheme() {
  useEffect(() => {
    apply(stored());
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY || e.key === null) apply(stored());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
}
