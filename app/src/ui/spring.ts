import { Globals } from '@react-spring/web';
import { useEffect, type RefObject } from 'react';

// Shared spring settings, so every disclosure and popover moves the same way.
export const SPRING = { tension: 340, friction: 32 };

/** Follows the system's reduced-motion setting: springs jump straight to their end. */
export function followReducedMotion() {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => Globals.assign({ skipAnimation: media.matches });
  apply();
  media.addEventListener('change', apply);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Closes a menu or popover on Escape or a press outside `ref`. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onEvent = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', onEvent);
    window.addEventListener('keydown', onEvent);
    return () => {
      window.removeEventListener('pointerdown', onEvent);
      window.removeEventListener('keydown', onEvent);
    };
  }, [ref, open, close]);
}
