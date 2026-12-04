import * as THREE from 'three';
import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { compensate } from '../export/laser';
import { meshToStl } from '../export/files';
import { applyPatch, DEFAULT_CONFIG, LAYOUT_PRESETS, mergeConfig, newRowId, type CaseConfig, type Cutout } from '../model/config';
import { packPlates, plateMesh } from '../export/plates';
import { baseSwatch, colourKind, paintLabel, paintPanel, swatchOf } from '../model/colours';
import { HP_MM, RAILS } from '../model/specs';
import { buildDesign } from './build';
import { addFlanges, railLengthOnBed } from './print';
import { Scope, mf as getManifold, setManifold } from './manifold';
import { wallBand } from './panels';
import { polygonsOverlap, wallSection } from './profile';
import { bounds, signedArea } from './vec';

beforeAll(async () => {
  setManifold(await Module());
});

const presets = LAYOUT_PRESETS.map((p) => [p.id, p.apply(structuredClone(DEFAULT_CONFIG))] as const);

describe.each(presets)('preset %s', (_id, base) => {
  it('lays out laser sheets without overlaps or overflow', () => {
    const d = buildDesign({ ...base, lid: { ...base.lid, enabled: true }, vents: true });
    expect(d.warnings.filter((w) => w.text.includes('collide'))).toEqual([]);
    for (const sheet of d.sheets) {
      expect(sheet.oversize).toBe(false);
      const boxes = sheet.placements.map((p) => bounds(p.contours.flat()));
      for (const b of boxes) {
        expect(b.minX).toBeGreaterThanOrEqual(0);
        expect(b.minY).toBeGreaterThanOrEqual(0);
        expect(b.maxX).toBeLessThanOrEqual(sheet.width);
        expect(b.maxY).toBeLessThanOrEqual(sheet.height);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const apart = a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY;
          expect(apart).toBe(true);
        }
      }
    }
  });

  it('prints in pieces that fit the bed', () => {
    const d = buildDesign({ ...base, build: 'print', rail: 'printed' });
    expect(d.solidParts.length).toBeGreaterThan(0);
    for (const p of d.solidParts) expect(p.fits, p.name).toBe(true);
  });

  it('keeps rails and modules inside the case envelope', () => {
    const d = buildDesign(base);
    const env = d.profile.case.envelope;
    const b = bounds(env);
    for (const r of d.profile.rows) {
      for (const rail of r.rails) {
        for (const [x, y] of rail.section) {
          expect(x).toBeGreaterThanOrEqual(b.minX - 1e-6);
          expect(x).toBeLessThanOrEqual(b.maxX + 1e-6);
          expect(y).toBeGreaterThanOrEqual(b.minY - 1e-6);
        }
      }
    }
    for (const w of d.profile.case.walls) expect(w.length).toBeGreaterThan(0);
  });
});

describe('geometry rules', () => {
  it('sizes the internal width from HP', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, hp: 62, widthClearance: 0.5 });
    expect(d.stats.internalWidth).toBeCloseTo(62 * HP_MM + 0.5, 6);
  });

  it('warns when a steep row is followed by a flatter one', () => {
    const cfg: CaseConfig = {
      ...DEFAULT_CONFIG,
      rows: [{ id: newRowId(), format: '3U', angle: 60, gapBefore: 0 }, { id: newRowId(), format: '3U', angle: 10, gapBefore: 0 }],
    };
    expect(buildDesign(cfg).warnings.some((w) => w.text.includes('collide'))).toBe(true);
  });

  it('separating-axis test spots overlap and touching', () => {
    const sq = (x: number): [number, number][] => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]];
    expect(polygonsOverlap(sq(0), sq(5))).toBe(true);
    expect(polygonsOverlap(sq(0), sq(10))).toBe(false);
  });

  it('grows outlines by half the kerf on each side', () => {
    const out = compensate([[[0, 0], [10, 0], [10, 10], [0, 10]]], 0.2);
    const b = bounds(out.flat());
    expect(b.w).toBeCloseTo(10.2, 3);
  });

  it('splits printed rails to fit the bed, on as few plates as it can, each joint over a support', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, hp: 168, rail: 'printed' });
    const rails = d.solidParts.filter((p) => p.group === 'rail');
    // 863 mm on a 256 mm bed: about 340 mm fits corner to corner, so 3 segments would do, but
    // those go two to a plate; 4 pack several to a plate.
    expect(railLengthOnBed(250, 250, 10)).toBeGreaterThan(330);
    expect(rails.length).toBe(4);
    for (const r of rails) expect(r.fits).toBe(true);
    const plates = (parts: typeof rails) => packPlates(parts, 256, 256).length;
    expect(plates(rails)).toBeLessThanOrEqual(4);
    // A support sits under every joint, and the rail note says so.
    expect(d.notes.some((n) => n.includes('scarf joints') && n.includes('notch of a support'))).toBe(true);
    expect(d.warnings.some((w) => w.key === 'rails:joints')).toBe(false);
    // With the supports set by hand, a joint left unsupported is a warning with a fix.
    const off = buildDesign({ ...DEFAULT_CONFIG, hp: 168, rail: 'printed', supports: 0 });
    expect(off.warnings.find((w) => w.key === 'rails:joints')?.fix?.patch).toEqual({ supports: 'auto' });
  });

  it('lays printed parts out on plates, inside the bed', () => {
    const base = LAYOUT_PRESETS.find((p) => p.id === 'stepped9u')!.apply(structuredClone(DEFAULT_CONFIG));
    const d = buildDesign({ ...base, hp: 104, build: 'print', rail: 'printed' });
    const plates = packPlates(d.solidParts, 256, 256);
    expect(plates.flatMap((p) => p.items)).toHaveLength(d.solidParts.reduce((a, p) => a + p.qty, 0));
    for (const p of plates) {
      expect(p.oversize).toBe(false);
      for (const it of p.items) for (const [x, y] of it.outline) {
        expect(x).toBeGreaterThan(-0.5);
        expect(y).toBeGreaterThan(-0.5);
        expect(x).toBeLessThan(256.5);
        expect(y).toBeLessThan(256.5);
      }
    }
    // The plate's mesh has every part on it.
    const mesh = plateMesh(plates[0]);
    expect(mesh.indices.length).toBe(plates[0].items.reduce((a, it) => a + it.part.print.indices.length, 0));
  });

  it('joins printed body sections each way chosen', () => {
    const base = LAYOUT_PRESETS.find((p) => p.id === 'stepped6u')!.apply(structuredClone(DEFAULT_CONFIG));
    const make = (joint: CaseConfig['print']['joint']) => buildDesign({ ...base, build: 'print', print: { ...base.print, joint } });
    const bom = (joint: CaseConfig['print']['joint']) => make(joint).bom.map((b) => b.item).join('\n');
    expect(bom('inserts')).toMatch(/heat-set insert.*flange joints/);
    expect(bom('inserts')).not.toMatch(/M3 nut \(flange/);
    expect(bom('pins')).toMatch(/filament offcut/);
    expect(bom('finger')).toMatch(/glue or epoxy/);
    // Fingers move plastic from one section into the next: the body weighs about the same as any glued seam.
    const vol = (d: ReturnType<typeof make>) => d.solidParts.filter((p) => p.group === 'case').reduce((a, p) => a + p.volume, 0);
    expect(Math.abs(vol(make('finger')) - vol(make('tongue'))) / vol(make('tongue'))).toBeLessThan(0.05);
  });

  it('places PSU space and warns when it hits the modules', () => {
    const skiff = LAYOUT_PRESETS.find((p) => p.id === 'skiff3u')!.apply(structuredClone(DEFAULT_CONFIG));
    const psu = { enabled: true, preset: 'custom', w: 100, d: 80, h: 40 };
    const d = buildDesign({ ...skiff, bottomClearance: 0, psu });
    expect(d.profile.psuBox).not.toBeNull();
    expect(d.warnings.some((w) => w.text.includes('PSU'))).toBe(true);
    expect(buildDesign({ ...skiff, bottomClearance: 45, psu }).warnings.some((w) => w.text.includes('PSU'))).toBe(false);
  });

  it('keeps the angled default clear of a PSU tucked under the top row', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, bottomClearance: 0, psu: { enabled: true, preset: 'custom', w: 100, d: 80, h: 40 } });
    expect(d.warnings.some((w) => w.text.includes('PSU'))).toBe(false);
  });
});

describe('config', () => {
  it('fills nested defaults for older saved configs', () => {
    const cfg = mergeConfig({ hp: 104, laser: { thickness: 6 } });
    expect(cfg.hp).toBe(104);
    expect(cfg.laser.thickness).toBe(6);
    expect(cfg.laser.labels).toBe(DEFAULT_CONFIG.laser.labels);
    expect(cfg.rows.length).toBeGreaterThan(0);
  });
});

describe('STL', () => {
  it('writes a binary STL with the right triangle count', () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) };
    const buf = meshToStl(mesh, 'tri');
    expect(buf.byteLength).toBe(84 + 50);
    expect(new DataView(buf).getUint32(80, true)).toBe(1);
  });
});

/** Assembles a design's case (or lid) panels as solids and sums the volume where any two overlap. */
function overlapVolume(cfg: CaseConfig, nudge = 0, group: 'case' | 'lid' = 'case'): { overlap: number; panels: number } {
  const d = buildDesign(cfg);
  const wasm = getManifold();
  const solids = d.preview
    .filter((p) => p.group === group)
    .map((p, i) => {
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices });
      const m = new wasm.Manifold(mesh).transform(p.matrix as never);
      // Optionally push the first wall sideways into its neighbours to prove clashes are caught.
      return i === 2 && nudge ? m.translate([nudge, nudge, 0]) : m;
    });
  let overlap = 0;
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) overlap += solids[i].intersect(solids[j]).volume();
  }
  return { overlap, panels: solids.length };
}

describe('joints', () => {
  const styles = [
    { joint: 'tbolt', corners: 'butt' },
    { joint: 'glue', corners: 'finger' },
    { joint: 'finger', corners: 'butt' },
    { joint: 'finger', corners: 'finger' },
    { joint: 'tbolt', corners: 'hinge' },
    { joint: 'finger', corners: 'hinge' },
  ] as const;

  it.each(styles.flatMap((st) => ['desk3u', 'stepped6u', 'skiff3u'].map((id) => [id, st.joint, st.corners] as const)))(
    '%s with %s sides and %s corners assembles without panels overlapping',
    (id, joint, corners) => {
      const base = presets.find(([p]) => p === id)![1];
      const { overlap, panels } = overlapVolume({ ...base, laser: { ...base.laser, joint, corners } });
      expect(panels).toBeGreaterThan(4);
      expect(overlap).toBeLessThan(1);
    },
  );

  it('catches panels that clash', () => {
    expect(overlapVolume(DEFAULT_CONFIG, 2).overlap).toBeGreaterThan(10);
  });

  it('finger corners give the floor and its neighbours interlocking ends', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, laser: { ...DEFAULT_CONFIG.laser, corners: 'finger' } });
    const floor = d.profile.case.walls.find((w) => w.role === 'floor')!;
    expect(floor.ends).toEqual(['fingerOver', 'fingerOver']);
    const front = d.profile.case.walls.find((w) => w.role === 'front')!;
    expect(front.ends[0]).toBe('fingerUnder');
  });

  it('flush finger joints drop the side margin', () => {
    const tabs = buildDesign(DEFAULT_CONFIG);
    const fingers = buildDesign({ ...DEFAULT_CONFIG, laser: { ...DEFAULT_CONFIG.laser, joint: 'finger' } });
    expect(tabs.stats.depth - fingers.stats.depth).toBeCloseTo(2 * DEFAULT_CONFIG.sideMargin, 1);
  });

  it('living hinges make one wrap panel whose slits stay inside each piece', () => {
    for (const [id, base] of presets) {
      const d = buildDesign({ ...base, laser: { ...base.laser, corners: 'hinge' } });
      const wraps = d.flatParts.filter((p) => p.name.startsWith('Wrap panel'));
      expect(wraps.length, id).toBeGreaterThan(0);
      expect(wraps.some((p) => p.lines.length > 0), id).toBe(true);
      expect(d.sheets.some((sh) => sh.oversize), id).toBe(false);
      for (const p of wraps) {
        const b = bounds(p.contours.flat());
        for (const line of p.lines) {
          for (const [x, y] of line) {
            expect(x).toBeGreaterThan(b.minX);
            expect(x).toBeLessThan(b.maxX);
            expect(y).toBeGreaterThan(b.minY);
            expect(y).toBeLessThan(b.maxY);
          }
        }
      }
    }
  });

  it.each(['butt', 'finger'] as const)('%s corners keep every wall as its own flat panel', (corners) => {
    for (const [id, base] of presets) {
      const d = buildDesign({ ...base, lid: { ...base.lid, enabled: true }, laser: { ...base.laser, corners } });
      for (const shell of [d.profile.case, d.profile.lid!]) {
        for (const strip of shell.strips) expect(strip.filter((x) => x.kind === 'wall').length, id).toBe(1);
      }
      expect(d.flatParts.some((p) => p.name.includes('Wrap')), id).toBe(false);
    }
  });

  it('warns when hinges are asked of acrylic', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, laser: { ...DEFAULT_CONFIG.laser, corners: 'hinge', material: 'acrylic3' } });
    expect(d.warnings.some((w) => w.text.includes('plywood'))).toBe(true);
  });

  it('prints rounded corners that still fit the bed', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, build: 'print', print: { ...DEFAULT_CONFIG.print, corners: 'rounded', joint: 'tongue' } });
    expect(d.profile.case.bends.length).toBeGreaterThan(0);
    for (const p of d.solidParts) expect(p.fits, p.name).toBe(true);
  });

  it('tongue-and-groove print seams replace the flange bolts', () => {
    const cfg: CaseConfig = { ...DEFAULT_CONFIG, build: 'print', print: { ...DEFAULT_CONFIG.print, joint: 'tongue' } };
    const d = buildDesign(cfg);
    expect(d.bom.some((b) => b.item.includes('flange'))).toBe(false);
    for (const p of d.solidParts) expect(p.fits, p.name).toBe(true);
  });
});

describe('lid top', () => {
  /** Height of the lid's top line at x, from the outline points that lie on it. */
  function topLine(d: ReturnType<typeof buildDesign>, angle: number) {
    const k = Math.tan((angle * Math.PI) / 180);
    const o = d.profile.lid!.outline;
    const c = Math.max(...o.map(([x, y]) => y - k * x));
    const on = o.filter(([x, y]) => Math.abs(y - k * x - c) < 1e-6);
    return { at: (x: number) => c + k * x, span: Math.max(...on.map((p) => p[0])) - Math.min(...on.map((p) => p[0])) };
  }

  it.each(presets.flatMap(([id, base]) => [[id, base, 'flat', 0], [id, base, 'angle', 15], [id, base, 'angle', -10]] as const))(
    '%s: a %s lid (%s°) runs straight front to back and still clears the knobs',
    (id, base, top, angle) => {
      const cfg: CaseConfig = { ...base, lid: { ...base.lid, enabled: true }, top, topAngle: angle };
      const d = buildDesign(cfg);
      const line = topLine(d, angle);
      const b = bounds(d.profile.lid!.outline);
      // The straight top covers the whole lid, front to back.
      expect(line.span, id).toBeCloseTo(b.maxX - b.minX, 3);
      // Every panel edge has its knob clearance below the top (measured off the panel face).
      for (const r of d.profile.rows) {
        const up: [number, number] = [-r.inward[0], -r.inward[1]];
        for (const p of [r.start, r.end]) {
          const q = [p[0] + up[0] * cfg.lid.clearance, p[1] + up[1] * cfg.lid.clearance];
          expect(line.at(q[0]), `${id} row ${r.index + 1}`).toBeGreaterThanOrEqual(q[1] - 1e-6);
        }
      }
    },
  );

  it.each(['desk3u', 'stepped6u', 'stepped9u', 'vertical6u'])('%s: flat lid panels fit together and on the sheets', (id) => {
    const base = presets.find(([p]) => p === id)![1];
    const cfg: CaseConfig = { ...base, lid: { ...base.lid, enabled: true }, top: 'flat' };
    const d = buildDesign(cfg);
    expect(d.sheets.some((sh) => sh.oversize)).toBe(false);
    const { overlap, panels } = overlapVolume(cfg, 0, 'lid');
    expect(panels).toBeGreaterThan(3);
    expect(overlap).toBeLessThan(1);
    const printed = buildDesign({ ...cfg, build: 'print' });
    for (const p of printed.solidParts) expect(p.fits, p.name).toBe(true);
  });

  it('following the rows is the default and keeps old saved designs as they were', () => {
    const old = mergeConfig({ lid: { enabled: true, clearance: 55, show: 'closed' } });
    expect(old.top).toBe('rows');
    // Designs saved while the top was a lid setting keep it.
    const moved = mergeConfig({ lid: { enabled: true, clearance: 55, show: 'closed', top: 'angle', topAngle: 12 } });
    expect([moved.top, moved.topAngle, 'top' in moved.lid]).toEqual(['angle', 12, false]);
  });

  it('opens designs saved for a machine no longer listed as a custom sheet of the same size', () => {
    const old = mergeConfig({ laser: { machine: 'xtool-f1u', sheetW: 220, sheetH: 220 } });
    expect([old.laser.machine, old.laser.sheetW, old.laser.sheetH]).toEqual(['custom', 220, 220]);
    expect(mergeConfig({ laser: { machine: 'epilog-fusion-pro-48' } }).laser.machine).toBe('epilog-fusion-pro-48');
  });

  it('opens designs saved with a lid without one, handles on the lid moving to the case', () => {
    const cfg = mergeConfig({ lid: { enabled: true, clearance: 55, show: 'closed' }, handles: { ...DEFAULT_CONFIG.handles, style: 'cutout', placement: 'lid' } });
    expect(cfg.lid.enabled).toBe(false);
    expect(cfg.handles.placement).toBe('case');
    expect(buildDesign(cfg).preview.some((p) => p.group === 'lid')).toBe(false);
  });
});


describe('audit fixes', () => {
  it.each([2, 5, 10, 11, 14, 20])('a last row at %s° keeps its cap wall joined to the back wall', (angle) => {
    for (const build of ['laser', 'print'] as const) {
      const cfg: CaseConfig = { ...DEFAULT_CONFIG, build, rows: [{ id: newRowId(), format: '3U', angle, gapBefore: 0 }] };
      const d = buildDesign(cfg);
      const t = d.profile.case.walls[0].thickness;
      const cap = d.profile.case.walls.filter((w) => w.role === 'cap').at(-1);
      if (!cap) continue;
      const back = d.profile.case.walls.find((w) => w.role === 'back')!;
      const end = [cap.origin[0] + cap.e[0] * cap.length, cap.origin[1] + cap.e[1] * cap.length];
      expect(cap.length, build).toBeGreaterThan(0);
      expect(Math.hypot(end[0] - back.origin[0], end[1] - back.origin[1]), build).toBeLessThanOrEqual(t + 0.01);
    }
  });

  it.each(['desk3u', 'stepped6u', 'vertical6u'])('%s: flush finger-jointed walls stay inside the side panels (6 mm, lid on)', (id) => {
    const base = presets.find(([p]) => p === id)![1];
    const d = buildDesign({ ...base, lid: { ...base.lid, enabled: true }, laser: { ...base.laser, joint: 'finger', thickness: 6 } });
    const CS = getManifold().CrossSection;
    for (const shell of [d.profile.case, d.profile.lid!]) {
      const outline = new CS([shell.outline], 'NonZero');
      for (const w of shell.walls) {
        const sec = new CS([wallSection(w)], 'NonZero');
        expect(sec.subtract(outline).area(), `${id} ${w.role}`).toBeLessThan(0.05);
      }
    }
  });

  it('prints even a small case in two halves, so neither side panel is a ceiling', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, hp: 42, rows: [{ id: newRowId(), format: '3U', angle: 0, gapBefore: 0 }], build: 'print' });
    expect(d.solidParts.filter((p) => p.group === 'case').length).toBeGreaterThanOrEqual(2);
  });

  it('leaves room on the bed for the tongue', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, build: 'print', print: { ...DEFAULT_CONFIG.print, bedZ: 223, joint: 'tongue' } });
    for (const p of d.solidParts) expect(p.fits, p.name).toBe(true);
  });

  it('warns about the tightest bend as built, not the setting', () => {
    // A short wall in the lid, bent at both ends.
    const base = presets.find(([p]) => p === 'intellijel4u')![1];
    const d = buildDesign({ ...base, top: 'rows', lid: { ...base.lid, enabled: true }, laser: { ...base.laser, corners: 'hinge' } });
    expect(d.warnings.some((w) => w.text.includes('short walls'))).toBe(true);
  });

  it('warns when a living-hinge panel has to be split across its hinges', () => {
    const base = presets.find(([p]) => p === 'stepped6u')![1];
    const d = buildDesign({ ...base, laser: { ...base.laser, corners: 'hinge' } });
    expect(d.warnings.some((w) => w.text.includes('seam runs through'))).toBe(true);
  });
});

describe('geometry and durability audit', () => {
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const area = (p: number[][]) => p.reduce((a, q, i) => a + (q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1]) / 2, 0);

  it.each(['rows', 'flat', 'angle'] as const)('builds an upright (90°) front row with a %s lid', (top) => {
    for (const angles of [[90], [90, 60]]) {
      const rows = angles.map((angle) => ({ id: newRowId(), format: '3U' as const, angle, gapBefore: 0 }));
      expect(() => buildDesign({ ...DEFAULT_CONFIG, rows, lid: { ...DEFAULT_CONFIG.lid, enabled: true }, top })).not.toThrow();
    }
  });

  it.each([15, 45, 75])('gives a %s° front row the full knob clearance from 8 mm up its panels', (angle) => {
    const rows = [{ id: newRowId(), format: '3U' as const, angle, gapBefore: 0 }];
    const d = buildDesign({ ...DEFAULT_CONFIG, rows, lid: { ...DEFAULT_CONFIG.lid, enabled: true } });
    const lid = d.profile.lid!;
    const r = d.profile.rows[0];
    const out = [-r.inward[0], -r.inward[1]];
    // Cast from 8 mm above the bottom of the panels along the panel normal to the lid walls.
    const u = (r.format.pitch - r.format.panelHeight) / 2 + 8;
    const p = [r.start[0] + r.dir[0] * u, r.start[1] + r.dir[1] * u];
    let hit = Infinity;
    lid.envelope.forEach((a, i) => {
      if (lid.edges[i].kind !== 'wall') return;
      const b = lid.envelope[(i + 1) % lid.envelope.length];
      const e = [b[0] - a[0], b[1] - a[1]];
      const den = out[0] * e[1] - out[1] * e[0];
      if (Math.abs(den) < 1e-9) return;
      const ap = [a[0] - p[0], a[1] - p[1]];
      const t = (ap[0] * e[1] - ap[1] * e[0]) / den;
      const k = (ap[0] * out[1] - ap[1] * out[0]) / den;
      if (t > 0 && k >= 0 && k <= 1) hit = Math.min(hit, t);
    });
    expect(hit).toBeGreaterThanOrEqual(DEFAULT_CONFIG.lid.clearance);
  });

  it.each([3, 3.5, 4, 5, 6, 6.4])('cuts the T-bolt slot 1 mm deeper than the listed bolt reaches (%s mm sheet)', (thickness) => {
    const d = buildDesign({ ...preset('skiff3u'), laser: { ...DEFAULT_CONFIG.laser, thickness, material: 'custom' } });
    const bolt = Number(/M3 × (\d+) mm bolt/.exec(d.bom.find((b) => b.item.includes('T-slot'))!.item)![1]);
    const floor = d.flatParts.find((p) => p.name.startsWith('Floor'))!;
    const outer = floor.contours.reduce((a, c) => (Math.abs(area(c)) > Math.abs(area(a)) ? c : a));
    const slot = Math.max(...outer.filter((p) => p[0] > 0.5 && p[0] < 30).map((p) => p[0]));
    expect(slot - (bolt - thickness)).toBeCloseTo(1, 3);
  });

  it.each(['skiff3u', 'desk3u', 'stepped6u'])('%s: tab slots and fingers keep a web round the rail-end screws', (id) => {
    for (const joint of ['tbolt', 'glue', 'finger'] as const) {
      const d = buildDesign({ ...preset(id), laser: { ...preset(id).laser, joint } });
      const holes = d.profile.rows.flatMap((r) => r.rails.flatMap((x) => x.holes));
      for (const h of holes) {
        for (const poly of d.sides.case) {
          const gap = Math.min(...poly.map((q) => Math.hypot(q[0] - h.c[0], q[1] - h.c[1]))) - h.d / 2;
          if (gap > 0.1) expect(gap, `${id} ${joint}`).toBeGreaterThan(4);
        }
      }
    }
  });

  it('puts wall seams near the ends of the span and side-panel seams clear of holes', () => {
    const d = buildDesign({ ...preset('stepped6u'), hp: 104 });
    const W = d.stats.internalWidth;
    const halves = d.flatParts.filter((p) => p.name.startsWith('Floor ('));
    expect(halves.length).toBe(2);
    // One long piece and one short end piece, not two halves.
    expect(Math.min(...halves.map((p) => p.width))).toBeLessThan(W * 0.25);
    const k40 = buildDesign({ ...preset('stepped9u'), laser: { ...DEFAULT_CONFIG.laser, sheetW: 300, sheetH: 200 } });
    const sides = k40.flatParts.filter((p) => p.name.startsWith('Side panel ('));
    expect(sides.length).toBeGreaterThan(1);
    const holes = k40.profile.rows.flatMap((r) => r.rails.flatMap((x) => x.holes));
    for (const p of sides) {
      const b = bounds(p.contours.flat());
      for (const h of holes) {
        // A rail screw near a seam edge of this piece (the panel's own edges are 8+ mm away anyway).
        for (const x of [b.minX, b.maxX]) {
          if (Math.abs(h.c[1] - (b.minY + b.maxY) / 2) < b.h / 2) expect(Math.abs(h.c[0] - x) - h.d / 2).toBeGreaterThan(3);
        }
      }
    }
  });

  it('runs every other hinge row out through the panel edges', () => {
    const d = buildDesign({ ...preset('skiff3u'), laser: { ...DEFAULT_CONFIG.laser, corners: 'hinge' } });
    const W = d.stats.internalWidth;
    const lines = d.flatParts.flatMap((p) => p.lines);
    expect(lines.some((l) => l[0][0] < 0)).toBe(true);
    expect(lines.some((l) => l[1][0] > W)).toBe(true);
    expect(lines.some((l) => l[0][0] > 1)).toBe(true);
  });

  it('packs to 1 mm from the sheet edge and cuts holes before outlines', () => {
    const d = buildDesign(preset('stepped6u'));
    expect(d.sheets.length).toBeLessThanOrEqual(4);
    for (const sh of d.sheets) {
      for (const pl of sh.placements) {
        for (const [x, y] of pl.contours.flat()) {
          expect(x).toBeGreaterThanOrEqual(0.4);
          expect(y).toBeGreaterThanOrEqual(0.4);
          expect(x).toBeLessThanOrEqual(sh.width - 0.4);
          expect(y).toBeLessThanOrEqual(sh.height - 0.4);
        }
        // The outline (largest, positive) comes last.
        const last = pl.contours[pl.contours.length - 1];
        expect(area(last)).toBeGreaterThan(0);
        for (const c of pl.contours.slice(0, -1)) expect(Math.abs(area(c))).toBeLessThan(area(last));
      }
    }
  });

  it('keeps the PSU space off a rounded back corner', () => {
    const psu = { enabled: true, preset: 'doepfer-bus', w: 391, d: 42, h: 20 };
    for (const cfg of [
      { ...preset('desk3u'), psu, laser: { ...DEFAULT_CONFIG.laser, corners: 'hinge' as const } },
      { ...preset('desk3u'), psu, build: 'print' as const, print: { ...DEFAULT_CONFIG.print, corners: 'rounded' as const } },
    ]) {
      const d = buildDesign(cfg);
      const bend = d.profile.case.bends.find((b) => Math.abs(b.center[1] - b.radius - d.profile.floorY) < 0.5 && b.center[0] > 0)!;
      expect(Math.max(...d.profile.psuBox!.map((p) => p[0]))).toBeLessThanOrEqual(bend.center[0] + 1e-6);
      expect(d.warnings.some((w) => w.text.includes('rounded corner'))).toBe(false);
    }
  });

  it('sizes printed rails and their end screws to stay stiff and clear of the insert pocket', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, rail: 'printed' });
    expect(RAILS.printed.height).toBeGreaterThanOrEqual(20);
    expect(d.bom.some((b) => b.item.startsWith('M3 × 8 mm screw'))).toBe(true);
    // Without a support under them; a centre support holds them up halfway, so no warning.
    expect(buildDesign({ ...DEFAULT_CONFIG, rail: 'printed', hp: 126, supports: 0 }).warnings.some((w) => w.text.includes('sag'))).toBe(true);
    expect(buildDesign({ ...DEFAULT_CONFIG, rail: 'printed', hp: 126 }).warnings.some((w) => w.text.includes('sag'))).toBe(false);
  });

  it('cuts printed bodies only where a section is too big, and away from the rail screws', () => {
    for (const id of ['stepped6u', 'stepped9u']) {
      const d = buildDesign({ ...preset(id), build: 'print', print: { ...DEFAULT_CONFIG.print, printer: 'a1mini', bedX: 180, bedY: 180, bedZ: 180 } });
      for (const p of d.solidParts.filter((x) => x.group === 'case')) {
        expect(p.fits, p.name).toBe(true);
        expect(p.volume, `${id} ${p.name}`).toBeGreaterThan(5000);
      }
    }
  });

  it('lists stock-length rails when they fit uncut, and four latches when the lid carries the case', () => {
    const d = buildDesign(DEFAULT_CONFIG);
    expect(d.bom.some((b) => b.item.includes('84 HP (426.7 mm)'))).toBe(true);
    expect(buildDesign({ ...DEFAULT_CONFIG, widthClearance: 3 }).bom.some((b) => b.item.includes('cut to'))).toBe(true);
    const lidCarry = buildDesign({ ...preset('stepped6u'), lid: { ...DEFAULT_CONFIG.lid, enabled: true }, handles: { ...DEFAULT_CONFIG.handles, style: 'cutout', placement: 'lid' } });
    expect(lidCarry.bom.find((b) => b.item.includes('latches'))!.qty).toBe(4);
  });

  it('warns that a thin flat lid top bows', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, lid: { ...DEFAULT_CONFIG.lid, enabled: true }, top: 'flat' });
    expect(d.warnings.some((w) => w.text.includes('bow'))).toBe(true);
  });
});

describe('print flanges', () => {
  it('are lugs round each bolt, not a ring round the whole wall', () => {
    const d = buildDesign({ ...DEFAULT_CONFIG, build: 'print' });
    const shell = d.profile.case;
    const s = new Scope();
    try {
      const body = s.keep(wallBand(s, shell).extrude(100));
      const tally = { tbolts: 0, flangeBolts: 0, flangeInserts: 0, pins: 0 };
      const added = addFlanges(s, body, shell, [], [50], tally).volume() - body.volume();
      expect(tally.flangeBolts).toBeGreaterThan(2);
      expect(added).toBeGreaterThan(0);
      // Each lug is at most 20 × 9 mm by 12 mm thick, plus a chamfer either side.
      expect(added / tally.flangeBolts).toBeLessThan(20 * 9 * (12 + 11.25));
    } finally {
      s.dispose();
    }
  });
});

describe('case top and flush faces', () => {
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const userish = (): CaseConfig => ({
    ...DEFAULT_CONFIG, hp: 42, lip: 0, sideMargin: 2, cornerRadius: 0, build: 'print', print: { ...DEFAULT_CONFIG.print, corners: 'rounded' },
    rows: [{ id: newRowId(), format: '3U', angle: 25, gapBefore: 0, depth: 20 }, { id: newRowId(), format: '3U', angle: 78, gapBefore: 11, depth: 70 }],
  });

  it.each([['flat', 0], ['angle', 10], ['angle', -10]] as const)('gives a case with no lid a %s top (%s°)', (top, angle) => {
    for (const cfg of [preset('stepped6u'), preset('vertical6u'), preset('desk3u'), userish()]) {
      const d = buildDesign({ ...cfg, top, topAngle: angle });
      const caps = d.profile.case.walls.filter((w) => w.role === 'cap');
      const k = Math.tan((angle * Math.PI) / 180);
      // The last cap runs straight to the back at the chosen angle, and every row sits under it.
      const cap = caps[caps.length - 1];
      expect(cap.e[1] / cap.e[0]).toBeCloseTo(k, 6);
      const c = cap.origin[1] - k * cap.origin[0];
      for (const r of d.profile.rows) for (const p of r.rowBox) expect(p[1] - k * p[0]).toBeLessThanOrEqual(c + 1e-6);
    }
  });

  it('fills a gap between rows level with the panels, not standing proud', () => {
    for (const build of ['laser', 'print'] as const) {
      const d = buildDesign({ ...userish(), build });
      const CS = getManifold().CrossSection;
      const env = new CS([d.profile.case.envelope], 'NonZero');
      const filler = d.profile.case.walls.find((w) => w.role === 'filler')!;
      expect(new CS([wallSection(filler)], 'NonZero').subtract(env).area(), build).toBeLessThan(0.01);
    }
  });

  it.each(['desk3u', 'stepped6u', 'stepped9u', 'vertical6u', 'gap'])('%s: no wall corner pokes past a row face', (id) => {
    // With no side lip the side panel ends at the row faces, so a poking corner shows up outside it.
    const d = buildDesign({ ...(id === 'gap' ? userish() : preset(id)), lip: 0 });
    const CS = getManifold().CrossSection;
    const outline = new CS([d.profile.case.outline], 'NonZero');
    for (const w of d.profile.case.walls) {
      expect(new CS([wallSection(w)], 'NonZero').subtract(outline).area(), `${id} ${w.role}`).toBeLessThan(0.01);
    }
  });
});

describe('back panel and power', () => {
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const cut = (type: Cutout['type'], place: Cutout['place'], x = 40): Cutout => ({ id: `${type}-${place}-${x}`, type, place, x, w: 10, h: 10 });

  it('carries an old power inlet over as a cut-out', () => {
    expect(mergeConfig({ inlet: { type: 'round', diameter: 9, w: 28, h: 20, fromLeft: 33 } }).cutouts)
      .toMatchObject([{ type: 'dc', place: 'back', x: 33, w: 9 }]);
    expect(mergeConfig({ inlet: { type: 'rect', diameter: 8, w: 30, h: 22, fromLeft: 50 } }).cutouts).toMatchObject([{ type: 'rect', x: 50, w: 30, h: 22 }]);
    expect(mergeConfig({ inlet: { type: 'none', diameter: 8, w: 28, h: 20, fromLeft: 30 } }).cutouts).toEqual([]);
    expect('inlet' in mergeConfig({ inlet: { type: 'round' } })).toBe(false);
  });

  it('cuts an IEC inlet and its two screw holes in the back wall, with vents kept clear', () => {
    const base = preset('stepped6u');
    const plain = buildDesign({ ...base, cutouts: [], vents: true });
    const d = buildDesign({ ...base, cutouts: [cut('iec', 'back', 60)], vents: true });
    const holes = (x: typeof d) => x.flatParts.find((p) => p.name.startsWith('Back wall'))!.contours.length;
    // Three new holes, minus any vent slots that moved out of the way.
    expect(holes(d)).toBeLessThanOrEqual(holes(plain) + 3);
    expect(d.warnings.some((w) => w.text.includes('IEC'))).toBe(false);
    expect(d.bom.some((b) => b.item.startsWith('IEC C14'))).toBe(true);
    expect(buildDesign({ ...base, cutouts: [cut('iec', 'back', 10)] }).warnings.some((w) => w.text.includes('does not fit'))).toBe(true);
  });

  it('makes separate left and right side panels when only one has a cut-out', () => {
    for (const build of ['laser', 'print'] as const) {
      const d = buildDesign({ ...preset('stepped6u'), build, cutouts: [cut('midi', 'left')] });
      expect(d.warnings.some((w) => w.text.includes('No room')), build).toBe(false);
      if (build === 'laser') {
        const left = d.flatParts.find((p) => p.name === 'Side panel (left)')!;
        const right = d.flatParts.find((p) => p.name === 'Side panel (right)')!;
        expect([left.qty, right.qty]).toEqual([1, 1]);
        expect(left.contours.length - right.contours.length).toBe(3);
      } else {
        const bodies = d.solidParts.filter((p) => p.group === 'case');
        expect(new Set(bodies.map((p) => Math.round(p.volume))).size).toBeGreaterThan(1);
      }
    }
  });

  it('keeps a side connector off the PSU when the PSU sits against that side', () => {
    const psu = { enabled: true, preset: 'custom', w: 100, d: 60, h: 30 };
    for (const align of ['left', 'right'] as const) {
      const d = buildDesign({ ...preset('stepped6u'), psu: { ...psu, align }, cutouts: [cut('midi', 'left')] });
      const box = d.profile.psuBox!;
      // The 16 mm DIN hole: over the PSU space only when the PSU is at the other side.
      const hole = d.sides.case.filter((c) => c.length > 20 && bounds(c).w > 15 && bounds(c).w < 17);
      const over = hole.some((c) => c.some(([x, y]) => x > box[0][0] - 1 && y < box[1][1] + 1));
      expect(over, align).toBe(align === 'right');
    }
  });

  it('places the PSU space at the left, centre or right', () => {
    const psu = { enabled: true, preset: 'custom', w: 100, d: 60, h: 30 };
    const z = (align: 'left' | 'centre' | 'right') => buildDesign({ ...DEFAULT_CONFIG, psu: { ...psu, align } }).preview.find((p) => p.id === 'psu-0')!.matrix[14];
    const W = buildDesign(DEFAULT_CONFIG).stats.internalWidth;
    expect(z('left')).toBeLessThan(10);
    expect(z('centre')).toBeCloseTo((W - 100) / 2, 3);
    expect(z('right')).toBeCloseTo(W - 104, 3);
  });

  it('slides a printed across-width cut off a back-wall connector', () => {
    const base = { ...preset('stepped6u'), build: 'print' as const };
    const W = buildDesign(base).stats.internalWidth;
    const d = buildDesign({ ...base, cutouts: [cut('iec', 'back', W / 2)] });
    for (const p of d.preview.filter((x) => x.id.startsWith('case-piece-'))) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 2; i < p.mesh.positions.length; i += 3) { lo = Math.min(lo, p.mesh.positions[i]); hi = Math.max(hi, p.mesh.positions[i]); }
      // No section ends inside the inlet (27.4 wide, screws at ±20).
      for (const z of [lo, hi]) if (z > 1 && z < W - 1) expect(Math.abs(z - W / 2), `${p.id} ends at ${z}`).toBeGreaterThan(21);
    }
  });
});

describe('power supply and bus boards', () => {
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const withPower = (id: string, psu: Partial<CaseConfig['psu']>, bus: Partial<CaseConfig['bus']>): CaseConfig => {
    const base = preset(id);
    return { ...base, psu: { ...base.psu, ...psu }, bus: { ...base.bus, ...bus } };
  };
  const xs = (b: number[][]) => [Math.min(...b.map((p) => p[0])), Math.max(...b.map((p) => p[0]))];
  const ys = (b: number[][]) => [Math.min(...b.map((p) => p[1])), Math.max(...b.map((p) => p[1]))];

  it('moves an old bus-board PSU setting over to the bus boards', () => {
    const cfg = mergeConfig({ psu: { enabled: true, preset: 'doepfer-bus', w: 391, d: 42, h: 20 } });
    expect(cfg.psu.enabled).toBe(false);
    expect(cfg.bus).toMatchObject({ kind: 'one', preset: 'doepfer-bus', d: 42, h: 30 });
    expect(mergeConfig({ psu: { enabled: true, preset: 'meanwell', w: 125, d: 50, h: 32 } }).bus.kind).toBe('none');
  });

  it('puts the power supply on the floor at the back or front, or against the back wall', () => {
    for (const place of ['floorBack', 'floorFront', 'backWall'] as const) {
      // Enough space below that the front row's modules clear a 30 mm supply.
      const d = buildDesign({ ...withPower('stepped6u', { enabled: true, place, d: 50, h: 30 }, { kind: 'none' }), bottomClearance: 45 });
      const box = d.profile.psuBox!;
      const env = bounds(d.profile.case.envelope);
      if (place === 'floorFront') expect(xs(box)[0]).toBeCloseTo(env.minX, 3);
      if (place === 'floorBack') expect(xs(box)[1]).toBeCloseTo(env.maxX, 3);
      if (place === 'backWall') {
        // Standing on edge against the back wall: 30 mm off it, 50 mm up it.
        expect(xs(box)[1]).toBeCloseTo(env.maxX, 3);
        expect(xs(box)[1] - xs(box)[0]).toBeCloseTo(30, 3);
        expect(ys(box)[1] - ys(box)[0]).toBeCloseTo(50, 3);
      }
      if (place !== 'backWall') expect(ys(box)[0]).toBeCloseTo(d.profile.floorY, 3);
      expect(d.warnings.some((w) => w.text.includes('PSU')), place).toBe(false);
    }
  });

  it('fits a bus board behind each row by making the case deeper', () => {
    const plain = buildDesign(preset('stepped6u'));
    const d = buildDesign(withPower('stepped6u', { enabled: false }, { kind: 'perRow', place: 'behind', h: 30 }));
    const boards = d.profile.power.filter((p) => p.kind === 'bus');
    expect(boards.length).toBe(2);
    expect(d.warnings).toEqual([]);
    expect(d.stats.depth).toBeGreaterThan(plain.stats.depth);
    expect(d.bom.find((b) => b.item.startsWith('Doepfer A-100 Bus'))!.qty).toBe(2);
  });

  it('slides a shared floor bus board clear of the power supply', () => {
    const d = buildDesign(withPower('stepped6u', { enabled: true, place: 'floorBack' }, { kind: 'one', place: 'floor' }));
    const [psu, bus] = [d.profile.power.find((p) => p.kind === 'psu')!, d.profile.power.find((p) => p.kind === 'bus')!];
    expect(polygonsOverlap(psu.box, bus.box)).toBe(false);
  });

  it('says how much more space below a floor board needs', () => {
    const d = buildDesign(withPower('desk3u', { enabled: false }, { kind: 'one', place: 'floor', h: 30 }));
    const warning = d.warnings.find((w) => w.text.includes('bus board'))!;
    const more = Number(/about (\d+) mm more/.exec(warning.text)![1]);
    const fixed = buildDesign({ ...withPower('desk3u', { enabled: false }, { kind: 'one', place: 'floor', h: 30 }), bottomClearance: preset('desk3u').bottomClearance + more });
    expect(fixed.warnings.some((w) => w.text.includes('bus board'))).toBe(false);
  });
});

describe('one-click fixes', () => {
  const D = DEFAULT_CONFIG;
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const cut = (type: Cutout['type'], place: Cutout['place'], x: number, w = 10, h = 10): Cutout => ({ id: `${type}-${place}-${x}`, type, place, x, w, h });
  const cases: [string, CaseConfig, string, RegExp][] = [
    ['rows that collide', { ...D, rows: [{ id: 'a', format: '3U', angle: 60, gapBefore: 0 }, { id: 'b', format: '3U', angle: 10, gapBefore: 0 }] }, 'collide', /gap before row 2/],
    // Deep modules reach the back corner (the wrap's ends bulge outwards past the rows instead).
    ['modules in a rounded corner', { ...preset('skiff3u'), moduleDepth: 100, bottomClearance: 0, bendRadius: 60, laser: { ...D.laser, corners: 'hinge' } }, 'rounded corner', /space below|bend radius/],
    ['a PSU in the modules', { ...preset('skiff3u'), bottomClearance: 0, psu: { ...D.psu, enabled: true, preset: 'custom', w: 100, d: 80, h: 40 } }, 'PSU space overlaps', /mm space below/],
    ['a floor bus board in the modules', { ...preset('desk3u'), bus: { ...D.bus, kind: 'one', place: 'floor', h: 30 } }, 'runs into the modules', /mm space below/],
    ['a bus board on the PSU', { ...preset('stepped6u'), bottomClearance: 60, psu: { ...D.psu, enabled: true, place: 'floorBack', d: 150 }, bus: { ...D.bus, kind: 'one', place: 'floor', d: 150 } }, 'overlaps the PSU', /bus board|PSU/],
    ['a PSU wider than the case', { ...preset('skiff3u'), hp: 42, bottomClearance: 40, psu: { ...D.psu, enabled: true, w: 300 } }, 'PSU is wider', /Widen the case to \d+ HP/],
    ['a bus board longer than the case', { ...preset('skiff3u'), hp: 42, bottomClearance: 40, bus: { ...D.bus, kind: 'one' } }, 'longer than the case', /Widen the case to \d+ HP/],
    ['hinges in acrylic', { ...D, laser: { ...D.laser, corners: 'hinge', material: 'acrylic3' } }, 'plywood', /birch plywood 3 mm/],
    ['a tight bend', { ...preset('stepped6u'), bendRadius: 8, laser: { ...D.laser, corners: 'hinge' } }, 'bend is tight', /15 mm bend radius/],
    ['a bend short walls hold tight', { ...preset('intellijel4u'), top: 'rows', lid: { ...D.lid, enabled: true }, laser: { ...D.laser, corners: 'hinge' } }, 'bend is tight', /finger corners/],
    ['a thin flat lid top', { ...D, lid: { ...D.lid, enabled: true }, top: 'flat' }, 'bow', /6 mm/],
    ['long printed rails', { ...D, rail: 'printed', hp: 126, supports: 0 }, 'sag', /aluminium rails/],
    ['a cut-out off the end of the back wall', { ...preset('stepped6u'), cutouts: [cut('iec', 'back', 10)] }, 'does not fit', /Move the IEC .* mm from the left/],
    ['two cut-outs on top of each other', { ...preset('stepped6u'), cutouts: [cut('dc', 'back', 60), cut('midi', 'back', 65)] }, 'runs into another', /Move the MIDI/],
    ['hinges split by a seam', { ...preset('stepped6u'), laser: { ...D.laser, corners: 'hinge' } }, 'seam runs through', /finger corners/],
    ['a hand-hold too big', { ...preset('stepped6u'), handles: { ...D.handles, style: 'cutout', placement: 'case', width: 200, height: 60 } }, 'hand-hold', /Make the hand-holds \d+ × \d+ mm/],
    ['handle holes too far apart', { ...preset('skiff3u'), handles: { ...D.handles, style: 'boltOn', placement: 'case', boltSpacing: 300 } }, 'handle holes', /mm hole spacing/],
    ['a side connector with no room', { ...preset('desk3u'), bottomClearance: 40, psu: { ...D.psu, enabled: true, align: 'left' }, cutouts: [cut('rect', 'left', 40, 120, 30)] }, 'No room for the rectangular', /right side panel/],
  ];

  it.each(cases)('fixes %s', (_name, cfg, match, label) => {
    const before = buildDesign(cfg);
    const w = before.warnings.find((x) => x.text.includes(match))!;
    expect(w, match).toBeDefined();
    expect(w.fix?.label).toMatch(label);
    const after = buildDesign(applyPatch(cfg, w.fix!.patch));
    expect(after.warnings.some((x) => x.text.includes(match)), w.fix!.label).toBe(false);
    expect(after.warnings.length).toBeLessThan(before.warnings.length);
  });

  it('falls back to bolt-on handles and the back wall on a shallow flat tray', () => {
    // A flat 3U tray 40 mm deep: no room for a hand-hold or a connector on its small side panels.
    const cfg: CaseConfig = {
      ...D, hp: 84, rows: [{ id: 'a', format: '3U', angle: 0, gapBefore: 0 }], moduleDepth: 40, bottomClearance: 0, lip: 0, sideMargin: 2,
      cutouts: [cut('rect', 'right', 30, 28, 20)], handles: { ...D.handles, style: 'cutout', placement: 'case', width: 90, height: 28 },
    };
    const d = buildDesign(cfg);
    const fixes = d.warnings.map((w) => w.fix?.label);
    expect(fixes).toEqual([expect.stringMatching(/Use bolt-on handles, \d+ mm apart/), expect.stringMatching(/to the back wall/)]);
    const fixed = d.warnings.reduce((c, w) => applyPatch(c, w.fix!.patch), cfg);
    expect(buildDesign(fixed).warnings).toEqual([]);
  });

  it('makes the case taller for a cut-out too tall for the back wall', () => {
    const cfg = { ...preset('skiff3u'), cutouts: [cut('rect', 'back', 100, 40, 80)] };
    const w = buildDesign(cfg).warnings.find((x) => x.text.includes('does not fit'))!;
    expect(w.fix?.label).toMatch(/mm space below/);
    expect(buildDesign(applyPatch(cfg, w.fix!.patch)).warnings).toEqual([]);
  });

  it('suggests an external PSU when nothing else makes room for it', () => {
    const cfg = { ...preset('skiff3u'), psu: { ...D.psu, enabled: true, preset: 'custom', w: 100, d: 400, h: 30 } };
    const w = buildDesign(cfg).warnings.find((x) => x.text.includes('PSU'))!;
    expect(w.fix?.label).toBe('Use an external PSU instead');
  });

  it('merges settings groups and replaces lists', () => {
    const c = applyPatch(D, { laser: { corners: 'finger' }, rows: [] });
    expect(c.laser).toEqual({ ...D.laser, corners: 'finger' });
    expect(c.rows).toEqual([]);
    expect(D.laser.corners).not.toBe('finger');
  });
});

describe('colours', () => {
  const laser = (change: Partial<CaseConfig['laser']>, colour: Partial<CaseConfig['colour']> = {}): CaseConfig =>
    ({ ...DEFAULT_CONFIG, laser: { ...DEFAULT_CONFIG.laser, ...change }, colour: { ...DEFAULT_CONFIG.colour, ...colour } });

  it('picks the palette from the material', () => {
    expect(colourKind(laser({ material: 'ply6' }))).toBe('wood');
    expect(colourKind(laser({ material: 'mdf3' }))).toBe('wood');
    expect(colourKind(laser({ material: 'acrylic5' }))).toBe('acrylic');
    expect(colourKind(laser({ material: 'custom', look: 'acrylic' }))).toBe('acrylic');
    expect(colourKind({ ...DEFAULT_CONFIG, build: 'print' })).toBe('print');
    expect(baseSwatch(laser({ material: 'acrylic3' }, { acrylic: 'clear' })).opacity).toBeLessThan(1);
    expect(baseSwatch(laser({ material: 'acrylic3' }, { acrylic: '#123456' })).hex).toBe('#123456');
  });

  it('carries an old acrylic colour setting over', () => {
    const cfg = mergeConfig({ laser: { material: 'acrylic3', acrylic: 'smoke' } });
    expect(cfg.colour.acrylic).toBe('smoke');
    expect('acrylic' in cfg.laser).toBe(false);
  });

  it('paints one panel, carries colours that exist across materials, and clears when painted back', () => {
    let cfg = laser({ material: 'acrylic3' });
    cfg = paintPanel(cfg, 'case:side-left', 'red');
    expect(swatchOf(cfg, 'case:side-left').label).toBe('Red');
    expect(swatchOf(cfg, 'case:side-right').label).toBe('Black');
    // Red exists as a filament too; frosted does not, so it falls back to the case colour.
    expect(swatchOf({ ...cfg, build: 'print' }, 'case:side-left').label).toBe('Red');
    expect(swatchOf({ ...paintPanel(cfg, 'case:side-left', 'frosted'), build: 'print' }, 'case:side-left').label).toBe('Grey');
    expect(paintPanel(cfg, 'case:side-left', 'black').colour.panels).toEqual({});
    expect(paintLabel('lid:Front wall')).toBe('Lid front wall');
    expect(paintLabel('case:body-2')).toBe('Case body 3');
  });

  it('names every panel in the preview and the cut parts, one name per copy', () => {
    const d = buildDesign(laser({ material: 'mdf6', thickness: 6 }));
    // Everything in the case group but the bought screws.
    const panels = d.preview.filter((p) => p.group === 'case' && !p.finish);
    expect(panels.length).toBeGreaterThan(0);
    for (const p of panels) {
      expect(p.paint, p.name).toMatch(/^case:/);
      expect(p.sheet, p.name).toBe(6);
    }
    for (const p of d.flatParts) expect(p.paints.length, p.name).toBe(p.qty);
    expect(d.preview.filter((p) => p.name.startsWith('Side panel')).map((p) => p.paint).sort()).toEqual(['case:side-left', 'case:side-right']);
    const print = buildDesign({ ...DEFAULT_CONFIG, build: 'print', rail: 'printed' });
    expect(print.solidParts.every((p) => p.paint)).toBe(true);
  });

  it('cuts each acrylic colour on its own sheets and buys them separately', () => {
    const one = buildDesign(laser({ material: 'acrylic3' }));
    expect(one.sheets.every((sh) => sh.colour === 'Black')).toBe(true);
    const two = buildDesign(paintPanel(paintPanel(laser({ material: 'acrylic3' }), 'case:side-left', 'clear'), 'case:side-right', 'clear'));
    const clear = two.sheets.filter((sh) => sh.colour === 'Clear');
    expect(clear.length).toBeGreaterThan(0);
    expect(clear.flatMap((sh) => sh.placements.map((p) => p.part.name)).every((n) => n.startsWith('Side panel'))).toBe(true);
    expect(two.sheets.map((sh) => sh.index)).toEqual(two.sheets.map((_, i) => i + 1));
    const lines = two.bom.filter((b) => b.item.includes('acrylic sheet'));
    expect(lines.map((b) => b.item)).toEqual([expect.stringContaining('black acrylic'), expect.stringContaining('clear acrylic')]);
    expect(lines.reduce((a, b) => a + (b.qty ?? 0), 0)).toBe(two.sheets.length);
    // The cut files themselves don't change.
    expect(two.flatParts.map((p) => p.contours)).toEqual(one.flatParts.map((p) => p.contours));
  });

  it('splits filament by colour and lists wood paint', () => {
    const cfg = paintPanel({ ...DEFAULT_CONFIG, build: 'print', rail: 'printed' }, 'rails', 'orange');
    const lines = buildDesign(cfg).bom.filter((b) => b.item.includes('filament,'));
    expect(lines.map((b) => b.item)).toEqual([expect.stringContaining('grey'), expect.stringContaining('orange')]);
    for (const b of lines) expect(b.note).toMatch(/About \d+ g/);
    const painted = buildDesign(laser({}, { wood: 'walnut' }));
    expect(painted.bom.some((b) => b.item.includes('Walnut stain'))).toBe(true);
    expect(buildDesign(laser({})).bom.some((b) => /stain|paint/.test(b.item))).toBe(false);
  });
});

describe('hardware in the preview', () => {
  const preset = (id: string) => presets.find(([p]) => p === id)![1];
  const within = (d: ReturnType<typeof buildDesign>, prefix: string) => {
    // Every point of the parts, in the side profile: they must stay inside the space they were given.
    const pts = d.preview.filter((p) => p.id.startsWith(prefix)).flatMap((p) => {
      const m = new THREE.Matrix4().fromArray(p.matrix);
      const v = new THREE.Vector3();
      const out: number[][] = [];
      for (let i = 0; i < p.mesh.positions.length; i += 3) {
        v.set(p.mesh.positions[i], p.mesh.positions[i + 1], p.mesh.positions[i + 2]).applyMatrix4(m);
        out.push([v.x, v.y, v.z]);
      }
      return out;
    });
    return pts;
  };

  it('models each power supply and bus board inside its own space', () => {
    for (const psuPreset of ['meanwell', 'rt65b', 'tps80', 'custom']) {
      for (const place of ['floorBack', 'backWall'] as const) {
        const cfg: CaseConfig = { ...preset('stepped6u'), bottomClearance: 60, psu: { ...DEFAULT_CONFIG.psu, enabled: true, preset: psuPreset, place, w: 120, d: 60, h: 30 },
          bus: { ...DEFAULT_CONFIG.bus, kind: 'perRow', place: 'behind' } };
        const d = buildDesign(cfg);
        for (const p of d.profile.power) {
          const b = bounds(p.box);
          const pts = within(d, p.kind === 'psu' ? 'psu-' : `bus-${d.profile.power.indexOf(p)}-`);
          expect(pts.length, `${psuPreset} ${place} ${p.name}`).toBeGreaterThan(0);
          // A label sits a hair proud of the top, and a lead out of the end, so allow a few millimetres.
          for (const [x, y, z] of pts) {
            expect(x, p.name).toBeGreaterThan(b.minX - 0.5);
            expect(x, p.name).toBeLessThan(b.maxX + 0.5);
            expect(y, p.name).toBeGreaterThan(b.minY - 0.5);
            expect(y, p.name).toBeLessThan(b.maxY + 0.5);
            expect(z, p.name).toBeGreaterThan(p.z[0] - 0.5);
            expect(z, p.name).toBeLessThan(p.z[1] + 7);
          }
        }
      }
    }
  });

  it('keeps each rail model inside the rail envelope the checks use', () => {
    for (const rail of ['vector', 'zrail', 'printed'] as const) {
      const d = buildDesign({ ...preset('stepped6u'), rail });
      const r = d.profile.rows[0].rails[0];
      const b = bounds(r.section);
      const pts = within(d, 'rail-0-0-');
      expect(pts.length).toBeGreaterThan(0);
      for (const [x, y] of pts) {
        expect(x, rail).toBeGreaterThan(b.minX - 0.01);
        expect(x, rail).toBeLessThan(b.maxX + 0.01);
        expect(y, rail).toBeGreaterThan(b.minY - 0.01);
        expect(y, rail).toBeLessThan(b.maxY + 0.01);
      }
    }
  });

  it('puts a screw head on the outside of each side panel for every rail end', () => {
    const d = buildDesign(preset('stepped6u'));
    const ts = DEFAULT_CONFIG.laser.thickness;
    const W = d.stats.internalWidth;
    const zs = (id: string) => within(d, id).map((p) => p[2]);
    expect(Math.max(...zs('rail-screws-l'))).toBeCloseTo(-ts, 3);
    expect(Math.min(...zs('rail-screws-r'))).toBeCloseTo(W + ts, 3);
  });
});

describe('print seams across the profile', () => {
  const deep = (joint: CaseConfig['print']['joint']): CaseConfig => ({
    ...structuredClone(DEFAULT_CONFIG), hp: 42, moduleDepth: 40, bottomClearance: 0, lip: 0, sideMargin: 2, cornerRadius: 0,
    rows: [{ id: 'a', format: '3U', angle: 5, gapBefore: 0 }, { id: 'b', format: '3U', angle: 55, gapBefore: 0 }],
    rail: 'printed', printedRailStyle: 'tapped', top: 'angle', topAngle: 10, build: 'print',
    print: { ...DEFAULT_CONFIG.print, wall: 4, side: 5, joint },
  });
  const xs = (d: ReturnType<typeof buildDesign>) => d.preview.filter((p) => p.name.startsWith('Case body')).map((p) => {
    const pts = Array.from({ length: p.mesh.positions.length / 3 }, (_, i) => [p.mesh.positions[i * 3], p.mesh.positions[i * 3 + 1]] as [number, number]);
    const b = bounds(pts);
    return [b.minX, b.maxX];
  });

  it.each([
    ['finger', 'fingers across each wall'],
    ['tongue', 'a tongue running up each wall'],
    ['flange', 'bolted lugs inside the walls'],
    ['inserts', 'heat-set inserts'],
  ] as const)('joins them with the chosen joint (%s), not just pins', (joint, words) => {
    const d = buildDesign(deep(joint));
    const bodies = d.solidParts.filter((p) => p.name.startsWith('Case body'));
    expect(bodies).toHaveLength(4);
    expect(bodies.every((p) => p.fits)).toBe(true);
    expect(d.notes.find((n) => n.includes('front-to-back'))).toContain(words);
    if (joint === 'finger' || joint === 'tongue') {
      // The front sections reach past the seam into the back ones.
      const x = xs(d);
      expect(x.some(([a0, a1]) => x.some(([b0, b1]) => a0 < b0 && a1 > b0 + 3 && a1 < b1))).toBe(true);
    }
  });

  it.each(['finger', 'tongue', 'flange', 'inserts'] as const)('interlocks the side panels across the seam too (%s)', (joint) => {
    const d = buildDesign(deep(joint));
    const pieces = d.preview.filter((p) => p.name.startsWith('Case body')).map((p) => {
      const pts: [number, number, number][] = [];
      for (let i = 0; i < p.mesh.positions.length; i += 3) pts.push([p.mesh.positions[i], p.mesh.positions[i + 1], p.mesh.positions[i + 2]]);
      return pts;
    });
    // The back section starts at the seam; the front one's side panel (z below 0) reaches well past it.
    const seam = Math.min(...pieces[1].map((q) => q[0]));
    const reach = Math.max(...pieces[0].filter((q) => q[2] < -1).map((q) => q[0]));
    expect(reach - seam).toBeGreaterThan(6);
    expect(d.notes.find((n) => n.includes('front-to-back'))).toContain('fingers in the plane of each side panel');
  });

  it('counts the lugs\' bolts and screws', () => {
    const plain = buildDesign({ ...deep('flange'), hp: 42 }).bom.find((b) => b.item.startsWith('M3 × 16 mm bolt'))?.qty ?? 0;
    const across = buildDesign({ ...deep('flange'), print: { ...deep('flange').print, bedY: 300, bedX: 300 } }).bom.find((b) => b.item.startsWith('M3 × 16 mm bolt'))?.qty ?? 0;
    expect(plain).toBeGreaterThan(across);
  });

  it('keeps pins alone for the pins joint', () => {
    expect(buildDesign(deep('pins')).notes.find((n) => n.includes('front-to-back'))).toContain('filament pins');
  });
});

describe('flush side panels', () => {
  it('lets a printed body have no side margin, with the walls flush to the side panels', async () => {
    const { computeProfile } = await import('./profile');
    const { wallBand } = await import('./panels');
    const { Scope, polygon } = await import('./manifold');
    const cfg: CaseConfig = { ...structuredClone(DEFAULT_CONFIG), build: 'print', sideMargin: 0, cornerRadius: 0, lip: 0 };
    const p = computeProfile(cfg, cfg.print.wall, { margin: 0, cornerFingers: false, bendRadius: 0 });
    const s = new Scope();
    const outline = polygon(s, p.case.outline);
    const box = s.keep(wallBand(s, p.case).add(polygon(s, p.case.envelope)));
    // Nothing of the side panel stands past the walls (only slivers where a wall's square end is
    // trimmed short of a sloping face, filled flush to the face; a 2 mm lip would be over 1000 mm²),
    // and no wall pokes past the side panel.
    expect(s.keep(outline.subtract(box)).area()).toBeLessThan(20);
    expect(s.keep(box.subtract(outline)).area()).toBeLessThan(0.5);
    s.dispose();
    const flush = buildDesign(cfg);
    const lipped = buildDesign({ ...cfg, sideMargin: 2 });
    expect(flush.warnings).toEqual([]);
    expect(flush.stats.depth).toBeCloseTo(lipped.stats.depth - 4, 0);
  });

  it('keeps a laser case at least 2 mm round the walls', () => {
    const cfg: CaseConfig = { ...structuredClone(DEFAULT_CONFIG), build: 'laser', sideMargin: 0 };
    expect(buildDesign(cfg).stats.depth).toBeCloseTo(buildDesign({ ...cfg, sideMargin: 2 }).stats.depth, 1);
  });
});

describe('lighter prints', () => {
  const deep = (): CaseConfig => ({
    ...structuredClone(DEFAULT_CONFIG), hp: 42, moduleDepth: 45, bottomClearance: 8, lip: 0, sideMargin: 0, cornerRadius: 0, top: 'rows',
    rows: [{ id: 'a', format: '3U', angle: 18, gapBefore: 0 }, { id: 'b', format: '3U', angle: 62, gapBefore: 0 }],
    rail: 'printed', printedRailStyle: 'tapped', build: 'print', cutouts: [{ id: 'dc', type: 'dc', place: 'back', x: 30, w: 8, h: 8 }],
    print: { ...DEFAULT_CONFIG.print, wall: 2.7, side: 3, joint: 'finger' },
  });

  it('windows the floor and back: less plastic, the same parts, a note', () => {
    const plain = buildDesign(deep());
    const lit = buildDesign({ ...deep(), print: { ...deep().print, windows: true } });
    const vol = (d: ReturnType<typeof buildDesign>) => d.solidParts.filter((p) => p.group !== 'rail').reduce((a, p) => a + p.volume, 0);
    expect(vol(lit)).toBeLessThan(vol(plain) * 0.95);
    expect(lit.solidParts.map((p) => p.name)).toEqual(plain.solidParts.map((p) => p.name));
    expect(lit.solidParts.every((p) => p.fits)).toBe(true);
    expect(lit.warnings).toEqual([]);
    expect(lit.notes.some((n) => n.startsWith('Windows in the floor and back'))).toBe(true);
    // The fingers at the seam are all there: the body sections are the same height either way.
    expect(lit.solidParts.map((p) => p.size[2].toFixed(1))).toEqual(plain.solidParts.map((p) => p.size[2].toFixed(1)));
  });

  it('keeps windows out of the way of the back connectors', async () => {
    const { wallWindows } = await import('./windows');
    const { computeProfile } = await import('./profile');
    const { Scope } = await import('./manifold');
    const cfg = deep();
    const p = computeProfile(cfg, 2.7, { margin: 0, cornerFingers: false, bendRadius: 0 });
    const back = p.case.walls.find((w) => w.role === 'back')!;
    const s = new Scope();
    const spec = { shape: 'diamond' as const, size: 52, bar: 6 };
    const all = wallWindows(s, back, p.internalWidth, spec, [])!;
    const kept = wallWindows(s, back, p.internalWidth, spec, [], [], [[0, 60, 0, back.length]])!;
    expect(kept.cutter.volume()).toBeLessThan(all.cutter.volume());
    // Nothing of the kept windows in the first 60 mm across the width.
    expect(kept.cutter.boundingBox().min[2]).toBeGreaterThanOrEqual(60 - 1e-6);
    s.dispose();
  });

  it('makes printed rails only as deep as their span needs', async () => {
    const { railSpec } = await import('../model/specs');
    expect(railSpec({ rail: 'printed', hp: 42, printedRailStyle: 'tapped' }).height).toBe(14);
    expect(railSpec({ rail: 'printed', hp: 42, printedRailStyle: 'nuts' }).height).toBe(15);
    expect(railSpec({ rail: 'printed', hp: 84, printedRailStyle: 'tapped' }).height).toBe(20);
    expect(railSpec({ rail: 'printed', hp: 168, printedRailStyle: 'tapped' }).height).toBe(20);
    // Never sags more than a 20 mm rail at 84 HP: sag goes with span⁴ / depth³.
    for (let hp = 10; hp <= 84; hp += 2) {
      const h = railSpec({ rail: 'printed', hp, printedRailStyle: 'tapped' }).height;
      expect((hp / 84) ** 4 / (h / 20) ** 3, `${hp} HP`).toBeLessThanOrEqual(1.0001);
    }
  });

  it.each(['tapped', 'nuts'] as const)('keeps a shallow rail solid round its end inserts (%s)', async (style) => {
    const { printedRailSegments } = await import('./print');
    const { railSpec } = await import('../model/specs');
    const { Scope } = await import('./manifold');
    const cfg = { ...deep(), printedRailStyle: style };
    const s = new Scope();
    const [seg] = printedRailSegments(s, cfg, cfg.hp * HP_MM + cfg.widthClearance);
    const h = railSpec(cfg).height;
    const b = seg.boundingBox();
    expect(b.max[2] - b.min[2]).toBeCloseTo(h, 3);
    // The underside is whole: no insert pocket breaks through it.
    const W = b.max[0] - b.min[0];
    expect(seg.slice(0.3).area()).toBeCloseTo(W * 10, 0);
    s.dispose();
  });
});

describe('windows', () => {
  const deep = (windows: CaseConfig['print']['windows']): CaseConfig => ({
    ...structuredClone(DEFAULT_CONFIG), hp: 42, moduleDepth: 45, bottomClearance: 8, lip: 0, sideMargin: 0, cornerRadius: 0, top: 'rows',
    rows: [{ id: 'a', format: '3U', angle: 18, gapBefore: 0 }, { id: 'b', format: '3U', angle: 62, gapBefore: 0 }],
    rail: 'printed', printedRailStyle: 'tapped', build: 'print', handles: { ...DEFAULT_CONFIG.handles, style: 'cutout' },
    print: { ...DEFAULT_CONFIG.print, wall: 2.7, side: 3, joint: 'finger', windows },
  });
  const body = (d: ReturnType<typeof buildDesign>) => d.solidParts.filter((p) => p.group !== 'rail').reduce((a, p) => a + p.volume, 0);

  it('opens older designs with windows on as the balanced preset', async () => {
    const { windowSpecs, WINDOW_PRESETS } = await import('./windows');
    expect(windowSpecs({ build: 'print', print: { ...DEFAULT_CONFIG.print, windows: true } })).toEqual(WINDOW_PRESETS[1].specs);
    expect(windowSpecs({ build: 'print', print: { ...DEFAULT_CONFIG.print, windows: false } })).toEqual({});
    // Shapes an upright panel can't print are ignored there.
    expect(windowSpecs({ build: 'print', print: { ...DEFAULT_CONFIG.print, windows: { back: { shape: 'circle', size: 20, bar: 5 } } } })).toEqual({});
  });

  it('puts windows in every panel with the lightest preset, each one lighter', async () => {
    const { WINDOW_PRESETS } = await import('./windows');
    const none = buildDesign(deep({}));
    const balanced = buildDesign(deep(WINDOW_PRESETS[1].specs));
    const lightest = buildDesign(deep(WINDOW_PRESETS[2].specs));
    expect(body(balanced)).toBeLessThan(body(none));
    expect(body(lightest)).toBeLessThan(body(balanced));
    expect(lightest.notes.some((n) => n.startsWith('No room'))).toBe(false);
    expect(lightest.notes.find((n) => n.startsWith('Windows in'))).toContain('front, top, left side and right side');
    for (const d of [balanced, lightest]) {
      expect(d.warnings).toEqual([]);
      expect(d.solidParts.every((p) => p.fits)).toBe(true);
    }
  });

  it.each([
    ['diamond', 'hex'], ['slot', 'circle'], ['diamond', 'slot'], ['slot', 'diamond'],
  ] as const)('builds %s walls with %s sides, every part whole', (wall, side) => {
    const w = { shape: wall, size: wall === 'slot' ? 10 : 30, bar: 6 };
    const sd = { shape: side, size: side === 'slot' ? 12 : 26, bar: 6 };
    const d = buildDesign(deep({ floor: w, back: w, front: { ...w, shape: 'slot', size: 10 }, cap: { ...w, shape: 'slot', size: 10 }, left: sd, right: sd }));
    expect(body(d)).toBeLessThan(body(buildDesign(deep({}))));
    expect(d.warnings).toEqual([]);
    expect(d.solidParts.map((p) => p.name)).toEqual(['Case body 1 of 2', 'Case body 2 of 2', 'Rail']);
  });

  it.each([
    ['diamond', 50, 4, 5], ['slot', 20, 4, 5], ['hex', 40, 4, 4],
  ] as const)('wants stiffer bars between big %s windows (%i mm, %i mm bars)', async (shape, size, bar, want) => {
    const { applyPatch } = await import('../model/config');
    const panel = shape === 'hex' ? 'left' : 'back';
    const cfg = deep({ [panel]: { shape, size, bar } });
    const w = buildDesign(cfg).warnings.find((x) => x.key === `windows:bars:${panel}`);
    if (want <= bar) {
      expect(w).toBeUndefined();
      return;
    }
    expect(w?.fix?.label).toBe(`Use ${want} mm bars`);
    expect(buildDesign(applyPatch(cfg, w!.fix!.patch)).warnings.filter((x) => x.key.startsWith('windows:'))).toEqual([]);
  });

  it('gives upright panels only shapes that print without support (no edge flatter than 45°)', async () => {
    const { windowShape } = await import('./windows');
    for (const shape of ['diamond', 'slot'] as const) {
      const c = windowShape(shape, 0, 0, 20);
      c.forEach((p, i) => {
        const q = c[(i + 1) % c.length];
        // y is up as the panel prints.
        const dx = Math.abs(q[0] - p[0]), dy = Math.abs(q[1] - p[1]);
        expect(dy + 1e-9, `${shape} edge ${i}`).toBeGreaterThanOrEqual(dx);
      });
    }
  });
});

describe('laser windows', () => {
  const laser = (windows: CaseConfig['laser']['windows'], extra: Partial<CaseConfig> = {}): CaseConfig =>
    ({ ...structuredClone(DEFAULT_CONFIG), ...extra, build: 'laser', laser: { ...DEFAULT_CONFIG.laser, ...(extra.laser ?? {}), windows } });
  const area = (d: ReturnType<typeof buildDesign>) => d.flatParts.reduce((a, p) => a + p.qty * p.contours.reduce((b, c) => b + signedArea(c), 0), 0);

  it('offers every shape on every laser panel, and keeps print and laser windows apart', async () => {
    const { shapesFor, windowSpecs, WINDOW_PRESETS } = await import('./windows');
    for (const panel of ['floor', 'back', 'front', 'cap', 'left', 'right'] as const) expect(shapesFor('laser', panel)).toContain('circle');
    expect(shapesFor('print', 'back')).not.toContain('circle');
    const cfg = laser({ back: { shape: 'circle', size: 30, bar: 6 } });
    expect(windowSpecs(cfg)).toEqual({ back: { shape: 'circle', size: 30, bar: 6 } });
    expect(windowSpecs({ ...cfg, build: 'print', print: { ...cfg.print, windows: WINDOW_PRESETS[1].specs } })).toEqual(WINDOW_PRESETS[1].specs);
  });

  it.each(['balanced', 'lightest'] as const)('cuts the %s preset with less material and no warnings', async (id) => {
    const { WINDOW_PRESETS } = await import('./windows');
    const specs = WINDOW_PRESETS.find((x) => x.id === id)!.specs;
    const plain = buildDesign(laser({}));
    const lit = buildDesign(laser(specs));
    expect(area(lit)).toBeLessThan(area(plain) * 0.9);
    expect(lit.warnings).toEqual([]);
    expect(lit.notes.some((n) => n.startsWith('Windows in'))).toBe(true);
    expect(lit.sheets.every((sh) => !sh.oversize)).toBe(true);
  });

  it('makes the side panels two parts when their windows differ', () => {
    const same = buildDesign(laser({ left: { shape: 'hex', size: 26, bar: 5 }, right: { shape: 'hex', size: 26, bar: 5 } }));
    const differ = buildDesign(laser({ left: { shape: 'hex', size: 26, bar: 5 }, right: { shape: 'circle', size: 30, bar: 6 } }));
    expect(same.flatParts.filter((p) => p.name.startsWith('Side panel')).map((p) => p.qty)).toEqual([2]);
    expect(differ.flatParts.filter((p) => p.name.startsWith('Side panel')).map((p) => p.name)).toEqual(['Side panel (left)', 'Side panel (right)']);
  });

  it('keeps windows a border clear of seams, dovetails and edges on split panels', async () => {
    const { WINDOW_BORDER } = await import('./windows');
    const { polygonGap } = await import('./vec');
    const extra: Partial<CaseConfig> = { hp: 168, laser: { ...DEFAULT_CONFIG.laser, sheetW: 495, sheetH: 279 } };
    const plain = buildDesign(laser({}, extra));
    const lit = buildDesign(laser({ floor: { shape: 'diamond', size: 40, bar: 6 }, back: { shape: 'diamond', size: 40, bar: 6 } }, extra));
    const split = lit.flatParts.filter((p) => / of /.test(p.name) && /Floor|Back/.test(p.name));
    expect(split.length).toBeGreaterThan(2);
    let windows = 0;
    for (const part of split) {
      const before = plain.flatParts.find((p) => p.name === part.name)!;
      const holes = (c: [number, number][][]) => c.filter((q) => signedArea(q) < 0);
      const known = holes(before.contours).length;
      const outer = part.contours.filter((q) => signedArea(q) > 0);
      const added = holes(part.contours).length - known;
      expect(added).toBeGreaterThanOrEqual(0);
      windows += added;
      // Window holes are the diamonds: four corners. Each is a border clear of the outline (seams and dovetails included).
      for (const h of holes(part.contours).filter((q) => q.length === 4)) {
        for (const o of outer) expect(polygonGap(o, h)).toBeGreaterThanOrEqual(WINDOW_BORDER - 0.5);
      }
    }
    expect(windows).toBeGreaterThan(4);
  });
});

describe('living hinge wraps', () => {
  const hinge = (extra: Partial<CaseConfig> = {}): CaseConfig =>
    ({ ...structuredClone(DEFAULT_CONFIG), ...extra, build: 'laser', laser: { ...DEFAULT_CONFIG.laser, ...(extra.laser ?? {}), corners: 'hinge' } });

  // The default case with each top, a stepped case, and a tall tiered one with a steep back row.
  const ends: [string, CaseConfig][] = [
    ['default, top follows rows', hinge({ top: 'rows' })],
    ['default, flat top', hinge({ top: 'flat' })],
    ['84 HP stepped', hinge({ hp: 84, lip: 0, sideMargin: 2, cornerRadius: 0, top: 'flat',
      rows: [{ id: 'a', format: '3U', angle: 10, gapBefore: 0 }, { id: 'b', format: '3U', angle: 40, gapBefore: 0 }] })],
    ['62 HP tiered', hinge({ hp: 62, lip: 0, sideMargin: 2, cornerRadius: 0, top: 'flat',
      rows: [{ id: 'a', format: '3U', angle: 5, gapBefore: 0 }, { id: 'b', format: '3U', angle: 69, gapBefore: 17 }] })],
    // A 7 mm top behind the row and a 14 mm front: too short to hold, so the wrap finishes at the wall before.
    ['desk 3U, flat top', hinge({ ...LAYOUT_PRESETS.find((q) => q.id === 'desk3u')!.apply(structuredClone(DEFAULT_CONFIG)), top: 'flat' })],
    ['vertical 6U', hinge(LAYOUT_PRESETS.find((q) => q.id === 'vertical6u')!.apply(structuredClone(DEFAULT_CONFIG)))],
  ];
  it.each(ends)('%s: each end of the wrap is a flat held by the side panels, not a loose flap', async (_name, cfg) => {
    const { computeProfile, END_STUB } = await import('./profile');
    const { HINGE_MIN_RADIUS, wrapEndFlat } = await import('./build');
    const t = cfg.laser.thickness;
    const p = computeProfile(cfg, t, { margin: 0, cornerFingers: false, bendRadius: cfg.bendRadius, endFlat: wrapEndFlat(cfg), minBend: HINGE_MIN_RADIUS * t });
    // No wall too short to take a tab is left anywhere in the wrap.
    for (const w of p.case.walls) if (w.role !== 'filler') expect(w.length).toBeGreaterThanOrEqual(END_STUB - 0.5);
    const wraps = p.case.strips.filter((st) => st.some((it) => it.kind === 'bend'));
    expect(wraps.length).toBe(1);
    const wrap = wraps[0];
    // Front to top in one panel: it starts and ends on a wall, never on a bend.
    expect(wrap[0].kind).toBe('wall');
    expect(wrap[wrap.length - 1].kind).toBe('wall');
    for (const [endItem, bendItem] of [[wrap[0], wrap[1]], [wrap[wrap.length - 1], wrap[wrap.length - 2]]]) {
      if (endItem.kind !== 'wall' || bendItem.kind !== 'bend') throw new Error('wrap ends in a bend');
      // Long enough for its tabs, unless the bend is already as tight as a hinge goes.
      if (bendItem.bend.radius > HINGE_MIN_RADIUS * t + 0.01) expect(endItem.wall.length).toBeGreaterThanOrEqual(wrapEndFlat(cfg) - 2 * t);
      expect(bendItem.bend.radius).toBeGreaterThanOrEqual(HINGE_MIN_RADIUS * t - 0.01);
    }
    const d = buildDesign(cfg);
    expect(d.warnings.filter((w) => w.key.startsWith('hinge:'))).toEqual([]);
    // Every wrap piece is a proper panel, not a sliver.
    for (const part of d.flatParts.filter((q) => q.name.startsWith('Wrap panel'))) expect(Math.min(part.width, part.height)).toBeGreaterThan(60);
  });

  it.each(['flat', 'angle'] as const)('builds a skiff with a %s lid and bent corners', (top) => {
    // The lid's seam end and a hull corner are the same point reached two ways: it used to drop out.
    const base = LAYOUT_PRESETS.find((q) => q.id === 'skiff3u')!.apply(structuredClone(DEFAULT_CONFIG));
    expect(() => buildDesign(hinge({ ...base, top, lid: { ...base.lid, enabled: true } }))).not.toThrow();
  });

  it('splits a wrap too long for the sheet along its length, not through its hinges', () => {
    const d = buildDesign(hinge({ laser: { ...DEFAULT_CONFIG.laser, machine: 'custom', sheetW: 495, sheetH: 279 } }));
    const wraps = d.flatParts.filter((p) => p.name.startsWith('Wrap panel'));
    expect(wraps.length).toBeGreaterThan(1);
    // Every piece spans the full width of the case.
    const full = Math.max(...wraps.map((p) => p.width));
    for (const p of wraps) expect(p.width).toBeCloseTo(full, 0);
    expect(d.warnings.filter((w) => w.key.startsWith('hinge:seam'))).toEqual([]);
  });
});
