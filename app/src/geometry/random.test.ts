import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAX_ROW_ANGLE } from '../model/specs';
import { applyPatch, DEFAULT_CONFIG, newRowId, type CaseConfig } from '../model/config';
import { buildDesign } from './build';
import { setManifold } from './manifold';

beforeAll(async () => {
  setManifold(await Module());
});

/** Small deterministic PRNG so failures can be replayed by seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  return { next, int, pick };
}

function randomConfig(seed: number): CaseConfig {
  const r = rng(seed);
  const rows = Array.from({ length: r.int(1, 3) }, (_, i) => ({
    id: newRowId(),
    format: r.pick(['3U', '3U', '1U'] as const),
    angle: r.int(0, MAX_ROW_ANGLE),
    gapBefore: i > 0 && r.next() < 0.3 ? r.int(5, 40) : 0,
    depth: r.next() < 0.2 ? r.int(25, 120) : undefined,
  })).sort((a, b) => a.angle - b.angle); // steeper rows further back, like real cases
  const build = r.pick(['laser', 'print'] as const);
  return {
    ...DEFAULT_CONFIG,
    hp: r.pick([4, 12, 42, 62, 84, 104, 126, 168, r.int(4, 200)]),
    rows,
    moduleDepth: r.int(25, 120),
    bottomClearance: r.int(0, 60),
    lip: r.int(0, 20),
    cornerRadius: r.int(0, 10),
    rail: r.pick(['vector', 'zrail', 'printed'] as const),
    vents: r.next() < 0.3,
    psu: { ...DEFAULT_CONFIG.psu, enabled: r.next() < 0.3 },
    cutouts: [
      { id: 'a', type: r.pick(['dc', 'iec', 'iecSwitch', 'rect'] as const), place: r.pick(['back', 'left', 'right'] as const), x: 40, w: 10, h: 10 },
      { id: 'b', type: r.pick(['midi', 'switch', 'slot', 'jack635'] as const), place: r.pick(['back', 'left', 'right'] as const), x: 90, w: 30, h: 10 },
    ].slice(0, r.pick([0, 1, 2])),
    handles: { ...DEFAULT_CONFIG.handles, style: r.pick(['none', 'cutout', 'boltOn'] as const), placement: r.pick(['case', 'lid'] as const) },
    lid: { ...DEFAULT_CONFIG.lid, enabled: r.next() < 0.3 },
    bendRadius: r.int(8, 40),
    build,
    laser: {
      ...DEFAULT_CONFIG.laser,
      joint: r.pick(['tbolt', 'glue', 'finger'] as const),
      corners: r.pick(['butt', 'finger', 'hinge'] as const),
      thickness: r.pick([3, 4, 6]),
      ...r.pick([{ sheetW: 495, sheetH: 279 }, { sheetW: 300, sheetH: 200 }, { sheetW: 600, sheetH: 400 }]),
    },
    print: {
      ...DEFAULT_CONFIG.print,
      joint: r.pick(['flange', 'tongue'] as const),
      corners: r.pick(['square', 'rounded'] as const),
      wall: r.pick([3, 4, 5]),
      ...r.pick([{ bedX: 180, bedY: 180, bedZ: 180 }, { bedX: 256, bedY: 256, bedZ: 256 }]),
    },
  };
}

describe('random cases', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('seed %i builds a usable design', (seed) => {
    const cfg = randomConfig(seed);
    const d = buildDesign(cfg);
    for (const v of Object.values(d.stats)) expect(Number.isFinite(v)).toBe(true);
    if (cfg.build === 'laser') {
      const placed = d.sheets.reduce((a, s) => a + s.placements.length, 0);
      expect(placed).toBe(d.flatParts.reduce((a, p) => a + p.qty, 0));
      for (const p of d.flatParts) expect(p.width * p.height).toBeGreaterThan(0);
    } else {
      expect(d.solidParts.length).toBeGreaterThan(0);
      for (const p of d.solidParts) expect(p.volume, p.name).toBeGreaterThan(0);
    }
    expect(d.preview.length).toBeGreaterThan(0);
  });
});

describe('fixes for random cases', () => {
  // A part too big for the bed is down to the machine, so it's the one warning with no fix.
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))('seed %i offers a working fix for every warning', (seed) => {
    const cfg = randomConfig(seed);
    for (const w of buildDesign(cfg).warnings) {
      if (w.key.startsWith('bed:')) continue;
      expect(w.fix, w.text).toBeDefined();
      const after = buildDesign(applyPatch(cfg, w.fix!.patch), false).warnings;
      expect(after.some((x) => x.key === w.key), w.fix!.label).toBe(false);
    }
  });
});
