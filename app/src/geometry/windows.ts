// Windows through a printed body's panels: less to print, and a lattice that keeps each panel
// stiff. Each panel has its own shape, size and bar width.
//
// How a panel prints decides its shapes. The floor, back, front and top stand upright as a body
// prints (across the width is up), and the right-hand half prints upside down, so their windows
// need slopes of 45° or steeper at both ends: diamonds and pointed slots. The side panels lie flat
// on the bed, so any shape works there.

import type { CrossSection, Manifold } from 'manifold-3d';
import * as THREE from 'three';
import type { CaseConfig } from '../model/config';
import { Scope, contours, polygon } from './manifold';
import { wallMatrix } from './panels';
import type { WallPiece } from './profile';
import { pointInPolygon, type V2 } from './vec';

export type WindowShape = 'none' | 'diamond' | 'slot' | 'hex' | 'circle';
export type WindowPanel = 'floor' | 'back' | 'front' | 'cap' | 'left' | 'right';
export interface WindowSpec {
  shape: WindowShape;
  /** Across a window, mm (a slot's width; it is three times as long). */
  size: number;
  /** Solid bar between windows, mm. */
  bar: number;
}

export const WINDOW_PANELS: { id: WindowPanel; label: string; side: boolean }[] = [
  { id: 'floor', label: 'Floor', side: false },
  { id: 'back', label: 'Back', side: false },
  { id: 'front', label: 'Front', side: false },
  { id: 'cap', label: 'Top', side: false },
  { id: 'left', label: 'Left side', side: true },
  { id: 'right', label: 'Right side', side: true },
];
export const WALL_SHAPES: WindowShape[] = ['none', 'diamond', 'slot'];
export const SIDE_SHAPES: WindowShape[] = ['none', 'hex', 'circle', 'diamond', 'slot'];

/** Solid border round a panel's windows, and the thinnest bar allowed. */
export const WINDOW_BORDER = 10;
export const MIN_BAR = 4;
/**
 * A panel more open than this flexes noticeably. Slots leave parallel bars with no diagonals to
 * brace the panel, so they get a lower limit than the lattice and honeycomb shapes.
 */
export const maxOpen = (shape: WindowShape) => (shape === 'slot' ? 0.4 : 0.55);

/**
 * The narrowest bar that stays stiff between windows of a given size: a bar's length grows with
 * the windows, so it has to grow with them. A tenth of the size round diamonds, honeycomb and
 * circles; a quarter of a slot's width, since the bars between slots run three times as long.
 */
export const minBarFor = (spec: WindowSpec) => Math.max(MIN_BAR, Math.ceil(spec.shape === 'slot' ? spec.size / 4 : spec.size / 10));

/**
 * Presets. Big windows print fastest: every window is another island the nozzle travels to on
 * each layer, so on a 42 HP case 26 mm diamonds saved the most plastic but added most of an
 * hour, while 52 mm ones saved less plastic and a little time.
 */
export const WINDOW_PRESETS: { id: string; label: string; hint: string; laserHint: string; specs: Partial<Record<WindowPanel, WindowSpec>> }[] = [
  { id: 'none', label: 'None', hint: 'Solid panels', laserHint: 'Solid panels', specs: {} },
  {
    id: 'balanced', label: 'Balanced', hint: 'Big diamonds in the floor and back: less plastic and a little faster',
    laserHint: 'Big diamonds in the floor and back: a lighter case for a little more cutting',
    specs: { floor: { shape: 'diamond', size: 52, bar: 6 }, back: { shape: 'diamond', size: 52, bar: 6 } },
  },
  {
    id: 'lightest', label: 'Lightest', hint: 'Every panel windowed: the least plastic, but more travel (slower)',
    laserHint: 'Every panel windowed: the lightest case, and the most cutting',
    specs: {
      floor: { shape: 'diamond', size: 34, bar: 5 }, back: { shape: 'diamond', size: 34, bar: 5 },
      // The front and top are short: narrow slots fit where diamonds don't.
      front: { shape: 'slot', size: 10, bar: 5 }, cap: { shape: 'slot', size: 10, bar: 5 },
      left: { shape: 'hex', size: 26, bar: 5 }, right: { shape: 'hex', size: 26, bar: 5 },
    },
  },
];

/** The shapes a panel can have: any on a laser-cut panel (flat sheet); upright printed panels only those that print without support. */
export const shapesFor = (build: CaseConfig['build'], panel: WindowPanel): WindowShape[] =>
  build === 'laser' || WINDOW_PANELS.find((p) => p.id === panel)?.side ? SIDE_SHAPES : WALL_SHAPES;

/**
 * Each panel's windows for the current build (laser and print keep their own); printed designs
 * saved with windows on had the balanced preset.
 */
export function windowSpecs(cfg: Pick<CaseConfig, 'print' | 'build'> & { laser?: { windows?: Partial<Record<WindowPanel, WindowSpec>> } }): Partial<Record<WindowPanel, WindowSpec>> {
  const w = cfg.build === 'laser' ? cfg.laser?.windows : cfg.print.windows;
  if (w === true) return WINDOW_PRESETS[1].specs;
  if (!w || typeof w !== 'object') return {};
  const out: Partial<Record<WindowPanel, WindowSpec>> = {};
  for (const p of WINDOW_PANELS) {
    const spec = w[p.id];
    if (!spec || spec.shape === 'none') continue;
    if (!shapesFor(cfg.build, p.id).includes(spec.shape)) continue;
    out[p.id] = { shape: spec.shape, size: Math.max(8, spec.size), bar: Math.max(MIN_BAR, spec.bar) };
  }
  return out;
}

/** A regular polygon round (cx, cy). */
const ring = (cx: number, cy: number, r: number, n: number, start: number): V2[] =>
  Array.from({ length: n }, (_, k) => {
    const a = start + (k * 2 * Math.PI) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

/**
 * One window's outline at (x, y), "up" being +y: for upright walls y is across the width, the
 * direction the layers stack. Slots run along y.
 */
export function windowShape(shape: WindowShape, x: number, y: number, size: number): V2[] {
  const h = size / 2;
  if (shape === 'diamond') return [[x + h, y], [x, y + h], [x - h, y], [x, y - h]];
  if (shape === 'hex') return ring(x, y, size / Math.sqrt(3), 6, Math.PI / 2);
  if (shape === 'circle') return ring(x, y, h, 32, 0);
  // A slot three times as long as it is wide, with 45° pointed ends (they print upright).
  const L = 1.5 * size;
  return [[x + h, y - L + h], [x + h, y + L - h], [x, y + L], [x - h, y + L - h], [x - h, y - L + h], [x, y - L]];
}

/** Window centres covering a box: a lattice for diamonds, a honeycomb for hexes and circles, staggered columns for slots. */
function centres(shape: WindowShape, size: number, bar: number, box: [number, number, number, number]): V2[] {
  const [x0, x1, y0, y1] = box;
  let dx: number, dy: number, shift: number;
  if (shape === 'diamond') {
    // Neighbours sit diagonally, so the bars between them run at 45°.
    const P = size + bar * Math.SQRT2;
    [dx, dy, shift] = [P, P / 2, P / 2];
  } else if (shape === 'slot') {
    // Columns of slots, alternate columns offset by half a slot, like brickwork.
    const ddx = size + bar, ddy = 3 * size + bar;
    const out: V2[] = [];
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    for (let i = -Math.ceil((x1 - x0) / ddx) - 1; i <= Math.ceil((x1 - x0) / ddx) + 1; i++) {
      for (let j = -Math.ceil((y1 - y0) / ddy) - 1; j <= Math.ceil((y1 - y0) / ddy) + 1; j++) {
        out.push([cx + i * ddx, cy + j * ddy + (Math.abs(i) % 2 ? ddy / 2 : 0)]);
      }
    }
    return out;
  } else {
    // Honeycomb: rows offset by half a pitch.
    const P = size + bar;
    [dx, dy, shift] = [P, (P * Math.sqrt(3)) / 2, P / 2];
  }
  const out: V2[] = [];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let j = -Math.ceil((y1 - y0) / dy) - 1; j <= Math.ceil((y1 - y0) / dy) + 1; j++) {
    for (let i = -Math.ceil((x1 - x0) / dx) - 1; i <= Math.ceil((x1 - x0) / dx) + 1; i++) {
      out.push([cx + i * dx + (Math.abs(j) % 2 ? shift : 0), cy + j * dy]);
    }
  }
  return out;
}

/** Whole windows only: the ones inside `inside` (a test on each point). */
function layout(spec: WindowSpec, box: [number, number, number, number], inside: (p: V2) => boolean): V2[][] {
  const out: V2[][] = [];
  for (const [x, y] of centres(spec.shape, spec.size, spec.bar, box)) {
    const poly = windowShape(spec.shape, x, y, spec.size);
    // Corners, edge midpoints and centre: enough for these convex shapes against straight-edged keep-outs.
    const probe = [...poly, ...poly.map((p, i) => [(p[0] + poly[(i + 1) % poly.length][0]) / 2, (p[1] + poly[(i + 1) % poly.length][1]) / 2] as V2), [x, y] as V2];
    if (probe.every(inside)) out.push(poly);
  }
  return out;
}

const polyArea = (c: V2[]) => Math.abs(c.reduce((a, p, i) => a + p[0] * c[(i + 1) % c.length][1] - c[(i + 1) % c.length][0] * p[1], 0) / 2);

/**
 * Windows through a wall, as a cutter in profile space, and how open they leave it. In the wall's
 * flat coordinates (u across the width, v along the wall) the windows' "up" is u. They keep the
 * border, and keep out of the stretches `keepU` across the width (seams, supports), `keepV` along
 * the wall (seams across the profile) and the rectangles `keepUV` (connectors, power on the floor).
 */
export function wallWindows(
  s: Scope, w: WallPiece, W: number, spec: WindowSpec,
  keepU: [number, number][], keepV: [number, number][] = [], keepUV: [number, number, number, number][] = [],
): { cutter: Manifold; open: number } | null {
  const u0 = WINDOW_BORDER, u1 = W - WINDOW_BORDER;
  const v0 = w.thickness + WINDOW_BORDER, v1 = w.length - w.thickness - WINDOW_BORDER;
  if (u1 - u0 < spec.size || v1 - v0 < spec.size) return null;
  // Layout in (v, u) so the windows' up (+y) is u.
  const inside = ([v, u]: V2) =>
    u >= u0 - 1e-9 && u <= u1 + 1e-9 && v >= v0 - 1e-9 && v <= v1 + 1e-9 &&
    keepU.every(([a, b]) => u <= a || u >= b) && keepV.every(([a, b]) => v <= a || v >= b) &&
    keepUV.every(([ua, ub, va, vb]) => u <= ua || u >= ub || v <= va || v >= vb);
  const polys = layout(spec, [v0, v1, u0, u1], inside).map((c) => c.map(([v, u]): V2 => [u, v]));
  if (!polys.length) return null;
  const m = new THREE.Matrix4().multiplyMatrices(wallMatrix(w), new THREE.Matrix4().makeTranslation(0, 0, -1));
  const cutter = s.keep(s.keep(polygon(s, polys).extrude(w.thickness + 2)).transform(m.elements as never));
  return { cutter, open: polys.reduce((a, c) => a + polyArea(c), 0) / (W * w.length) };
}

/**
 * Window outlines inside a region (outlines with holes, even-odd), on a lattice laid over `box`
 * (so the pattern lines up across the pieces of a split panel). With `swap`, the layout's up is
 * the region's x (a wall's across-the-width direction, as on printed walls).
 */
export function windowsInRegion(region: V2[][], spec: WindowSpec, box: [number, number, number, number], swap = false): V2[][] {
  if (!region.length) return [];
  const sw = (p: V2): V2 => (swap ? [p[1], p[0]] : p);
  const polys = region.map((c) => c.map(sw));
  const b: [number, number, number, number] = swap ? [box[2], box[3], box[0], box[1]] : box;
  const inside = (p: V2) => polys.reduce((n, c) => n + (pointInPolygon(p, c) ? 1 : 0), 0) % 2 === 1;
  return layout(spec, b, inside).map((c) => c.map(sw));
}

/** Area of window outlines. */
export const windowArea = (polys: V2[][]) => polys.reduce((a, c) => a + polyArea(c), 0);

/**
 * Windows through a side panel (it prints flat, so any shape), inside `allowed` (the panel shrunk
 * clear of its edges, walls, rails, screws and holes) and away from the stretches `keep` across
 * the profile (seams), as a cutter through the panel at z0..z1, and how open they leave it.
 */
export function sideWindows(
  s: Scope, allowed: CrossSection, panelArea: number, spec: WindowSpec, z0: number, z1: number, keep: { axis: 0 | 1; lo: number; hi: number }[],
): { cutter: Manifold; open: number } | null {
  const polys = contours(allowed);
  if (!polys.length) return null;
  const pts = polys.flat();
  const box: [number, number, number, number] = [
    Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])),
    Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1])),
  ];
  const inside = (p: V2) => polys.reduce((n, c) => n + (pointInPolygon(p, c) ? 1 : 0), 0) % 2 === 1 &&
    keep.every((k) => p[k.axis] <= k.lo || p[k.axis] >= k.hi);
  const win = layout(spec, box, inside);
  if (!win.length) return null;
  const cutter = s.keep(s.keep(polygon(s, win).extrude(z1 - z0)).translate([0, 0, z0]));
  return { cutter, open: win.reduce((a, c) => a + polyArea(c), 0) / panelArea };
}

