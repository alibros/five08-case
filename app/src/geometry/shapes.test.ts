import Module, { type Manifold } from 'manifold-3d';
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, SHAPES, applyShape, type CaseConfig } from '../model/config';
import { buildDesign } from './build';
import { explodeOffset } from './explode';
import { mf, setManifold } from './manifold';

beforeAll(async () => {
  setManifold(await Module());
});

// Case shapes (row angles only) and rows leaning past upright.

/** Every pair of solid preview parts that overlaps at explode amount e. */
function clashes(cfg: CaseConfig, steps: number[]): string[] {
  const d = buildDesign(cfg);
  const wasm = mf();
  const items = d.preview.filter((p) => p.opacity === 1);
  const base = items.map((p) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices })));
  const out: string[] = [];
  for (const e of steps) {
    const placed: Manifold[] = items.map((p, i) => {
      const [x, y, z] = explodeOffset(p.explode, e);
      return base[i].transform(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().fromArray(p.matrix)).elements as never);
    });
    // Only parts whose bounding boxes overlap can intersect: skip the rest, it's most pairs.
    const boxes = placed.map((m) => m.boundingBox());
    const near = (i: number, j: number) => [0, 1, 2].every((k) => boxes[i].min[k] < boxes[j].max[k] && boxes[j].min[k] < boxes[i].max[k]);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        if (!near(i, j)) continue;
        const v = placed[i].intersect(placed[j]).volume();
        if (v > 1) out.push(`at ${e}: ${items[i].name} × ${items[j].name} (${v.toFixed(0)} mm³)`);
      }
    }
  }
  return out;
}


it('overhang shapes: no parts pass through each other', () => {
  const sh = SHAPES.find((x) => x.id === 'overhang')!;
  for (const id of ['stepped6u', 'stepped9u', 'intellijel4u']) for (const build of ['laser', 'print'] as const) {
    const cfg = applyShape({ ...LAYOUT_PRESETS.find((p) => p.id === id)!.apply(structuredClone(DEFAULT_CONFIG)), build, lid: { ...DEFAULT_CONFIG.lid, enabled: true } }, sh);
    expect(clashes(cfg, [0, 0.5, 1]), `${id} ${build}`).toEqual([]);
  }
}, 120000);

it('a lid over a front row past upright warns, with fixes', () => {
  const cfg = { ...LAYOUT_PRESETS[0].apply(structuredClone(DEFAULT_CONFIG)), lid: { ...DEFAULT_CONFIG.lid, enabled: true } };
  cfg.rows = cfg.rows.map((r) => ({ ...r, angle: 100 }));
  const w = buildDesign(cfg).warnings.find((x) => x.key === 'lid:lean');
  expect(w?.fix?.label).toBeTruthy();
});

it('a shape changes only the row angles, keeping width, rows and an imported rack', () => {
  const base = LAYOUT_PRESETS.find((p) => p.id === 'stepped9u')!.apply(structuredClone(DEFAULT_CONFIG));
  const rack = { name: 'My rack', url: 'https://www.modulargrid.net/e/racks/view/1', modules: [{ id: '1', name: 'Osc', maker: '', hp: 10, col: 0, rowId: base.rows[1].id, depth: 30, plus12: 50, minus12: 10, plus5: 0 }] };
  const cfg = { ...base, hp: 126, rack, rows: base.rows.map((r, i) => ({ ...r, depth: 50 + i, gapBefore: i ? 8 : 0 })) };
  for (const sh of SHAPES) {
    const out = applyShape(cfg, sh);
    expect(out.hp).toBe(126);
    expect(out.rack).toBe(rack);
    expect(out.rows.map((r) => [r.id, r.format, r.depth, r.gapBefore])).toEqual(cfg.rows.map((r) => [r.id, r.format, r.depth, r.gapBefore]));
    expect(out.rows.map((r) => r.angle)).toEqual(sh.angles(cfg.rows.length));
  }
});
