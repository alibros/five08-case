import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, type SeamPlace } from '../model/config';
import { buildDesign } from './build';
import { customSeams, planSeams, seamPieces } from './flatten';
import { setManifold } from './manifold';

beforeAll(async () => {
  setManifold(await Module());
});

describe('seams across the width', () => {
  it('plans seams where asked', () => {
    const lens = (place: SeamPlace, n: number) => seamPieces(0, 1000, planSeams(0, 1000, n, 450, place));
    expect(lens('even', 3)).toEqual([1000 / 3, 1000 / 3, 1000 / 3].map((x) => expect.closeTo(x, 6)));
    expect(lens('left', 3)).toEqual([100, 450, 450]);
    expect(lens('right', 3)).toEqual([450, 450, 100]);
    // Near both ends needs three pieces even when two would fit, and comes out symmetric.
    const both = lens('both', 2);
    expect(both).toHaveLength(3);
    expect(both[0]).toBeCloseTo(both[2], 6);
    expect(customSeams(0, 1000, [700, 10, 300, 320])).toEqual([300, 700]);
  });

  // A 168 HP laser case on the default sheet: its floor is longer than the sheet.
  const wide = { ...LAYOUT_PRESETS.find((p) => p.id === 'desk3u')!.apply(structuredClone(DEFAULT_CONFIG)), hp: 168 };
  const floor = (place: SeamPlace, at: number[] = []) =>
    buildDesign({ ...wide, seams: { place, at } }).flatParts.filter((p) => /^Floor/.test(p.name)).map((p) => p.width);

  it('puts laser wall seams near both ends, evenly, or on one side', () => {
    const both = floor('both');
    expect(both).toHaveLength(3);
    expect(Math.abs(both[0] - both[2])).toBeLessThan(12);
    const even = floor('even');
    expect(Math.abs(even[0] - even[1])).toBeLessThan(12);
    const [l0, l1] = floor('left');
    const [r0, r1] = floor('right');
    expect(l0).toBeLessThan(l1);
    expect(r0).toBeGreaterThan(r1);
  });

  it('cuts laser walls at custom positions, and warns when they leave a piece too long', () => {
    const custom = floor('custom', [300, 560]);
    expect(custom).toHaveLength(3);
    expect(custom[0]).toBeGreaterThan(295);
    expect(custom[0]).toBeLessThan(320);
    const bad = buildDesign({ ...wide, seams: { place: 'custom', at: [100] } });
    const w = bad.warnings.find((x) => x.key === 'seams:custom');
    expect(w?.fix?.patch).toEqual({ seams: { place: 'auto' } });
  });
});
