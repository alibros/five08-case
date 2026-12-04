// Side-profile geometry. Coordinates: x = depth (front 0 → back +), y = up.
// Every polygon here is clockwise, so an edge's outward normal is (-e.y, e.x).

import type { BusPlace, CaseConfig, Fix, PsuAlign, SupplyPlace } from '../model/config';
import { HP_MM, MAX_ROW_ANGLE, ROW_FORMATS, holeOffset, railSpec, type RowFormat } from '../model/specs';
import { CABLE_ROOM, depthFor } from '../model/modulargrid';
import {
  add, bounds, clipX, convexHull, cross, dot, frameRect, intersectLines, length, mul, normalize, pointInPolygon, rad, sub, type V2,
} from './vec';

export interface RowGeom {
  index: number;
  format: RowFormat;
  angle: number;
  start: V2;
  end: V2;
  /** Along the face, front → back. */
  dir: V2;
  /** Into the case, perpendicular to the face. */
  inward: V2;
  /** Usable module depth for this row. */
  depth: number;
  /** Region modules occupy behind the panels (between the rails). */
  moduleBox: V2[];
  /** Whole row footprint including rails, used to size the case. */
  rowBox: V2[];
  rails: RailGeom[];
}

export interface RailGeom {
  row: number;
  position: 'bottom' | 'top';
  /** Cross-section polygon in the side profile. */
  section: V2[];
  /** Screw holes through the side panel. */
  holes: { c: V2; d: number }[];
  /** Line of the module mounting holes (on the face). */
  holeLine: V2;
}

export type WallRole = 'front' | 'floor' | 'back' | 'cap' | 'filler' | 'lid';

export interface Edge {
  kind: 'face' | 'wall' | 'seam' | 'bend';
  role?: WallRole;
  /** For bend edges: the rounded corner they belong to. */
  bend?: Bend;
}

/** A rounded wall corner (living hinge or printed radius). */
export interface Bend {
  center: V2;
  /** Inner radius (the inside face of the wall). */
  radius: number;
  /** Angle turned, in radians. */
  sweep: number;
  /** Inner-face arc from the end of one wall to the start of the next. */
  points: V2[];
}

/** Walls joined by bends into one continuous panel (a single wall when nothing bends). */
export type StripItem = { kind: 'wall'; wall: WallPiece } | { kind: 'bend'; bend: Bend };

export interface Shell {
  /** Inner envelope: the walls sit just outside its wall edges. */
  envelope: V2[];
  edges: Edge[];
  /** Outline of the side panel. */
  outline: V2[];
  /** Index of the first outline point generated for each envelope vertex. */
  outlineIndex: number[];
  walls: WallPiece[];
  strips: StripItem[][];
  bends: Bend[];
}

/**
 * How a wall end meets its neighbour:
 * free = next to a face or seam; over = runs past and covers the corner;
 * under = butts against the wall that runs past; finger = both reach the outer corner and interlock.
 */
export type WallEnd = 'free' | 'over' | 'under' | 'fingerOver' | 'fingerUnder';

export interface ShellOptions {
  t: number;
  /** Side panel material beyond the walls (0 = flush edges for finger joints). */
  margin: number;
  /** How far the side panel stands above face edges. */
  faceOffset: number;
  /** Interlock square wall-to-wall corners with fingers. */
  cornerFingers: boolean;
  /** Round wall-to-wall corners to this inner radius (0 = sharp). */
  bendRadius: number;
  /**
   * Living hinges: the flat a wall with a bend at only one end (the front and top ends of the
   * wrap) keeps for its tabs into the side panels. Its bend gets tighter to leave it, but not
   * below `minBend`.
   */
  endFlat?: number;
  /** The tightest an end bend may go to leave `endFlat`. */
  minBend?: number;
}

export interface WallPiece {
  role: WallRole;
  /** Joint at the start (s = 0) and end (s = length). */
  ends: [WallEnd, WallEnd];
  /** Inner face start point (side-profile coordinates). */
  origin: V2;
  /** Unit vector along the wall. */
  e: V2;
  /** Outward unit normal (wall thickness grows this way). */
  n: V2;
  length: number;
  thickness: number;
}

export interface CaseProfile {
  rows: RowGeom[];
  internalWidth: number;
  floorY: number;
  case: Shell;
  lid: Shell | null;
  /** The power supply's space, if any (also in `power`). */
  psuBox: V2[] | null;
  /** Power supply and bus-board spaces: profile box and extent across the width. */
  power: PowerBox[];
  warnings: ProfileWarning[];
}

/** A problem found in the profile. `key` names it stably, so a fix can be checked by recomputing. */
export interface ProfileWarning {
  key: string;
  text: string;
  /** Changes that might clear it, best first; the builder offers the first one that does. */
  tries: Fix[];
}

const SPACE_STEPS = [2, 4, 6, 8, 10, 15, 20, 25, 30, 40, 50, 60];
const spaceBelow = (cfg: CaseConfig, adds: number[]): Fix[] =>
  adds.map((n) => ({ label: `Add ${n} mm space below`, patch: { bottomClearance: cfg.bottomClearance + n } }));
const smallerBends = (cfg: CaseConfig): Fix[] =>
  [2, 4, 6, 10, 15, 20].map((d) => cfg.bendRadius - d).filter((r) => r >= 5)
    .map((r) => ({ label: `Use a ${r} mm bend radius`, patch: { bendRadius: r } }));
/** No bends at all: finger corners for a laser build, square ones for a print. */
const squareCorners = (cfg: CaseConfig): Fix => (cfg.build === 'laser'
  ? { label: 'Use finger corners', patch: { laser: { corners: 'finger' } } }
  : { label: 'Use square corners', patch: { print: { corners: 'square' } } });
const ALIGNS: PsuAlign[] = ['left', 'centre', 'right'];
const PSU_PLACE_FIX: Record<SupplyPlace, string> = {
  floorBack: 'Put the PSU on the floor at the back',
  floorFront: 'Put the PSU on the floor at the front',
  backWall: 'Stand the PSU against the back wall',
};
/** Moving a power part across the case or somewhere else in it. */
function powerMoves(cfg: CaseConfig, kind: 'psu' | 'bus', what: 'align' | 'place' | 'out'): Fix[] {
  // Last resort: power the case from an external supply feeding a power module in a row.
  if (what === 'out') return kind === 'psu' ? [{ label: 'Use an external PSU instead', patch: { psu: { enabled: false } } }] : [];
  if (kind === 'psu') {
    if (what === 'align') {
      return ALIGNS.filter((a) => a !== (cfg.psu.align ?? 'left'))
        .map((align) => ({ label: align === 'centre' ? 'Centre the PSU' : `Move the PSU to the ${align}`, patch: { psu: { align } } }));
    }
    return (Object.keys(PSU_PLACE_FIX) as SupplyPlace[]).filter((p) => p !== (cfg.psu.place ?? 'floorBack'))
      .map((place) => ({ label: PSU_PLACE_FIX[place], patch: { psu: { place } } }));
  }
  const boards = cfg.bus.kind === 'perRow' && cfg.rows.length > 1 ? 'bus boards' : 'bus board';
  if (what === 'align') {
    return ALIGNS.filter((a) => a !== cfg.bus.align)
      .map((align) => ({ label: align === 'centre' ? `Centre the ${boards}` : `Move the ${boards} to the ${align}`, patch: { bus: { align } } }));
  }
  const places: Record<BusPlace, string> = cfg.bus.kind === 'perRow'
    ? { behind: `Put the ${boards} behind the rows`, floor: `Put the ${boards} on the floor`, backWall: '' }
    : { behind: '', floor: `Put the ${boards} on the floor`, backWall: `Put the ${boards} on the back wall` };
  return (Object.keys(places) as BusPlace[]).filter((p) => places[p] && p !== cfg.bus.place)
    .map((place) => ({ label: places[place], patch: { bus: { place } } }));
}

export interface PowerBox {
  kind: 'psu' | 'bus';
  name: string;
  box: V2[];
  /**
   * How the part sits in its box: `origin` is a corner on the surface it's mounted to, `along` runs
   * its depth d, `up` its height h away from that surface (towards the modules for a bus board).
   * along × up points across the case, so a model built x = d, y = h, z = w is never mirrored.
   */
  frame: { origin: V2; along: V2; up: V2 };
  /** From the left side panel's inner face, across the width. */
  z: [number, number];
}

/** Across-the-width extent of a part w wide: against a side (clear of the rail-end screws) or centred. */
export function alignAcross(W: number, w: number, align: PsuAlign = 'left'): [number, number] {
  const width = Math.min(w, W);
  const z = Math.max(0, align === 'right' ? W - width - 4 : align === 'centre' ? (W - width) / 2 : 4);
  return [z, z + width];
}

/** Stack height a bus board adds behind each row (0 unless they go there). */
export const busBehind = (cfg: CaseConfig) => (cfg.bus.kind === 'perRow' && cfg.bus.place === 'behind' ? cfg.bus.h : 0);

const PRIORITY: Record<WallRole, number> = { floor: 5, back: 4, front: 3, lid: 3, cap: 2, filler: 1 };

export const outwardNormal = (e: V2): V2 => [-e[1], e[0]];

export function layoutRows(cfg: CaseConfig): RowGeom[] {
  const rail = railSpec(cfg);
  let p: V2 = [0, 0];
  return cfg.rows.map((r, index) => {
    const format = ROW_FORMATS[r.format];
    const a = rad(Math.max(0, Math.min(MAX_ROW_ANGLE, r.angle)));
    const dir: V2 = [Math.cos(a), Math.sin(a)];
    const inward: V2 = [Math.sin(a), -Math.cos(a)];
    if (index > 0 && r.gapBefore > 0) p = add(p, mul(dir, r.gapBefore));
    const start = p;
    const end = add(p, mul(dir, format.pitch));
    p = end;
    const railW = rail.width;
    const line = holeOffset(format);
    const depth = r.depth ?? cfg.moduleDepth;
    // Printed rails are ours, so their end screws sit where print.ts puts the inserts.
    const [screwDepth, screwDia] = cfg.rail === 'printed' ? [rail.endHoleDepth, rail.endHoleDia] : [cfg.railScrewDepth, cfg.railScrewDia];
    const rails: RailGeom[] = (['bottom', 'top'] as const).map((position) => {
      // Rails are centred on the mounting-hole line.
      const u = position === 'bottom' ? line : format.pitch - line;
      const section = frameRect(start, dir, inward, u - railW / 2, u + railW / 2, 0, rail.height);
      const holes = [{ c: add(start, add(mul(dir, u), mul(inward, screwDepth))), d: screwDia }];
      return { row: index, position, section, holes, holeLine: add(start, mul(dir, u)) };
    });
    return {
      index,
      format,
      angle: r.angle,
      start,
      end,
      dir,
      inward,
      depth,
      moduleBox: frameRect(start, dir, inward, line + railW / 2, format.pitch - line - railW / 2, 0, depth),
      // A bus board behind the row takes its stack height beyond the modules.
      rowBox: frameRect(start, dir, inward, 0, format.pitch, 0, Math.max(depth + busBehind(cfg), rail.height)),
      rails,
    };
  });
}

/**
 * Offsets each edge of a clockwise polygon outward by its own distance and
 * re-intersects neighbours. Collinear neighbours with different offsets get a step.
 */
export function offsetPolygon(pts: V2[], offsets: number[], firstIndex?: number[]): V2[] {
  const n = pts.length;
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    firstIndex?.push(out.length);
    const prev = (i - 1 + n) % n;
    const ePrev = normalize(sub(pts[i], pts[prev]));
    const eCur = normalize(sub(pts[(i + 1) % n], pts[i]));
    const pPrev = add(pts[prev], mul(outwardNormal(ePrev), offsets[prev]));
    const pCur = add(pts[i], mul(outwardNormal(eCur), offsets[i]));
    const hit = Math.abs(cross(ePrev, eCur)) > 1e-6 ? intersectLines(pPrev, ePrev, pCur, eCur) : null;
    if (hit) {
      out.push(hit);
    } else {
      out.push(add(pts[i], mul(outwardNormal(ePrev), offsets[prev])));
      if (Math.abs(offsets[prev] - offsets[i]) > 1e-6) out.push(pCur);
    }
  }
  return out;
}

/** Drops vertices that sit on a straight line between two edges of the same kind. */
function mergeCollinear(pts: V2[], edges: Edge[]): { pts: V2[]; edges: Edge[] } {
  const P: V2[] = [];
  const E: Edge[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    const ePrev = normalize(sub(pts[i], pts[prev]));
    const eCur = normalize(sub(pts[(i + 1) % n], pts[i]));
    const same = edges[prev].kind === edges[i].kind && edges[prev].role === edges[i].role;
    const straight = Math.abs(cross(ePrev, eCur)) < 1e-6 && dot(ePrev, eCur) > 0;
    const degenerate = length(sub(pts[(i + 1) % n], pts[i])) < 1e-6;
    if ((same && straight) || degenerate) continue;
    P.push(pts[i]);
    E.push(edges[i]);
  }
  return { pts: P, edges: E };
}

/**
 * Builds wall pieces along the wall edges of a clockwise envelope. At a corner
 * between two walls the higher-priority wall runs through; the other butts against it.
 */
export function buildShell(envelope: V2[], edges: Edge[], opts: ShellOptions): Shell {
  const { t, margin, faceOffset, cornerFingers } = opts;
  const merged = mergeCollinear(envelope, edges);
  const stubs = opts.endFlat && opts.bendRadius > 0 ? dropStubEnds(merged.pts, merged.edges, t, opts.minBend ?? 0) : merged;
  const rounded = opts.bendRadius > 0 ? roundWallCorners(stubs.pts, stubs.edges, opts.bendRadius, opts.endFlat ?? 0, opts.minBend ?? 0) : stubs;
  const pts = rounded.pts;
  const E = rounded.edges;
  const n = pts.length;
  // A filler strip between rows sits inside, level with the panels, so the side panel
  // runs past it at the same height as over the faces.
  const isFiller = (e: Edge) => e.role === 'filler';
  // A wall left out at the end of a wrap (a seam with a wall's role) keeps the side panel's outline as it was.
  const offsets = E.map((e) => (isFiller(e) || e.kind === 'face' ? faceOffset : e.kind === 'wall' || e.kind === 'bend' || (e.kind === 'seam' && e.role) ? t + margin : 0));
  const outlineIndex: number[] = [];
  const outline = offsetPolygon(pts, offsets, outlineIndex);

  const walls: WallPiece[] = [];
  const wallAt = new Map<number, WallPiece>();
  for (let i = 0; i < n; i++) {
    const edge = E[i];
    if (edge.kind !== 'wall') continue;
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const len = length(sub(b, a));
    const e = normalize(sub(b, a));
    const nOut = outwardNormal(e);
    const inside = isFiller(edge);
    const end = (otherIdx: number, u: V2): [number, WallEnd] => {
      // Returns how far the wall stops short of the vertex (negative = runs past it).
      const other = E[otherIdx];
      if (other.kind === 'bend') return [0, 'free'];
      if (other.kind !== 'wall') {
        // A face or seam meeting the wall at an angle: stop the square-cut end short, so
        // neither corner of the wall pokes past that line.
        const nf = outwardNormal(normalize(sub(pts[(otherIdx + 1) % n], pts[otherIdx])));
        const b = dot(u, nf);
        let trim = 0;
        if (b < -1e-6) for (const o of inside ? [-t, 0] : [0, t]) trim = Math.max(trim, (o * dot(nOut, nf)) / -b);
        return [Math.min(trim, len * 0.45), 'free'];
      }
      const oa = pts[otherIdx];
      const ob = pts[(otherIdx + 1) % n];
      const nOther = outwardNormal(normalize(sub(ob, oa)));
      const owns = PRIORITY[edge.role!] > PRIORITY[other.role!] ||
        (PRIORITY[edge.role!] === PRIORITY[other.role!] && otherIdx === (i + 1) % n);
      const along = dot(u, nOther);
      const across = dot(nOut, nOther);
      // Square corners can interlock: both walls reach the outer corner.
      if (cornerFingers && Math.abs(across) < 0.05 && along < -0.95) return [t / along, owns ? 'fingerOver' : 'fingerUnder'];
      // At an angled corner the wall that runs past pokes out by about t·cos(turn). Where the
      // side panel has no margin to hide that (flush finger joints), both walls stop at the
      // corner instead, leaving a small V on the outside.
      if (along < -1e-6 && t * across > margin + 0.05) return [0, 'free'];
      if (owns) {
        if (along > -0.2) return [0, 'free'];
        return [t / along, 'over'];
      }
      // Nearly in line (the owner doesn't run past either): both stop at the corner, leaving
      // only a hairline V outside. Trimming here by t·across/along would open a wide gap.
      if (along > -0.2) return [0, 'free'];
      return [Math.max(0, (-t * across) / along), 'under'];
    };
    const [trim0, end0] = end((i - 1 + n) % n, e);
    const [trim1, end1] = end((i + 1) % n, mul(e, -1));
    const s0 = trim0;
    const s1 = len - trim1;
    const piece: WallPiece = {
      role: edge.role!,
      ends: [end0, end1],
      origin: add(add(a, mul(e, s0)), mul(nOut, inside ? -t : 0)),
      e,
      n: nOut,
      length: s1 - s0,
      thickness: t,
    };
    walls.push(piece);
    wallAt.set(i, piece);
  }

  // Group walls joined by bends into strips, walking round from an edge that is neither.
  const strips: StripItem[][] = [];
  const bends: Bend[] = [];
  const linked = (k: number) => E[k].kind === 'wall' || E[k].kind === 'bend';
  const start = E.findIndex((_, k) => !linked(k));
  let current: StripItem[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (start + k) % n;
    const edge = E[i];
    if (edge.kind === 'wall') {
      // Walls only join into one panel through a bend; two walls meeting at a corner stay separate.
      if (current[current.length - 1]?.kind === 'wall') {
        strips.push(current);
        current = [];
      }
      current.push({ kind: 'wall', wall: wallAt.get(i)! });
    }
    else if (edge.kind === 'bend') {
      const last = current[current.length - 1];
      if (!(last?.kind === 'bend' && last.bend === edge.bend)) {
        current.push({ kind: 'bend', bend: edge.bend! });
        bends.push(edge.bend!);
      }
    } else if (current.length) {
      strips.push(current);
      current = [];
    }
  }
  if (current.length) strips.push(current);
  return { envelope: pts, edges: E, outline, outlineIndex, walls, strips, bends };
}

/** The least straight a wrap's end may keep past its bend and still take a tab into the side panels. */
export const END_STUB = 8;

/**
 * Living hinges: a wall at an end of the wrap too short to keep `END_STUB` past a bend of radius
 * `minBend` (and past its square-cut end at the face) would only be a loose flap. It is left out:
 * the wrap finishes square at the wall before it, held by that wall's tabs right to its end, and
 * the side panels close the narrow gap (it sits behind or below a row's rail).
 */
function dropStubEnds(pts: V2[], edges: Edge[], t: number, minBend: number): { pts: V2[]; edges: Edge[] } {
  const n = pts.length;
  const E = [...edges];
  const isWall = (k: number) => edges[(k + n) % n].kind === 'wall';
  const dir = (k: number) => normalize(sub(pts[(k + 1 + n) % n], pts[(k + n) % n]));
  for (let i = 0; i < n; i++) {
    if (!isWall(i) || edges[i].role === 'filler' || isWall(i - 1) === isWall(i + 1)) continue;
    // The corner it shares with the next wall of the wrap, and how much a hinge round it takes up.
    const bentAtStart = isWall(i - 1);
    const [a, b] = bentAtStart ? [dir(i - 1), dir(i)] : [dir(i), dir(i + 1)];
    if (cross(a, b) > -1e-6) continue;
    const half = Math.tan(Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / 2);
    // What the square-cut end loses where it meets the face at an angle (as buildShell trims it).
    const e = dir(i);
    const u = bentAtStart ? mul(e, -1) : e;
    const nf = outwardNormal(bentAtStart ? dir(i + 1) : dir(i - 1));
    const across = dot(u, nf);
    const trim = across < -1e-6 ? Math.max(0, t * dot(outwardNormal(e), nf)) / -across : 0;
    if (length(sub(pts[(i + 1) % n], pts[i])) - trim < minBend * half + END_STUB) E[i] = { kind: 'seam', role: edges[i].role };
  }
  return { pts, edges: E };
}

/**
 * Replaces each convex corner between two walls with an arc of the given inner radius (smaller
 * where the walls are short), so one panel can bend round it. A wall bent at one end only (an end
 * of the wrap, finishing at a face) keeps at least `endFlat` straight for its tabs where a bend no
 * tighter than `minBend` allows it: the end is held by the side panels, not left as a loose flap.
 */
function roundWallCorners(pts: V2[], edges: Edge[], radius: number, endFlat = 0, minBend = 0): { pts: V2[]; edges: Edge[] } {
  const n = pts.length;
  const P: V2[] = [];
  const E: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    const V = pts[i];
    const lenPrev = length(sub(V, pts[prev]));
    const lenCur = length(sub(pts[(i + 1) % n], V));
    const ePrev = normalize(sub(V, pts[prev]));
    const eCur = normalize(sub(pts[(i + 1) % n], V));
    const convex = cross(ePrev, eCur) < -1e-6;
    if (edges[prev].kind !== 'wall' || edges[i].kind !== 'wall' || !convex) {
      P.push(V);
      E.push(edges[i]);
      continue;
    }
    const sweep = Math.acos(Math.max(-1, Math.min(1, dot(ePrev, eCur))));
    const half = Math.tan(sweep / 2);
    // A wall bent at both ends gives each bend up to 0.45 of it. An end of the wrap (bent at this
    // end only) keeps `endFlat` for its tabs, or at least END_STUB with the tightest hinge allowed.
    const cap = (isEnd: boolean, len: number) => (isEnd && endFlat > 0
      ? Math.max(len - endFlat, Math.min(minBend * half, len - END_STUB))
      : 0.45 * len);
    const d = Math.min(radius * half, cap(edges[(prev - 1 + n) % n].kind !== 'wall', lenPrev), cap(edges[(i + 1) % n].kind !== 'wall', lenCur));
    const R = d / half;
    const t1 = sub(V, mul(ePrev, d));
    const center = sub(t1, mul(outwardNormal(ePrev), R));
    const a0 = Math.atan2(t1[1] - center[1], t1[0] - center[0]);
    const steps = Math.max(2, Math.ceil(sweep / rad(6)));
    const points: V2[] = [];
    for (let k = 0; k <= steps; k++) {
      const a = a0 - (sweep * k) / steps;
      points.push([center[0] + R * Math.cos(a), center[1] + R * Math.sin(a)]);
    }
    const bend: Bend = { center, radius: R, sweep, points };
    points.forEach((p, k) => {
      P.push(p);
      E.push(k < steps ? { kind: 'bend', bend } : edges[i]);
    });
  }
  return { pts: P, edges: E };
}

/** Cross-section of the wall material round a bend. */
export function bendSection(b: Bend, t: number): V2[] {
  const outer = b.points.map((p) => add(b.center, mul(sub(p, b.center), (b.radius + t) / b.radius)));
  return [...b.points, ...outer.reverse()];
}

/** Length of a bend measured along the middle of the material. */
export const bendLength = (b: Bend, t: number) => (b.radius + t / 2) * b.sweep;

export function wallSection(w: WallPiece, s0 = 0, s1 = w.length): V2[] {
  return frameRect(w.origin, w.e, w.n, s0, s1, 0, w.thickness);
}

export function computeProfile(
  cfg: CaseConfig,
  t: number,
  joints: { margin: number; cornerFingers: boolean; bendRadius: number; endFlat?: number; minBend?: number } = { margin: cfg.sideMargin, cornerFingers: false, bendRadius: 0 },
): CaseProfile {
  const shellOpts: ShellOptions = {
    t, margin: joints.margin, faceOffset: cfg.lip, cornerFingers: joints.cornerFingers, bendRadius: joints.bendRadius, endFlat: joints.endFlat, minBend: joints.minBend,
  };
  const warnings: ProfileWarning[] = [];
  const rows = layoutRows(cfg);
  const internalWidth = cfg.hp * 5.08 + cfg.widthClearance;

  const allBoxPts = rows.flatMap((r) => r.rowBox);
  const floorY = Math.min(...allBoxPts.map((p) => p[1])) - cfg.bottomClearance;
  const maxX = Math.max(...allBoxPts.map((p) => p[0]));

  // Envelope, clockwise: front-bottom, up the front, along the faces, down the back.
  const pts: V2[] = [];
  const edges: Edge[] = [];
  const push = (p: V2, edge: Edge) => {
    pts.push(p);
    edges.push(edge);
  };
  push([rows[0].start[0], floorY], { kind: 'wall', role: 'front' });
  rows.forEach((r, i) => {
    if (i > 0 && cfg.rows[i].gapBefore > 0) {
      push(rows[i - 1].end, { kind: 'wall', role: 'filler' });
    }
    push(r.start, { kind: 'face' });
  });
  const last = rows[rows.length - 1];
  let top = last.end;
  const cap = add(last.end, mul(last.inward, Math.max(last.depth + busBehind(cfg), railSpec(cfg).height)));
  const caseTop = cfg.lid.enabled ? null : topAngle(cfg);
  if (caseTop !== null) {
    // No lid, but a flat or angled top: a straight cap from the top of the last row to the
    // back, raised if it has to be to clear every row (then a short upright first).
    const backX = Math.max(maxX, cap[0]);
    if (backX > top[0] + 0.5) {
      const k = Math.tan(rad(caseTop));
      const c = Math.max(top[1] - k * top[0], ...allBoxPts.map((p) => p[1] - k * p[0]));
      if (c + k * top[0] > top[1] + 0.5) {
        push(top, { kind: 'wall', role: 'cap' });
        top = [top[0], c + k * top[0]];
      }
      push(top, { kind: 'wall', role: 'cap' });
      top = [backX, c + k * backX];
    }
  } else {
    if (cap[0] > top[0] + 0.5) {
      push(top, { kind: 'wall', role: 'cap' });
      top = cap;
    }
    if (maxX > top[0] + 0.5) {
      push(top, { kind: 'wall', role: 'cap' });
      top = [maxX, top[1]];
    }
  }
  push(top, { kind: 'wall', role: 'back' });
  push([Math.max(maxX, top[0]), floorY], { kind: 'wall', role: 'floor' });

  const caseShell = buildShell(pts, edges, shellOpts);

  // Collisions between rows (module bodies and rails of different rows).
  const solids = rows.map((r) => [r.moduleBox, ...r.rails.map((x) => x.section)]);
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      if (solids[i].some((a) => solids[j].some((b) => polygonsOverlap(a, b)))) {
        const r = cfg.rows[j];
        const withRow = (change: Partial<typeof r>) => ({ rows: cfg.rows.map((x, k) => (k === j ? { ...x, ...change } : x)) });
        warnings.push({
          key: `collide:${i}:${j}`,
          text: `Row ${i + 1} and row ${j + 1} collide. Add a gap before row ${j + 1} or make it steeper.`,
          tries: [
            ...[5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100].map((g) => ({
              label: r.gapBefore ? `Widen the gap before row ${j + 1} to ${r.gapBefore + g} mm` : `Add a ${g} mm gap before row ${j + 1}`,
              patch: withRow({ gapBefore: r.gapBefore + g }),
            })),
            ...[5, 10, 15, 20, 30].map((d) => r.angle + d).filter((a) => a <= 90)
              .map((angle) => ({ label: `Tilt row ${j + 1} to ${angle}°`, patch: withRow({ angle }) })),
          ],
        });
      }
    }
  }

  // Imported modules: each row deep enough for its deepest module, and wide enough for them all.
  if (cfg.rack) {
    cfg.rows.forEach((row, k) => {
      const usable = rows[k].depth;
      // A module needs its own depth plus room for the power cable's plug.
      const mods = cfg.rack!.modules.filter((m) => m.rowId === row.id && m.depth !== null && m.depth + CABLE_ROOM > usable);
      if (!mods.length) return;
      const worst = mods.reduce((a, b) => ((b.depth ?? 0) > (a.depth ?? 0) ? b : a));
      const need = depthFor(worst.depth!);
      const who = `${worst.maker ? `${worst.maker} ` : ''}${worst.name}`;
      warnings.push({
        key: `rack:depth:${row.id}`,
        text: `${mods.length > 1 ? `${mods.length} modules in row ${k + 1} are` : `${who} in row ${k + 1} is`} deeper than the row allows: ${mods.length > 1 ? `the deepest, ${who}, is` : 'it is'} ${worst.depth} mm deep, plus ${CABLE_ROOM} mm for its power cable, and the row has ${usable} mm.`,
        tries: [
          { label: `Make row ${k + 1} ${need} mm deep`, patch: { rows: cfg.rows.map((r, j) => (j === k ? { ...r, depth: need } : r)) } },
          ...(row.depth === undefined ? [{ label: `Make the modules ${need} mm deep`, patch: { moduleDepth: need } }] : []),
        ],
      });
    });
    const widest = Math.max(0, ...cfg.rack.modules.filter((m) => cfg.rows.some((r) => r.id === m.rowId)).map((m) => m.col + m.hp));
    if (widest > cfg.hp) {
      warnings.push({
        key: 'rack:width',
        text: `The imported modules need ${widest} HP; the case is ${cfg.hp} HP.`,
        tries: [{ label: `Widen the case to ${widest} HP`, patch: { hp: widest } }],
      });
    }
  }

  // Rounded corners take a bite out of the inside: module spaces must clear them.
  const inside = (box: V2[]) => {
    const c = mul(box.reduce((a, p) => add(a, p), [0, 0] as V2), 1 / box.length);
    return box.every((p) => pointInPolygon(add(p, mul(normalize(sub(c, p)), 0.05)), caseShell.envelope));
  };
  if (caseShell.bends.length) {
    rows.forEach((r) => {
      if (!inside(r.moduleBox)) {
        warnings.push({
          key: `corner:${r.index}`,
          text: `Row ${r.index + 1}'s module space runs into a rounded corner. Add space below the modules or use a smaller bend radius.`,
          tries: [...spaceBelow(cfg, SPACE_STEPS), ...smallerBends(cfg), squareCorners(cfg)],
        });
      }
    });
  }

  const power = placePower(cfg, rows, caseShell, floorY, top[0] > maxX ? top[0] : maxX, internalWidth, inside, warnings);

  let lid: Shell | null = null;
  if (cfg.lid.enabled) {
    lid = buildLid(caseShell, cfg, { ...shellOpts, faceOffset: 0, endFlat: 0 }, rows);
    // A front row leaning past upright tucks its bottom edge back under the panel above it, so
    // the lid's bottom wall closes right across the lowest jacks.
    if (cfg.rows[0].angle > 90) {
      warnings.push({
        key: 'lid:lean',
        text: 'Row 1 leans past upright, so the lid\'s bottom edge would close onto its lowest jacks. Tilt it to 90° or less, or leave the lid off.',
        tries: [
          { label: 'Tilt row 1 to 90°', patch: { rows: cfg.rows.map((x, k) => (k === 0 ? { ...x, angle: 90 } : x)) } },
          { label: 'Leave the lid off', patch: { lid: { enabled: false } } },
        ],
      });
    }
  }

  return { rows, internalWidth, floorY, case: caseShell, lid, psuBox: power.find((p) => p.kind === 'psu')?.box ?? null, power, warnings };
}

/**
 * Spaces for the power supply and bus boards, checked against the walls, the modules, the
 * rails and each other. Boxes on the floor or back wall stay clear of rounded corners.
 */
function placePower(
  cfg: CaseConfig, rows: RowGeom[], shell: Shell, floorY: number, backWallX: number, W: number,
  inside: (box: V2[]) => boolean, warnings: ProfileWarning[],
): PowerBox[] {
  const out: PowerBox[] = [];
  const box = (x0: number, y0: number, x1: number, y1: number): V2[] => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
  // Lying on the floor, or standing on edge against the back wall (its height pointing into the case).
  const onFloorAt = (x: number, d: number, h: number) => ({ box: box(x, floorY, x + d, floorY + h), frame: { origin: [x, floorY] as V2, along: [1, 0] as V2, up: [0, 1] as V2 } });
  const onWallAt = (y: number, d: number, h: number) => ({ box: box(backWallX - h, y, backWallX, y + d), frame: { origin: [backWallX, y] as V2, along: [0, 1] as V2, up: [-1, 0] as V2 } });
  // The flat stretch of floor and back wall, past any bends.
  const floorBend = (atBack: boolean) => shell.bends.find((b) => Math.abs(b.center[1] - b.radius - floorY) < 0.5 &&
    (atBack ? b.center[0] > backWallX - b.radius - 0.5 : b.center[0] < rows[0].start[0] + b.radius + 0.5));
  const backX = Math.min(backWallX, floorBend(true)?.center[0] ?? Infinity);
  const frontX = Math.max(rows[0].start[0], floorBend(false)?.center[0] ?? -Infinity);
  const backWallY = floorBend(true)?.center[1] ?? floorY;

  if (cfg.psu.enabled && cfg.psu.d > 0 && cfg.psu.h > 0) {
    const { d, h } = cfg.psu;
    const place = cfg.psu.place ?? 'floorBack';
    const b = place === 'floorFront' ? onFloorAt(frontX, d, h) : place === 'backWall' ? onWallAt(backWallY, d, h) : onFloorAt(backX - d, d, h);
    out.push({ kind: 'psu', name: 'Power supply', ...b, z: alignAcross(W, cfg.psu.w, cfg.psu.align) });
  }

  const bus = cfg.bus;
  if (bus.kind !== 'none' && bus.d > 0 && bus.h > 0) {
    const z = alignAcross(W, bus.w, bus.align);
    const taken = () => out.map((p) => p.box);
    // On the floor: centred under the modules it serves, slid along until it clears what's there.
    const onFloor = (centre: number) => {
      const lo = frontX;
      const hi = backX - bus.d;
      const at = (x: number) => onFloorAt(x, bus.d, bus.h);
      const want = Math.min(hi, Math.max(lo, centre - bus.d / 2));
      for (let s = 0; s <= hi - lo; s += 1) {
        for (const x of s ? [want - s, want + s] : [want]) {
          if (x >= lo - 1e-9 && x <= hi + 1e-9 && !taken().some((t) => polygonsOverlap(t, at(x).box))) return at(x);
        }
      }
      return at(want);
    };
    const mid = (r: RowGeom) => r.moduleBox.reduce((a, p) => a + p[0], 0) / r.moduleBox.length;
    if (bus.kind === 'perRow') {
      for (const r of rows) {
        const u = r.format.pitch / 2;
        // Behind the row, parallel to its panels, headers facing the modules.
        const b = bus.place === 'behind' ? {
          box: frameRect(r.start, r.dir, r.inward, u - bus.d / 2, u + bus.d / 2, r.depth, r.depth + bus.h),
          frame: { origin: add(r.start, add(mul(r.dir, u - bus.d / 2), mul(r.inward, r.depth + bus.h))), along: r.dir, up: mul(r.inward, -1) },
        } : onFloor(mid(r));
        out.push({ kind: 'bus', name: rows.length > 1 ? `Bus board, row ${r.index + 1}` : 'Bus board', ...b, z });
      }
    } else {
      const psuOnWall = out.find((p) => p.kind === 'psu' && (cfg.psu.place ?? 'floorBack') === 'backWall');
      const y0 = psuOnWall ? Math.max(...psuOnWall.box.map((p) => p[1])) + 5 : backWallY;
      const b = bus.place === 'backWall' ? onWallAt(y0, bus.d, bus.h) : onFloor(rows.reduce((a, r) => a + mid(r), 0) / rows.length);
      out.push({ kind: 'bus', name: 'Bus board', ...b, z });
    }
  }

  // Checks. Messages name the PSU as before so they read the same for old designs.
  const label = (p: PowerBox) => (p.kind === 'psu' ? 'PSU' : p.name.replace('Bus board', 'bus board'));
  out.forEach((p, i) => {
    const what = label(p);
    const hits = rows.filter((r) => polygonsOverlap(p.box, r.moduleBox) || r.rails.some((x) => polygonsOverlap(p.box, x.section)));
    if (hits.length) {
      // On the floor, say how much more space below would clear it.
      const [x0, x1] = [Math.min(...p.box.map((q) => q[0])), Math.max(...p.box.map((q) => q[0]))];
      const onFloor = Math.abs(Math.min(...p.box.map((q) => q[1])) - floorY) < 0.5;
      const lowest = Math.min(...hits.flatMap((r) => [r.moduleBox, ...r.rails.map((x) => x.section)])
        .map((poly) => clipX(poly, x0, x1)).filter((c) => c.length).flatMap((c) => c.map((q) => q[1])));
      const more = Math.ceil(Math.max(...p.box.map((q) => q[1])) - lowest + 2);
      const exact = onFloor && Number.isFinite(more);
      const fix = exact ? `Add about ${more} mm more space below` : 'Add space below';
      const below = spaceBelow(cfg, exact ? [more, more + 2, more + 5, more + 10, more + 20] : SPACE_STEPS);
      const moves = powerMoves(cfg, p.kind, 'place');
      warnings.push({
        key: `power:modules:${p.name}`,
        text: p.kind === 'psu'
          ? `The PSU space overlaps the modules. ${fix}, or move or shrink the PSU.`
          : `The ${what} runs into the modules. ${fix}, or put the bus boards somewhere else.`,
        tries: [...(onFloor ? [...below, ...moves] : [...moves, ...below]), ...powerMoves(cfg, p.kind, 'out')],
      });
    } else if (!inside(p.box)) {
      warnings.push({
        key: `power:outside:${p.name}`,
        text: p.kind === 'psu' && Math.min(...p.box.map((q) => q[0])) < rows[0].start[0]
          ? 'The PSU is deeper than the case.'
          : `The ${what} space runs out of the case or into a rounded corner. Make the case deeper, add space below or use a smaller bend radius.`,
        tries: [...spaceBelow(cfg, SPACE_STEPS), ...powerMoves(cfg, p.kind, 'place'), ...smallerBends(cfg), ...powerMoves(cfg, p.kind, 'out')],
      });
    }
    const other = out.find((q, j) => j < i && q.z[0] < p.z[1] && p.z[0] < q.z[1] && polygonsOverlap(q.box, p.box));
    if (other) {
      warnings.push({
        key: `power:overlap:${p.name}`,
        text: `The ${what} overlaps the ${label(other)}. Move one of them.`,
        tries: [...powerMoves(cfg, p.kind, 'align'), ...powerMoves(cfg, other.kind, 'align'),
          ...powerMoves(cfg, p.kind, 'place'), ...powerMoves(cfg, other.kind, 'place'), ...powerMoves(cfg, 'psu', 'out')],
      });
    }
  });
  // Too wide: the case has to grow to take it.
  const widen = (w: number): Fix[] => {
    const hp = Math.ceil((w - cfg.widthClearance) / HP_MM);
    return [hp, hp + 1, hp + 2].map((n) => ({ label: `Widen the case to ${n} HP`, patch: { hp: n } }));
  };
  if (cfg.psu.enabled && cfg.psu.w > W) warnings.push({ key: 'psu:wide', text: 'The PSU is wider than the case.', tries: [...widen(cfg.psu.w), ...powerMoves(cfg, 'psu', 'out')] });
  if (bus.kind !== 'none' && bus.w > W) warnings.push({ key: 'bus:wide', text: 'The bus board is longer than the case is wide.', tries: widen(bus.w) });
  return out;
}

/**
 * The lid covers the face side: its outline is the convex hull of the case's
 * top edge and that edge pushed out by the knob clearance.
 */
function buildLid(shell: Shell, cfg: CaseConfig, opts: ShellOptions, rows: RowGeom[]): Shell {
  const { t, margin } = opts;
  const { envelope: env, edges, outline, outlineIndex } = shell;
  const n = env.length;
  const vertexPoints = (i: number) => outline.slice(outlineIndex[i], i + 1 < n ? outlineIndex[i + 1] : outline.length);
  // Outline vertex i sits between edges i-1 and i. The seam runs over face/cap edges.
  const topEdge = (i: number) => edges[i].kind === 'face' || edges[i].role === 'cap' || edges[i].role === 'filler';
  const first = edges.findIndex((_, i) => topEdge(i) && !topEdge((i - 1 + n) % n));
  const seam: V2[] = [];
  const pushOut: V2[] = [];
  const reach = cfg.lid.clearance + t + margin;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    const here = vertexPoints(i);
    if (!topEdge(i)) {
      if (edges[i].kind === 'bend' && seam.length) {
        // A rounded cap-to-back corner: end the seam where the sharp corner would be,
        // on the back face, so the lid doesn't chase the curve.
        const prev = seam[seam.length - 1];
        const dir = normalize(sub(here[0], prev));
        const backX = bounds(outline).maxX;
        seam.push(Math.abs(dir[0]) > 1e-6 ? add(prev, mul(dir, (backX - prev[0]) / dir[0])) : here[0]);
      } else {
        seam.push(here[0]);
      }
      break;
    }
    let nrm = outwardNormal(normalize(sub(env[(i + 1) % n], env[i])));
    // A face leaning past upright points down a little: push it out level instead, or the lid's
    // bottom edge would slope down across the bottom of the panel and through its jacks.
    if (nrm[1] < 0) nrm = [Math.sign(nrm[0]), 0];
    seam.push(...here);
    pushOut.push(add(here[here.length - 1], mul(nrm, reach)), add(vertexPoints((i + 1) % n)[0], mul(nrm, reach)));
  }
  // Keep the lid flush with the case front and back, unless knobs and plugs near the edge of
  // a panel stand further forward than that (near the bottom of a steep front row, or near
  // the top of a row leaning past upright): then the lid comes forward just enough to give
  // them the full clearance.
  const ob = bounds(outline);
  const KNOB_EDGE = 8; // components rarely sit closer than this to a panel's edge
  const knobX = Math.min(...rows.flatMap((r) => [KNOB_EDGE, r.format.pitch - KNOB_EDGE].map((u) =>
    r.start[0] + r.dir[0] * u - r.inward[0] * cfg.lid.clearance)));
  const frontX = Math.min(ob.minX, knobX - t - margin - 1);
  const dedupe = (pts: V2[]) => pts.filter((p, i, a) => length(sub(p, a[(i + 1) % a.length])) > 1e-6);
  let hull = dedupe(clipX(convexHull([...seam, ...pushOut]), frontX, ob.maxX));
  const angle = topAngle(cfg);
  if (angle !== null) {
    // A straight top at the chosen angle, as low as it can go while still clearing every knob.
    const k = Math.tan(rad(angle));
    const c = Math.max(...hull.map((p) => p[1] - k * p[0]));
    hull = dedupe(convexHull([...hull, [frontX, c + k * frontX], [ob.maxX, c + k * ob.maxX]]));
  }
  // The lid is the hull minus the case: go clockwise over the top from the seam's
  // front end to its back end, then return along the case's real top edge. (The
  // hull's own bottom edge can cut straight under a ridge, inside the case.)
  // The hull snaps its points to a micron: match the seam's ends to it a little looser.
  const near = (a: V2, b: V2) => length(sub(a, b)) < 1e-4;
  const front = seam[0];
  const back = seam[seam.length - 1];
  // A seam end can sit part-way along a hull edge (an upright front row puts it in line
  // with the lid's bottom edge, and the hull drops it): add it back as a vertex.
  for (const p of [front, back]) {
    if (hull.some((q) => near(q, p))) continue;
    const at = hull.findIndex((a, k) => {
      const ab = sub(hull[(k + 1) % hull.length], a);
      const ap = sub(p, a);
      return Math.abs(cross(ab, ap)) < 1e-6 * length(ab) && dot(ap, ab) > 0 && dot(ap, ab) < dot(ab, ab);
    });
    if (at >= 0) hull.splice(at + 1, 0, p);
  }
  const iF = hull.findIndex((p) => near(p, front));
  const iB = hull.findIndex((p) => near(p, back));
  const lidPoly: V2[] = [];
  const lidEdges: Edge[] = [];
  for (let k = iF; ; k = (k + 1) % hull.length) {
    lidPoly.push(hull[k]);
    if (k === iB) break;
    lidEdges.push({ kind: 'wall', role: 'lid' });
  }
  lidEdges.push({ kind: 'seam' });
  for (let k = seam.length - 2; k >= 1; k--) {
    lidPoly.push(seam[k]);
    lidEdges.push({ kind: 'seam' });
  }
  // Walls sit inside the lid outline, inset by the side margin.
  const firstIndex: number[] = [];
  const env2 = offsetPolygon(lidPoly, lidEdges.map((e) => (e.kind === 'wall' ? -(t + margin) : 0)), firstIndex);
  // Where a wall carries straight on from the seam the offset adds a step; it is a seam edge too.
  const env2Edges = lidEdges.flatMap((e, i): Edge[] =>
    (i + 1 < lidEdges.length ? firstIndex[i + 1] : env2.length) - firstIndex[i] > 1 ? [{ kind: 'seam' }, e] : [e]);
  const lidShell = buildShell(env2, env2Edges, opts);
  return opts.bendRadius > 0 ? lidShell : { ...lidShell, outline: lidPoly };
}

/** The top's angle in degrees (lid, or the case when there is no lid), or null when it follows the rows. */
export function topAngle(cfg: CaseConfig): number | null {
  if (cfg.top === 'flat') return 0;
  if (cfg.top === 'angle') return Math.max(-30, Math.min(60, cfg.topAngle));
  return null;
}

/** Separating-axis test for two convex polygons, with a small tolerance. */
export function polygonsOverlap(a: V2[], b: V2[], tol = 0.05): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i]);
      const axis = normalize([-e[1], e[0]]);
      const pa = a.map((p) => dot(p, axis));
      const pb = b.map((p) => dot(p, axis));
      if (Math.max(...pa) <= Math.min(...pb) + tol || Math.max(...pb) <= Math.min(...pa) + tol) return false;
    }
  }
  return true;
}
