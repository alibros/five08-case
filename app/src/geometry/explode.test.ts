import Module, { type Manifold } from 'manifold-3d';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, type CaseConfig } from '../model/config';
import { buildDesign } from './build';
import { explodeOffset } from './explode';
import { mf, setManifold } from './manifold';
import { WINDOW_PRESETS } from './windows';

beforeAll(async () => {
  setManifold(await Module());
});

/**
 * Every pair of solid preview parts that overlaps at explode amount e. Frees every Manifold it
 * makes: the WASM heap is shared by every test in the file.
 */
function clashes(cfg: CaseConfig, steps: number[]): string[] {
  const d = buildDesign(cfg);
  const wasm = mf();
  const items = d.preview.filter((p) => p.opacity === 1);
  const made: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T) => {
    made.push(x);
    return x;
  };
  try {
    const base = items.map((p) => {
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices });
      return keep(new wasm.Manifold(mesh));
    });
    const out: string[] = [];
    for (const e of steps) {
      const placed: Manifold[] = items.map((p, i) => {
        const [x, y, z] = explodeOffset(p.explode, e);
        return keep(base[i].transform(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().fromArray(p.matrix)).elements as never));
      });
      // Only parts whose bounding boxes overlap can intersect: skip the rest, it's most pairs.
      const boxes = placed.map((m) => m.boundingBox());
      const near = (i: number, j: number) => [0, 1, 2].every((k) => boxes[i].min[k] < boxes[j].max[k] && boxes[j].min[k] < boxes[i].max[k]);
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          if (!near(i, j)) continue;
          const v = keep(placed[i].intersect(placed[j])).volume();
          if (v > 1) out.push(`at ${e}: ${items[i].name} × ${items[j].name} (${v.toFixed(0)} mm³)`);
        }
      }
    }
    return out;
  } finally {
    for (const m of made) m.delete();
  }
}

const STEPS = [0, 0.05, 0.12, 0.22, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

describe('exploded view', () => {
  const cases = LAYOUT_PRESETS.flatMap((p) => {
    const base = p.apply(structuredClone(DEFAULT_CONFIG));
    const lid = { ...base.lid, enabled: true };
    return [
      [`${p.id} laser`, { ...base, lid }],
      [`${p.id} hinge`, { ...base, lid, laser: { ...base.laser, corners: 'hinge' as const } }],
      [`${p.id} print`, { ...base, lid, build: 'print' as const }],
    ] as const;
  });

  // Each printed body joint, on the case that cuts the body most.
  const joints = (['inserts', 'finger', 'pins'] as const).map((joint) => {
    const base = LAYOUT_PRESETS.find((p) => p.id === 'stepped9u')!.apply(structuredClone(DEFAULT_CONFIG));
    return [`stepped9u print, ${joint}`, { ...base, build: 'print' as const, print: { ...base.print, joint } }] as const;
  });
  // A 42 HP tiered case whose 254 mm profile is also cut front to back on a 256 mm bed: the extra
  // seams get tongues along the walls, beside each across-width joint.
  const deepCase = (joint: CaseConfig['print']['joint']): CaseConfig => ({
    ...structuredClone(DEFAULT_CONFIG), hp: 42, moduleDepth: 40, bottomClearance: 0, lip: 0, sideMargin: 2, cornerRadius: 0,
    rows: [{ id: 'a', format: '3U', angle: 5, gapBefore: 0 }, { id: 'b', format: '3U', angle: 55, gapBefore: 0 }],
    rail: 'printed', printedRailStyle: 'tapped', top: 'angle', topAngle: 10, build: 'print',
    print: { ...DEFAULT_CONFIG.print, wall: 4, side: 5, joint },
  });
  const deep = (['finger', 'tongue', 'flange', 'inserts', 'pins'] as const).map((joint) => [`42 HP deep tiered print, ${joint}`, deepCase(joint)] as const);
  // Windows in the floor and back, with each joint, on the deep case and the widest preset (several seams and supports).
  const windowed = [
    ...(['finger', 'flange'] as const).map((joint) => [`42 HP deep tiered print, ${joint}, windows`, { ...deepCase(joint), print: { ...deepCase(joint).print, windows: true } }] as const),
    ...(['finger', 'tongue'] as const).map((joint) => {
      const base = LAYOUT_PRESETS.find((p) => p.id === 'stepped9u')!.apply(structuredClone(DEFAULT_CONFIG));
      return [`stepped9u print, ${joint}, windows`, { ...base, build: 'print' as const, print: { ...base.print, joint, windows: true } }] as const;
    }),
    // Laser windows: plain corners and living hinges, on the 84 HP default.
    ...(['butt', 'hinge'] as const).map((corners) => [`84 HP laser, ${corners} corners, lightest windows`,
      { ...structuredClone(DEFAULT_CONFIG), laser: { ...DEFAULT_CONFIG.laser, corners, windows: WINDOW_PRESETS[2].specs } }] as const),
    // Every panel windowed, on a case also cut front to back.
    ...(['finger', 'inserts'] as const).map((joint) => [`42 HP deep tiered print, ${joint}, lightest windows`,
      { ...deepCase(joint), print: { ...deepCase(joint).print, windows: WINDOW_PRESETS[2].specs } }] as const),
  ];
  it.each([...joints, ...deep, ...windowed])('%s: no parts pass through each other at any point', (_name, cfg) => {
    expect(clashes(cfg, STEPS)).toEqual([]);
  }, 30000);

  // Every part against every other at a dozen steps: slow, so it gets longer than the default.
  it.each(cases)('%s: no parts pass through each other at any point', (_name, cfg) => {
    expect(clashes(cfg, STEPS)).toEqual([]);
  }, 20000);
});
