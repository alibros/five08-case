import { animated, useSpring, useTransition } from '@react-spring/web';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SPRING } from './spring';

/**
 * Opens and closes its content with a height spring. Content is unmounted once
 * closed, and while open it follows its own size changes (rows added, and so on).
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState<number | null>(null);
  const [resting, setResting] = useState(true);
  // Content that starts open appears without animating.
  const [skip, setSkip] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setResting(false);
    if (open) setMounted(true);
  }

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [mounted]);

  const spring = useSpring({
    height: open ? height ?? 0 : 0,
    opacity: open ? 1 : 0,
    config: SPRING,
    immediate: skip,
    onStart: () => setResting(false),
    onRest: () => {
      setResting(true);
      if (height !== null) setSkip(false);
      if (!open) setMounted(false);
    },
  });

  if (!mounted) return null;
  const settled = open && resting;
  return (
    <animated.div style={{ height: settled ? 'auto' : spring.height, opacity: spring.opacity, overflow: settled ? 'visible' : 'hidden' }}>
      <div ref={inner}>{children}</div>
    </animated.div>
  );
}

/** A small menu or popover that fades and scales in from its corner. */
export function Pop({ show, className, children, up, ...rest }: {
  show: boolean;
  className: string;
  children: ReactNode;
  /** Opens upwards (from a toolbar at the bottom). */
  up?: boolean;
  role?: string;
  id?: string;
}) {
  const d = up ? 1 : -1;
  const transitions = useTransition(show, {
    from: { opacity: 0, scale: 0.96, y: 4 * d },
    enter: { opacity: 1, scale: 1, y: 0 },
    leave: { opacity: 0, scale: 0.98, y: 2 * d },
    config: SPRING,
  });
  return transitions((style, on) => on && <animated.div className={className} style={style} {...rest}>{children}</animated.div>);
}
