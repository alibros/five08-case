import Module, { type Manifold } from 'manifold-3d';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, type CaseConfig } from '../model/config';
import { ribCount } from './supports';
import { buildDesign } from './build';
import { explodeOffset } from './explode';
import { mf, setManifold } from './manifold';

beforeAll(async () => {
  setManifold(await Module());
});

// Supports between the side panels of wide cases.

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


const preset = (id: string) => LAYOUT_PRESETS.find((p) => p.id === id)!.apply(structuredClone(DEFAULT_CONFIG));

describe('supports', () => {
  it('adds as many as the span needs, or as set', () => {
    const laser3 = { ...DEFAULT_CONFIG, build: 'laser' as const };
    expect(ribCount(laser3, 427)).toBe(0);
    expect(ribCount(laser3, 530)).toBe(1);
    expect(ribCount(laser3, 1000)).toBe(2);
    expect(ribCount({ ...laser3, laser: { ...laser3.laser, thickness: 6 } }, 530)).toBe(0);
    expect(ribCount({ ...laser3, supports: 3 }, 300)).toBe(3);
    expect(ribCount({ ...laser3, supports: 0 }, 1000)).toBe(0);
  });

  it('cuts a laser rib with tabs, and matching slots in the walls', () => {
    const d = buildDesign({ ...preset('stepped9u'), hp: 168 });
    expect(d.flatParts.filter((p) => p.name === 'Centre support')).toHaveLength(1);
    const plain = buildDesign({ ...preset('stepped9u'), hp: 168, supports: 0 });
    // The walls the rib is fixed to have more holes with it than without.
    const holes = (x: typeof d) => x.flatParts.filter((p) => /^(Floor|Back)/.test(p.name)).reduce((a, p) => a + p.contours.length, 0);
    expect(holes(d)).toBeGreaterThan(holes(plain));
    expect(d.notes.some((n) => n.includes('centre support'))).toBe(true);
  });

  it('wide cases: no parts pass through each other with their supports', () => {
    for (const [id, build, lid] of [['stepped9u', 'laser', false], ['stepped6u', 'laser', true], ['desk3u', 'print', false], ['vertical6u', 'laser', false]] as const) {
      const cfg = { ...preset(id), hp: 168, build, lid: { ...DEFAULT_CONFIG.lid, enabled: lid } };
      expect(clashes(cfg, [0, 0.3, 0.6, 1]), `${id} ${build}`).toEqual([]);
    }
  }, 300000);
});
