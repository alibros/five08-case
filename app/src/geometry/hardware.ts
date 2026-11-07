// Preview-only models of the bought parts: rail extrusions with their strips and end screws, power
// supplies and bus boards. They fill the same envelopes the geometry checks use, so they show what
// the space is for; none of this reaches the cut or print files.
import type { CrossSection, Manifold } from 'manifold-3d';
import { HP_MM, type PrintedRailStyle, type RailTypeId } from '../model/specs';
import { Scope, circle, mf, rect, union } from './manifold';
import type { V2 } from './vec';

export type HardwareFinish = 'metal' | 'anodised' | 'plastic';

export interface HardwarePart {
  /** Shown on hover; the owner's name when left out. */
  name?: string;
  m: Manifold;
  color: string;
  finish: HardwareFinish;
  edges?: boolean;
  /** Takes the filament colour (printed rails). */
  paint?: boolean;
}

const COL = {
  alu: '#cfd2d7', steel: '#b8bcc4', black: '#1c1d20', brick: '#2a2b2f', label: '#c9ccd0', gold: '#c9a54a',
  cap: '#27324a', white: '#e8e6df', pcbGreen: '#2d6a3e', pcbBlack: '#18191b',
};

const solid = () => mf().Manifold;
const box = (s: Scope, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  s.keep(s.keep(solid().cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
const compose = (s: Scope, list: Manifold[]) => s.keep(solid().compose(list));
const minus = (s: Scope, a: Manifold, cuts: Manifold[]) => (cuts.length ? s.keep(a.subtract(compose(s, cuts))) : a);
/** A cylinder standing along +y from y0. */
const cylY = (s: Scope, x: number, y0: number, z: number, h: number, r: number, segments = 24, rTop = r) =>
  s.keep(s.keep(s.keep(solid().cylinder(h, r, rTop, segments)).rotate([-90, 0, 0])).translate([x, y0, z]));
const extrude = (s: Scope, cs: CrossSection, length: number) => s.keep(cs.extrude(length));

/** A small round hole: a dozen sides is plenty at this size, and there are hundreds of them. */
const hole = (s: Scope, c: V2, d: number) => s.keep(s.keep(mf().CrossSection.circle(d / 2, 12)).translate(c));

/** Module mounting holes along a rail: one per HP, centred on the case. */
const holeZs = (W: number, hp: number) => Array.from({ length: hp }, (_, k) => (W - hp * HP_MM) / 2 + HP_MM / 2 + k * HP_MM);

/**
 * A rail in its own frame: x across its face (centred on the hole line), y down into the case from
 * the panel surface, z along its length. The shapes are typical of each kind, inside its envelope.
 */
export function railParts(s: Scope, rail: RailTypeId, style: PrintedRailStyle, W: number, hp: number, depth = 20): HardwarePart[] {
  const zs = holeZs(W, hp);
  if (rail === 'vector') {
    // Aluminium extrusion: a slot in the face over a channel for the threaded strip, a web with the
    // end-screw channel, and a foot.
    const section = s.keep(union(s, [
      rect(s, -5, 0, -1.9, 2.2), rect(s, 1.9, 0, 5, 2.2),
      rect(s, -5, 2.2, -3.9, 5.4), rect(s, 3.9, 2.2, 5, 5.4), rect(s, -5, 5.4, 5, 6.6),
      rect(s, -1.4, 6.6, 1.4, 24), circle(s, [0, 12], 8), rect(s, -5, 21.8, 5, 24),
    ]).subtract(circle(s, [0, 12], 4.4)));
    // The strip: M3 holes at every HP, lying in the channel (built flat, then turned to face up).
    const plate = s.keep(rect(s, -3.6, 1, 3.6, W - 1).subtract(union(s, zs.map((z) => hole(s, [0, z], 3)))));
    const strip = s.keep(s.keep(extrude(s, plate, 2.4).rotate([90, 0, 0])).translate([0, 5, 0]));
    return [
      { m: extrude(s, section, W), color: COL.alu, finish: 'anodised', edges: true },
      { name: 'Threaded strip (M3)', m: strip, color: COL.steel, finish: 'metal' },
    ];
  }
  if (rail === 'zrail') {
    // Z-section, with tapped M3 holes straight into the top.
    const section = union(s, [rect(s, -5, 0, 3.6, 2.4), rect(s, 1.2, 0, 3.6, 23.8), rect(s, 1.2, 21.4, 5, 23.8)]);
    const holes = zs.map((z) => cylY(s, 0, -0.1, z, 2.6, 1.25, 12));
    return [{ m: minus(s, extrude(s, section, W), holes), color: COL.alu, finish: 'anodised', edges: true }];
  }
  // Printed: a T-slot for square nuts, or pilot holes for self-tapping screws.
  const body = rect(s, -5, 0, 5, depth);
  if (style === 'nuts') {
    const section = s.keep(body.subtract(union(s, [rect(s, -1.75, -0.1, 1.75, 1.8), rect(s, -2.9, 1.8, 2.9, 4.6)])));
    return [{ m: extrude(s, section, W), color: '#9a9da2', finish: 'plastic', edges: true, paint: true }];
  }
  const holes = zs.map((z) => cylY(s, 0, -0.1, z, 8, 1.25, 12));
  return [{ m: minus(s, extrude(s, body, W), holes), color: '#9a9da2', finish: 'plastic', edges: true, paint: true }];
}

/**
 * Pan-head screws through the side panels into the rail ends, on the outside of each panel.
 * `holes` are in the side profile; the left panel's outer face is at z = -ts, the right's at W + ts.
 */
export function railScrewHeads(s: Scope, holes: { c: V2; d: number }[], W: number, ts: number): { left: Manifold; right: Manifold } {
  const heads = (side: 'left' | 'right') => compose(s, holes.map(({ c, d }) => {
    const R = d * 0.9;
    const H = Math.max(2, d * 0.65);
    const z0 = side === 'left' ? -ts - H : W + ts;
    // Wide against the panel, rounded off outwards, with a cross recess in the top.
    const head = s.keep(s.keep(solid().cylinder(H, side === 'left' ? R * 0.8 : R, side === 'left' ? R : R * 0.8, 20)).translate([c[0], c[1], z0]));
    const zt = side === 'left' ? z0 - 0.1 : z0 + H - 1.1;
    const w = R * 1.1;
    return minus(s, head, [box(s, c[0] - w / 2, c[1] - 0.45, zt, c[0] + w / 2, c[1] + 0.45, zt + 1.2), box(s, c[0] - 0.45, c[1] - w / 2, zt, c[0] + 0.45, c[1] + w / 2, zt + 1.2)]);
  }));
  return { left: heads('left'), right: heads('right') };
}

/** A shrouded 16-pin IDC header (the Eurorack power connector), standing on a board at y0. */
function header(s: Scope, cx: number, y0: number, cz: number, tall: number): { body: Manifold; pins: Manifold[] } {
  const H = Math.min(9, tall);
  const body = minus(s, box(s, cx - 4.45, y0, cz - 12.7, cx + 4.45, y0 + H, cz + 12.7), [
    box(s, cx - 3.15, y0 + 2.5, cz - 10.5, cx + 3.15, y0 + H + 0.1, cz + 10.5),
    // The key slot that stops a cable going in backwards.
    box(s, cx - 4.6, y0 + 2.5, cz - 2.25, cx - 3.05, y0 + H + 0.1, cz + 2.25),
  ]);
  const pins: Manifold[] = [];
  for (const dx of [-1.27, 1.27]) {
    for (let k = 0; k < 8; k++) {
      const z = cz - 8.89 + k * 2.54;
      pins.push(box(s, cx + dx - 0.32, y0 + 2.5, z - 0.32, cx + dx + 0.32, y0 + Math.max(3, H - 1), z + 0.32));
    }
  }
  return { body, pins };
}

/** Hex standoffs from the mounting surface (y = 0) up to a board at height h. */
const standoffs = (s: Scope, spots: [number, number][], h: number) =>
  compose(s, spots.map(([x, z]) => cylY(s, x, 0, z, h, 2.9, 6)));

/**
 * A bus board in its own frame: x across the board (d), y up from the mounting surface (h, the
 * whole stack), z along it (w). A board on standoffs with a row of shrouded headers and a
 * power connector at one end.
 */
export function busParts(s: Scope, preset: string, w: number, d: number, h: number): HardwarePart[] {
  const tall = 9;
  const s0 = Math.max(3, h - 1.6 - tall);
  const top = s0 + 1.6;
  const n = Math.max(1, Math.floor((w - 30) / 28));
  const step = (w - 30) / n;
  const headers = Array.from({ length: n }, (_, i) => header(s, d / 2, top, 22 + step * (i + 0.5), h - top));
  const ends = Math.min(w / 2, 8);
  return [
    { m: box(s, 0, s0, 0, d, top, w), color: preset === 'konstant-bus' ? COL.pcbBlack : COL.pcbGreen, finish: 'plastic', edges: true },
    { m: compose(s, headers.map((x) => x.body)), color: COL.black, finish: 'plastic' },
    { m: compose(s, headers.flatMap((x) => x.pins)), color: COL.gold, finish: 'metal' },
    // Power in: a white MTA-156 style connector near one end.
    { m: box(s, d / 2 - 5, top, 4, d / 2 + 5, top + Math.min(10, h - top), 16), color: COL.white, finish: 'plastic' },
    { m: standoffs(s, [[4, ends], [d - 4, ends], [4, w - ends], [d - 4, w - ends], [4, w / 2], [d - 4, w / 2]], s0), color: COL.steel, finish: 'metal' },
  ];
}

/** A power supply in the same frame as a bus board (x = d, y = h, z = w), by type. */
export function psuParts(s: Scope, preset: string, w: number, d: number, h: number): HardwarePart[] {
  const label = (x0: number, x1: number, z0: number, z1: number): HardwarePart =>
    ({ m: box(s, x0, h - 0.01, z0, x1, h + 0.3, z1), color: COL.label, finish: 'plastic' });
  if (preset === 'meanwell') {
    // Desktop brick: rounded plastic, a label on top, the mains socket at one end and the DC lead at the other.
    const r = Math.min(5, h / 3, d / 3);
    const shell = s.keep(rect(s, r, r, d - r, h - r).offset(r, 'Round'));
    const body = minus(s, extrude(s, shell, w), [box(s, d / 2 - 7, h / 2 - 4, -0.1, d / 2 + 7, h / 2 + 4, 5)]);
    const lead = s.keep(s.keep(solid().cylinder(6, 4.2, 3, 24)).translate([d / 2, h / 2, w]));
    return [
      { m: body, color: COL.brick, finish: 'plastic', edges: true },
      label(d * 0.15, d * 0.85, w * 0.2, w * 0.72),
      { m: lead, color: COL.black, finish: 'plastic' },
    ];
  }
  if (preset === 'rt65b') {
    // Enclosed open-frame supply: a perforated steel cover on a base plate, screw terminals at one end.
    const tEnd = Math.min(16, w / 4);
    const slots: Manifold[] = [];
    const cols = Math.max(1, Math.floor((w - tEnd - 16) / 16));
    const rows = Math.max(1, Math.floor((d - 16) / 6));
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const x = 8 + i * ((d - 16) / rows) + 1;
        const z = 8 + j * ((w - tEnd - 16) / cols) + 2;
        slots.push(box(s, x, h - 0.8, z, x + 2.4, h + 0.1, z + 11));
      }
    }
    const cover = minus(s, box(s, 1, 1.2, 0, d - 1, h, w - tEnd), slots);
    const n = 9;
    const pitch = (d - 8) / n;
    const blockTop = Math.min(14, h - 2);
    const barriers = Array.from({ length: n + 1 }, (_, i) => box(s, 4 + i * pitch - 0.6, 1.2, w - tEnd, 4 + i * pitch + 0.6, blockTop + 2, w - 1));
    const screws = Array.from({ length: n }, (_, i) => cylY(s, 4 + (i + 0.5) * pitch, blockTop, w - tEnd / 2, 1.5, Math.min(2.2, pitch / 2 - 0.8)));
    return [
      { m: box(s, 0, 0, 0, d, 1.2, w), color: COL.steel, finish: 'anodised', edges: true },
      { m: cover, color: COL.alu, finish: 'anodised', edges: true },
      { m: compose(s, [box(s, 4, 1.2, w - tEnd, d - 4, blockTop, w - 1), ...barriers]), color: COL.black, finish: 'plastic' },
      { m: compose(s, screws), color: COL.steel, finish: 'metal' },
    ];
  }
  if (preset === 'tps80') {
    // A power board: black PCB on standoffs, DC jack, big capacitors, a heatsink and distribution headers.
    const s0 = Math.min(6, h / 3);
    const top = s0 + 1.6;
    const room = h - top;
    const capH = Math.min(13, room - 0.5);
    const caps = [0, 1, 2, 3].map((i) => cylY(s, d * 0.78, top, 30 + i * 14, capH, 5, 32));
    const capTops = [0, 1, 2, 3].map((i) => cylY(s, d * 0.78, top + capH, 30 + i * 14, 0.4, 4.4, 32));
    const n = Math.max(1, Math.floor((w - 110) / 30));
    const headers = Array.from({ length: n }, (_, i) => header(s, d * 0.3, top, 100 + i * 30, room));
    const sink = minus(s, box(s, d * 0.55, top, w * 0.45, d * 0.9, top + Math.min(12, room), w * 0.62),
      Array.from({ length: 6 }, (_, i) => box(s, d * 0.55 - 0.1, top + 3, w * 0.45 + 2 + i * (w * 0.17 - 4) / 6, d * 0.9 + 0.1, top + 13, w * 0.45 + 2 + i * (w * 0.17 - 4) / 6 + 1.6)));
    return [
      { m: box(s, 0, s0, 0, d, top, w), color: COL.pcbBlack, finish: 'plastic', edges: true },
      { m: compose(s, caps), color: COL.cap, finish: 'plastic' },
      { m: compose(s, capTops), color: COL.steel, finish: 'metal' },
      { m: compose(s, [box(s, d * 0.55, top, 2, d * 0.55 + 9, top + Math.min(11, room), 16), ...headers.map((x) => x.body)]), color: COL.black, finish: 'plastic' },
      { m: compose(s, headers.flatMap((x) => x.pins)), color: COL.gold, finish: 'metal' },
      { m: sink, color: COL.alu, finish: 'anodised' },
      { m: standoffs(s, [[4, 4], [d - 4, 4], [4, w - 4], [d - 4, w - 4]], s0), color: COL.steel, finish: 'metal' },
    ];
  }
  // Anything else: a plain steel case with a label.
  return [{ m: box(s, 0, 0, 0, d, h, w), color: COL.steel, finish: 'anodised', edges: true }, label(d * 0.2, d * 0.8, w * 0.25, w * 0.75)];
}
