// Builds designs off the main thread so sliders stay smooth.
import type { CaseConfig } from '../model/config';
import { buildDesign, type Design } from './build';
import { loadManifold } from './loadManifold';
import { ensureFonts } from './engrave/fonts';
import { loadFontsInBrowser } from './engrave/fontsBrowser';

export type BuildRequest = { id: number; cfg: CaseConfig };
export type BuildResponse = { id: number; design: Design; ms: number } | { id: number; error: string };

const ready = loadManifold();
loadFontsInBrowser();

self.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { id, cfg } = e.data;
  await ready;
  try {
    // Fonts the engraving uses, loaded once each.
    await ensureFonts(cfg.engrave.items.flatMap((i) => (i.kind === 'text' ? [i.font] : [])));
    const t0 = performance.now();
    const design = buildDesign(cfg);
    const ms = performance.now() - t0;
    const transfer = [
      ...design.preview.flatMap((p) => [p.mesh.positions.buffer, p.mesh.indices.buffer]),
      ...design.solidParts.flatMap((p) => [p.print.positions.buffer, p.print.indices.buffer]),
    ];
    (self as unknown as Worker).postMessage({ id, design, ms } satisfies BuildResponse, transfer);
  } catch (err) {
    console.error(err);
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies BuildResponse);
  }
};
