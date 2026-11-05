import { useEffect, useRef, useState } from 'react';
import type { Design } from './geometry/build';
import type { BuildRequest, BuildResponse } from './geometry/worker';
import type { CaseConfig } from './model/config';

interface Result {
  design: Design | null;
  error: string | null;
  /** The config this result was built from. */
  from: CaseConfig | null;
}

/**
 * Builds the design in a worker. While a build runs, only the newest config is
 * queued, so dragging a slider never piles up stale work.
 */
export function useDesign(cfg: CaseConfig) {
  const [result, setResult] = useState<Result>({ design: null, error: null, from: null });
  const send = useRef<((c: CaseConfig) => void) | null>(null);
  const inflight = useRef<CaseConfig | null>(null);
  const pending = useRef<CaseConfig | null>(null);

  useEffect(() => {
    const worker = new Worker(new URL('./geometry/worker.ts', import.meta.url), { type: 'module' });
    let id = 0;
    const post = (c: CaseConfig) => {
      inflight.current = c;
      worker.postMessage({ id: ++id, cfg: c } satisfies BuildRequest);
    };
    worker.onmessage = (e: MessageEvent<BuildResponse>) => {
      const r = e.data;
      const from = inflight.current;
      inflight.current = null;
      if ('error' in r) setResult((s) => ({ ...s, error: r.error, from }));
      else setResult({ design: r.design, error: null, from });
      const next = pending.current;
      pending.current = null;
      if (next) post(next);
    };
    send.current = post;
    return () => {
      send.current = null;
      inflight.current = null;
      worker.terminate();
    };
  }, []);

  useEffect(() => {
    if (!send.current || inflight.current) pending.current = cfg;
    else send.current(cfg);
  }, [cfg]);

  return { design: result.design, error: result.error, busy: result.from !== cfg };
}
