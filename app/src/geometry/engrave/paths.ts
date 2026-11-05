// SVG path data to polylines: used for single-line fonts and imported SVG art.

import svgpath from 'svgpath';
import type { V2 } from '../vec';

export interface Subpath {
  points: V2[];
  closed: boolean;
}

/** Steps for a curve: enough that no chord strays far from it at engraving sizes. */
const steps = (len: number, tol: number) => Math.max(2, Math.min(64, Math.ceil(Math.sqrt(len / Math.max(tol, 1e-6)) * 1.2)));

/**
 * Flattens SVG path data (any commands, arcs included) into polylines in the path's own units.
 * `matrix` is an optional SVG transform [a b c d e f]; `tol` is roughly how far a chord may sit
 * from the curve, in those units.
 */
export function flattenPath(d: string, matrix: number[] | null = null, tol = 0.1): Subpath[] {
  let p = svgpath(d).abs().unshort().unarc();
  if (matrix) p = p.matrix(matrix as [number, number, number, number, number, number]);
  p = p.abs();
  const out: Subpath[] = [];
  let cur: Subpath | null = null;
  let start: V2 = [0, 0];
  const add = (q: V2) => {
    if (!cur) {
      cur = { points: [start], closed: false };
      out.push(cur);
    }
    const last = cur.points[cur.points.length - 1];
    if (Math.abs(last[0] - q[0]) > 1e-9 || Math.abs(last[1] - q[1]) > 1e-9) cur.points.push(q);
  };
  p.iterate((seg, _i, x, y) => {
    const c = seg[0];
    if (c === 'M') {
      start = [seg[1] as number, seg[2] as number];
      cur = { points: [start], closed: false };
      out.push(cur);
    } else if (c === 'L') add([seg[1] as number, seg[2] as number]);
    else if (c === 'H') add([seg[1] as number, y]);
    else if (c === 'V') add([x, seg[1] as number]);
    else if (c === 'C') {
      const [x1, y1, x2, y2, x3, y3] = seg.slice(1) as number[];
      const n = steps(Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2), tol);
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        add([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
      }
    } else if (c === 'Q') {
      const [x1, y1, x2, y2] = seg.slice(1) as number[];
      const n = steps(Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1), tol);
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        add([u * u * x + 2 * u * t * x1 + t * t * x2, u * u * y + 2 * u * t * y1 + t * t * y2]);
      }
    } else if (c === 'Z' || c === 'z') {
      if (cur) {
        cur.closed = true;
        cur = null;
      }
    }
  });
  return out.filter((sp) => sp.points.length > 1);
}

/** Ramer–Douglas–Peucker: drops points closer than `tol` to the line through their neighbours. */
export function simplify(points: V2[], tol: number): V2[] {
  if (points.length < 3) return points;
  // A closed loop (last point back on the first) has no chord to measure from: split it at the
  // point farthest from the start and simplify each half.
  const [x0, y0] = points[0];
  const [xn, yn] = points[points.length - 1];
  if (Math.hypot(xn - x0, yn - y0) <= tol) {
    const ring = points.slice(0, -1);
    if (ring.length < 3) return ring;
    let far = 1;
    for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - x0, ring[i][1] - y0) > Math.hypot(ring[far][0] - x0, ring[far][1] - y0)) far = i;
    const a = simplifyOpen(ring.slice(0, far + 1), tol);
    const b = simplifyOpen([...ring.slice(far), ring[0]], tol);
    return [...a, ...b.slice(1, -1)];
  }
  return simplifyOpen(points, tol);
}

function simplifyOpen(points: V2[], tol: number): V2[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs((points[i][0] - ax) * dy - (points[i][1] - ay) * dx) / len;
      if (dist > worst) {
        worst = dist;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
