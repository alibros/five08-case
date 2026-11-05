// Laying printed parts out on the printer's build plate, to see how many plates a build takes.
// Most parts are packed as their outline's bounding box (MaxRects, turned 90° when that fits
// better). Rail segments too long to lie straight go corner to corner, several side by side.

import type { SolidPart } from '../geometry/build';
import type { MeshData } from '../geometry/manifold';
import { bounds, type V2 } from '../geometry/vec';

/** Clear space round the edge of the plate and between parts, mm. */
export const PLATE_EDGE = 3;
export const PLATE_GAP = 6;

export interface PlateItem {
  part: SolidPart;
  copy: number;
  /** The part's outline on the plate. */
  outline: V2[];
  /**
   * How the part's print mesh moves onto the plate: turned by `turn` degrees about the centre of
   * its bounding box on the bed, then that centre moved to `centre`.
   */
  turn: number;
  centre: V2;
}

export interface Plate {
  index: number;
  width: number;
  height: number;
  items: PlateItem[];
  /** A part bigger than the plate, on its own. */
  oversize: boolean;
}

interface Rect { x: number; y: number; w: number; h: number }

type Copy = { part: SolidPart; copy: number };

const rotate = ([x, y]: V2, deg: number): V2 => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

/** Where a part's footprint ends up, turned by `turn` about its box centre and moved to `centre`. */
function placeOutline(part: SolidPart, turn: number, centre: V2): V2[] {
  const b = bounds(part.footprint);
  const c: V2 = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  return part.footprint.map((p) => {
    const q = rotate([p[0] - c[0], p[1] - c[1]], turn);
    return [q[0] + centre[0], q[1] + centre[1]];
  });
}

/** Lays the parts (each `qty` times) out on plates of bedX × bedY. */
export function packPlates(parts: SolidPart[], bedX: number, bedY: number): Plate[] {
  const copies: Copy[] = parts.flatMap((part) => Array.from({ length: part.qty }, (_, copy) => ({ part, copy })));
  const A = bedX - 2 * PLATE_EDGE;
  const B = bedY - 2 * PLATE_EDGE;
  const plates: Plate[] = [];
  const newPlate = (oversize = false): Plate => {
    const p: Plate = { index: plates.length + 1, width: bedX, height: bedY, items: [], oversize };
    plates.push(p);
    return p;
  };
  // Bars that only fit corner to corner.
  const diagonal = copies.filter((c) => c.part.bar && c.part.bar.length > Math.max(A, B));
  const rest = copies.filter((c) => !diagonal.includes(c));
  if (diagonal.length) {
    const L = Math.max(...diagonal.map((c) => c.part.bar!.length));
    const w = Math.max(...diagonal.map((c) => c.part.bar!.width));
    const lay = diagonalLayout(A, B, L, w);
    for (let i = 0; i < diagonal.length; i += Math.max(1, lay.length)) {
      const plate = newPlate(!lay.length);
      diagonal.slice(i, i + Math.max(1, lay.length)).forEach((c, k) => {
        const spot = lay[k] ?? { centre: [A / 2, B / 2] as V2, angle: 0 };
        const centre: V2 = [spot.centre[0] + PLATE_EDGE, spot.centre[1] + PLATE_EDGE];
        // A bar's footprint lies along its print orientation: turn it to lie along x first.
        const turn = spot.angle - c.part.turn;
        plate.items.push({ ...c, turn, centre, outline: placeOutline(c.part, turn, centre) });
      });
    }
  }
  // Everything else by bounding box, biggest first.
  const box = (c: Copy) => {
    const b = bounds(c.part.footprint);
    return { w: b.w, h: b.h };
  };
  const sorted = [...rest].sort((a, b) => box(b).w * box(b).h - box(a).w * box(a).h);
  const open: { plate: Plate; free: Rect[] }[] = [];
  for (const c of sorted) {
    const { w, h } = box(c);
    const fitsAt = (fw: number, fh: number) => fw <= A + 0.01 && fh <= B + 0.01;
    if (!fitsAt(w, h) && !fitsAt(h, w)) {
      const plate = newPlate(true);
      plate.items.push({ ...c, turn: 0, centre: [w / 2, h / 2], outline: placeOutline(c.part, 0, [w / 2, h / 2]) });
      continue;
    }
    let placed = false;
    for (const bin of open) {
      const spot = bestSpot(bin.free, w, h);
      if (!spot) continue;
      put(bin, c, spot, w, h);
      placed = true;
      break;
    }
    if (!placed) {
      const bin = { plate: newPlate(), free: [{ x: PLATE_EDGE, y: PLATE_EDGE, w: A + PLATE_GAP, h: B + PLATE_GAP }] };
      open.push(bin);
      const spot = bestSpot(bin.free, w, h)!;
      put(bin, c, spot, w, h);
    }
  }
  return plates.map((p, i) => ({ ...p, index: i + 1 }));
}

/**
 * Spots for bars L × w on an A × B plate, laid side by side at whatever angle fits the most:
 * each bar centred on its own line, PLATE_GAP apart, all inside the plate.
 */
export function diagonalLayout(A: number, B: number, L: number, w: number): { centre: V2; angle: number }[] {
  let best: { centre: V2; angle: number }[] = [];
  const inside = (p: V2) => p[0] >= -0.01 && p[0] <= A + 0.01 && p[1] >= -0.01 && p[1] <= B + 0.01;
  for (let deg = 1; deg < 90; deg += 0.5) {
    const r = (deg * Math.PI) / 180;
    const d: V2 = [Math.cos(r), Math.sin(r)];
    const n: V2 = [-d[1], d[0]];
    const fits = (o: number): V2 | null => {
      // The bar's centre line, `o` off the plate's centre: centre the bar on its chord.
      const p0: V2 = [A / 2 + n[0] * o, B / 2 + n[1] * o];
      const ts: number[] = [];
      for (const [k, lim] of [[0, A], [1, B]] as const) {
        if (Math.abs(d[k]) < 1e-9) continue;
        for (const edge of [0, lim]) ts.push((edge - p0[k]) / d[k]);
      }
      const hits = ts.map((t) => [p0[0] + d[0] * t, p0[1] + d[1] * t] as V2).filter(inside);
      if (hits.length < 2) return null;
      const tt = hits.map((h) => (h[0] - p0[0]) * d[0] + (h[1] - p0[1]) * d[1]);
      const mid = (Math.min(...tt) + Math.max(...tt)) / 2;
      const c: V2 = [p0[0] + d[0] * mid, p0[1] + d[1] * mid];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [c[0] + d[0] * a * L / 2 + n[0] * b * w / 2, c[1] + d[1] * a * L / 2 + n[1] * b * w / 2] as V2);
      return corners.every(inside) ? c : null;
    };
    const out: { centre: V2; angle: number }[] = [];
    // Bars outward from the middle, alternating sides; an even count straddles the middle.
    for (const start of [0, 0.5]) {
      const here: { centre: V2; angle: number }[] = [];
      for (let k = 0; k < 40; k++) {
        const o = (start + Math.floor((k + (start ? 0 : 1)) / 2) * (k % 2 ? -1 : 1)) * (w + PLATE_GAP);
        const c = fits(k === 0 && !start ? 0 : o);
        if (!c) break;
        here.push({ centre: c, angle: deg });
      }
      if (here.length > out.length) out.splice(0, out.length, ...here);
    }
    if (out.length > best.length) best = out;
  }
  return best;
}

/** MaxRects, best short side fit, trying the item turned 90° too. */
function bestSpot(free: Rect[], w: number, h: number): { x: number; y: number; turned: boolean } | null {
  let best: { x: number; y: number; turned: boolean; score: number } | null = null;
  for (const r of free) {
    for (const turned of [false, true]) {
      const [iw, ih] = turned ? [h + PLATE_GAP, w + PLATE_GAP] : [w + PLATE_GAP, h + PLATE_GAP];
      if (iw > r.w + 0.01 || ih > r.h + 0.01) continue;
      const score = Math.min(r.w - iw, r.h - ih);
      if (!best || score < best.score) best = { x: r.x, y: r.y, turned, score };
    }
  }
  return best;
}

function put(bin: { plate: Plate; free: Rect[] }, c: Copy, spot: { x: number; y: number; turned: boolean }, w: number, h: number) {
  const [pw, ph] = spot.turned ? [h, w] : [w, h];
  const centre: V2 = [spot.x + pw / 2, spot.y + ph / 2];
  const turn = spot.turned ? 90 : 0;
  bin.plate.items.push({ ...c, turn, centre, outline: placeOutline(c.part, turn, centre) });
  const used: Rect = { x: spot.x, y: spot.y, w: pw + PLATE_GAP, h: ph + PLATE_GAP };
  const next: Rect[] = [];
  for (const r of bin.free) {
    if (used.x >= r.x + r.w || used.x + used.w <= r.x || used.y >= r.y + r.h || used.y + used.h <= r.y) {
      next.push(r);
      continue;
    }
    if (used.x > r.x) next.push({ x: r.x, y: r.y, w: used.x - r.x, h: r.h });
    if (used.x + used.w < r.x + r.w) next.push({ x: used.x + used.w, y: r.y, w: r.x + r.w - used.x - used.w, h: r.h });
    if (used.y > r.y) next.push({ x: r.x, y: r.y, w: r.w, h: used.y - r.y });
    if (used.y + used.h < r.y + r.h) next.push({ x: r.x, y: used.y + used.h, w: r.w, h: r.y + r.h - used.y - used.h });
  }
  bin.free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y)));
}

/** All of a plate's parts as one mesh, in place, for a single STL per plate. */
export function plateMesh(plate: Plate): MeshData {
  const total = plate.items.reduce((a, it) => a + it.part.print.positions.length, 0);
  const tris = plate.items.reduce((a, it) => a + it.part.print.indices.length, 0);
  const positions = new Float32Array(total);
  const indices = new Uint32Array(tris);
  let pv = 0;
  let pi = 0;
  for (const it of plate.items) {
    const b = bounds(it.part.footprint);
    const c: V2 = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
    const src = it.part.print.positions;
    const base = pv / 3;
    for (let i = 0; i < src.length; i += 3) {
      const q = rotate([src[i] - c[0], src[i + 1] - c[1]], it.turn);
      positions[pv++] = q[0] + it.centre[0];
      positions[pv++] = q[1] + it.centre[1];
      positions[pv++] = src[i + 2];
    }
    for (const k of it.part.print.indices) indices[pi++] = k + base;
  }
  return { positions, indices };
}
