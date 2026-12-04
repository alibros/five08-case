// Fitting flat parts onto sheets: dovetailed splits, slit clipping and spots for labels and handles.
import type { CrossSection } from 'manifold-3d';
import type { SeamPlace } from '../model/config';
import { SHEET_EDGE } from '../model/specs';
import { Scope, contours, polygon, union } from './manifold';
import type { FlatPart } from './types';
import { bounds, signedArea, type V2 } from './vec';

/** Stretches along the line {axis = c} that lie inside the polygons (even-odd), as [from, to] on the other axis. */
export function lineIntervals(polys: V2[][], axis: 0 | 1, c: number): [number, number][] {
  const o = 1 - axis;
  const hits: number[] = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      if ((p[axis] > c) !== (q[axis] > c)) hits.push(p[o] + ((c - p[axis]) * (q[o] - p[o])) / (q[axis] - p[axis]));
    }
  }
  hits.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
  return out;
}

/**
 * Cuts a flat part into the fewest pieces that fit the sheet (rotation allowed),
 * joined by dovetails along each seam. `axes` lists the cut directions to try:
 * 0 = cuts across x, 1 = cuts across y.
 */
export interface SplitOptions {
  /** Cut directions to try, in order of preference. */
  axes: (0 | 1)[];
  /** Stretches of y where a seam across y must not go (living hinges). */
  keepOut?: [number, number][];
  /** How far a seam may slide to dodge holes. */
  shift?: number;
  /**
   * The part spans between the side panels (a wall): put seams across x near its ends,
   * where the bending load is low, instead of in the middle.
   */
  span?: boolean;
  /** For a spanning part: where its seams across x go (see SeamPlace), custom positions in x. */
  seams?: { place: SeamPlace; at: number[] };
  /** Set when custom seam positions couldn't be used (a piece too long for the sheet). */
  report?: { ignored: boolean };
  /**
   * Try every piece count across the first axis before the second: for a living-hinge panel,
   * where a seam across the second axis would run through every hinge.
   */
  axisFirst?: boolean;
}

export function splitToFit(s: Scope, flat: CrossSection, t: number, sheetW: number, sheetH: number, opts: SplitOptions): CrossSection[] {
  // The packer keeps SHEET_EDGE clear round the sheet; 1 mm more covers the kerf.
  const A = Math.max(sheetW, sheetH) - 2 * SHEET_EDGE - 1;
  const B = Math.min(sheetW, sheetH) - 2 * SHEET_EDGE - 1;
  const fits = (w: number, h: number) => (w <= A && h <= B) || (h <= A && w <= B);
  const fitsCs = (cs: CrossSection) => {
    const b = cs.bounds();
    return fits(b.max[0] - b.min[0], b.max[1] - b.min[1]);
  };
  const b = flat.bounds();
  const ext = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
  if (fits(ext[0], ext[1])) return [flat];
  const { depth } = dovetailSize(t);
  const shift = opts.shift ?? SEAM_SHIFT;
  // Custom seams across a spanning part: used as given when every piece fits the sheet.
  if (opts.span && opts.seams?.place === 'custom') {
    const at = customSeams(b.min[0], b.max[0], opts.seams.at);
    const longest = Math.max(...seamPieces(b.min[0], b.max[0], at)) + depth + 1 + shift;
    if (at.length && fits(longest, ext[1])) return cutWithDovetails(s, flat, 0, at.length + 1, t, shift, opts.keepOut, at);
    if (opts.report) opts.report.ignored = true;
  }
  const tries = opts.axisFirst
    ? opts.axes.flatMap((axis) => Array.from({ length: 7 }, (_, k) => ({ n: k + 2, axis })))
    : Array.from({ length: 7 }, (_, k) => opts.axes.map((axis) => ({ n: k + 2, axis }))).flat();
  for (const { n, axis } of tries) {
    {
      const along = ext[axis] / n + depth + 1 + shift;
      const [w, h] = axis === 0 ? [along, ext[1]] : [ext[0], along];
      if (!fits(w, h)) continue;
      let seams: number[] | undefined;
      if (opts.span && axis === 0) {
        // Longest piece the sheet takes, then seams where the setting puts them (by default as
        // near the ends as that allows, where the wall carries least load).
        const room = ext[1] <= B ? A : B;
        seams = planSeams(b.min[0], ext[0], n, room - depth - 1 - shift, opts.seams?.place ?? 'auto');
      }
      return cutWithDovetails(s, flat, axis, (seams?.length ?? n - 1) + 1, t, shift, opts.keepOut, seams);
    }
  }
  // Too big both ways: cut across one axis, then split each piece across the other.
  if (opts.axes.length > 1) {
    const [first, second] = opts.axes;
    for (let n = 2; n <= 6; n++) {
      const pieces = cutWithDovetails(s, flat, first, n, t, shift, opts.keepOut)
        .flatMap((p) => splitToFit(s, p, t, sheetW, sheetH, { ...opts, axes: [second] }));
      if (pieces.every(fitsCs)) return pieces;
    }
  }
  return [flat];
}

/**
 * Seam positions for a span of `ext` from `lo` cut into n pieces of at most `max`: the middle
 * pieces as long as allowed and the end pieces short (one short end piece when n = 2), at
 * least 40 mm, so the glued seams sit near the supports.
 */
function spanSeams(lo: number, ext: number, n: number, max: number): number[] {
  const END = END_PIECE;
  if (n === 2) return [lo + Math.min(ext / 2, Math.max(END, ext - max))];
  const end = Math.min(ext / n, Math.max(END, (ext - (n - 2) * max) / 2));
  const mid = (ext - 2 * end) / (n - 2);
  return Array.from({ length: n - 1 }, (_, i) => lo + end + i * mid);
}

/** Shortest piece a seam may leave at an end, mm. */
const END_PIECE = 40;

/**
 * Seam positions for a span of `ext` from `lo` cut into n pieces of at most `max`, placed as
 * asked: near the left or right end (the pieces at the other end as long as allowed), near both
 * ends (symmetric; at least three pieces), evenly, or automatically (near one end for two pieces,
 * both ends for more: spanSeams).
 */
export function planSeams(lo: number, ext: number, n: number, max: number, place: SeamPlace): number[] {
  const hi = lo + ext;
  const long = Math.min(max, (ext - END_PIECE) / (n - 1));
  switch (place) {
    case 'even':
      return Array.from({ length: n - 1 }, (_, i) => lo + (ext * (i + 1)) / n);
    case 'left':
      return Array.from({ length: n - 1 }, (_, i) => hi - (n - 1 - i) * long);
    case 'right':
      return Array.from({ length: n - 1 }, (_, i) => lo + (i + 1) * long);
    case 'both':
      return spanSeams(lo, ext, Math.max(3, n), max);
    default:
      return spanSeams(lo, ext, n, max);
  }
}

/** Custom seam positions inside (lo, hi), sorted, each at least END_PIECE from the ends and each other. */
export function customSeams(lo: number, hi: number, at: number[]): number[] {
  const out: number[] = [];
  for (const x of [...at].sort((p, q) => p - q)) {
    if (x < lo + END_PIECE || x > hi - END_PIECE) continue;
    if (out.length && x - out[out.length - 1] < END_PIECE) continue;
    out.push(x);
  }
  return out;
}

/** Lengths of the pieces seams at `at` cut [lo, hi] into. */
export function seamPieces(lo: number, hi: number, at: number[]): number[] {
  const cuts = [lo, ...at, hi];
  return cuts.slice(1).map((c, i) => c - cuts[i]);
}

/** How far a seam may move off its even position to avoid crossing holes. */
export const SEAM_SHIFT = 15;

/**
 * The dovetails along a seam: deep and wide enough to lock the two pieces together by hand
 * before the glue goes on, one every `pitch` mm or so.
 */
export const dovetailSize = (t: number) => {
  const neck = Math.max(8, 2.5 * t);
  return { depth: Math.max(9, 3 * t), neck, head: neck * 1.6, pitch: 32 };
};

export function cutWithDovetails(
  s: Scope, flat: CrossSection, axis: 0 | 1, n: number, t: number, shift = SEAM_SHIFT, keepOut: [number, number][] = [],
  seams?: number[],
): CrossSection[] {
  const P = (a: number, o: number): V2 => (axis === 0 ? [a, o] : [o, a]);
  const { depth, neck, head, pitch } = dovetailSize(t);
  const b = flat.bounds();
  const lo = b.min[axis];
  const hi = b.max[axis];
  const olo = b.min[1 - axis] - 1;
  const ohi = b.max[1 - axis] + 1;
  const polys = contours(flat);
  // Holes grown by 2t: a seam (or a dovetail) passing closer than that leaves a sliver that cracks.
  const holes = polys.filter((p) => signedArea(p) < 0);
  const near = holes.length ? s.keep(polygon(s, holes).offset(2 * t, 'Round')) : null;
  const pieces: CrossSection[] = [];
  let rest = flat;
  for (let i = 1; i < n; i++) {
    // Slide the seam to where it crosses the fewest holes (fewest separate stretches of
    // material), then where it keeps 2t clear of every hole and notch, then nearest its target.
    const target = seams?.[i - 1] ?? lo + ((hi - lo) * i) / n;
    let c = target;
    let best = [Infinity, Infinity, Infinity];
    for (let x = target - shift; x <= target + shift + 1e-9; x += 0.5) {
      if (axis === 1 && keepOut.some(([a, z]) => x > a && x < z)) continue;
      const gap = polys.reduce((g, h) => h.reduce((m, p) => Math.min(m, Math.abs(p[axis] - x)), g), Infinity);
      const score = [lineIntervals(polys, axis, x).length, -Math.min(gap, 2 * t), Math.abs(x - target)];
      if (score[0] < best[0] || (score[0] === best[0] && (score[1] < best[1] || (score[1] === best[1] && score[2] < best[2])))) {
        best = score;
        c = x;
      }
    }
    const shapes = [polygon(s, [P(lo - 1, olo), P(c, olo), P(c, ohi), P(lo - 1, ohi)])];
    // A seam along a living-hinge panel crosses the hinges: keep the glued tails in the flat parts.
    const runs = lineIntervals(polys, axis, c).flatMap(([a, z]) => (axis === 0 ? subtractRanges([a, z], keepOut) : [[a, z] as [number, number]]));
    for (const [a, z] of runs) {
      const len = z - a;
      if (len < head + 6) continue;
      const tails = Math.max(1, Math.floor(len / pitch));
      for (let k = 0; k < tails; k++) {
        const m = a + ((k + 0.5) * len) / tails;
        const tail = polygon(s, [P(c - 0.5, m - neck / 2), P(c + depth, m - head / 2), P(c + depth, m + head / 2), P(c - 0.5, m + neck / 2)]);
        // Skip tails that would run into (or close to) a hole, or off the part.
        if (s.keep(tail.intersect(flat)).area() > tail.area() * 0.99 && !(near && s.keep(tail.intersect(near)).area() > 0.01)) shapes.push(tail);
      }
    }
    const left = union(s, shapes);
    pieces.push(s.keep(rest.intersect(left)));
    rest = s.keep(rest.subtract(left));
  }
  pieces.push(rest);
  return pieces.filter((p) => !p.isEmpty());
}

/** Parts of [a, z] outside every keep-out range. */
function subtractRanges([a, z]: [number, number], ranges: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, z]];
  for (const [ka, kz] of ranges) {
    out = out.flatMap(([p, q]): [number, number][] => (kz <= p || ka >= q ? [[p, q]] : [[p, ka], [kz, q]].filter(([u, v]) => v > u) as [number, number][]));
  }
  return out;
}

/**
 * Clips horizontal hinge slits to a piece, keeping a small bridge wherever a slit meets an
 * edge, except the panel's own side edges at x = 0 and `width`: a slit drawn past those
 * runs 1 mm out through the edge so it cuts cleanly open.
 */
export function clipLines(piece: CrossSection, lines: V2[][], width = Infinity): V2[][] {
  if (!lines.length) return [];
  const polys = contours(piece);
  const out: V2[][] = [];
  const BRIDGE = 1.5;
  for (const [[x0, y], [x1]] of lines) {
    for (const [a, b] of lineIntervals(polys, 1, y)) {
      const lo = x0 < a && Math.abs(a) < 0.01 ? a - 1 : Math.max(x0, a + (x0 < a + BRIDGE ? BRIDGE : 0));
      const hi = x1 > b && Math.abs(b - width) < 0.01 ? b + 1 : Math.min(x1, b - (x1 > b - BRIDGE ? BRIDGE : 0));
      if (hi - lo >= 2) out.push([[lo, y], [hi, y]]);
    }
  }
  return out;
}

/**
 * A spot inside `allowed` where a horizontal segment of `length` fits with `radius` clearance:
 * the highest (centred across), the middle, or the lowest towards the back (+x).
 */
export function findSpot(s: Scope, allowed: CrossSection, length: number, radius: number, prefer: 'top' | 'middle' | 'lowBack' = 'top'): V2 | null {
  const polys = contours(s.keep(allowed.offset(-radius, 'Round')));
  if (polys.length === 0) return null;
  const b = bounds(polys.flat());
  const midX = (b.minX + b.maxX) / 2;
  const midY = (b.minY + b.maxY) / 2;
  const ys: number[] = [];
  for (let y = b.maxY - 0.5; y > b.minY; y -= 1) ys.push(y);
  if (prefer === 'middle') ys.sort((p, q) => Math.abs(p - midY) - Math.abs(q - midY));
  if (prefer === 'lowBack') ys.reverse();
  const towards = prefer === 'lowBack' ? Infinity : midX;
  for (const y of ys) {
    let best: V2 | null = null;
    for (const [x0, x1] of lineIntervals(polys, 1, y)) {
      const lo = x0 + length / 2;
      const hi = x1 - length / 2;
      if (hi < lo) continue;
      const x = Math.min(hi, Math.max(lo, towards));
      if (!best || Math.abs(x - towards) < Math.abs(best[0] - towards)) best = [x, y];
    }
    if (best) return best;
  }
  return null;
}

/** A spot for an engraved part name, shrinking the text if the part is small. */
export function labelSpot(s: Scope, cs: CrossSection, name: string): FlatPart['label'] {
  for (const size of [5, 3.5, 2.5]) {
    const at = findSpot(s, cs, name.length * size * 0.6, size * 0.8 + 1.5, 'middle');
    if (at) return { at, size };
  }
  return null;
}
