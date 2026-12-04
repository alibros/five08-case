export type V2 = [number, number];

export const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: V2, s: number): V2 => [a[0] * s, a[1] * s];
export const dot = (a: V2, b: V2): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: V2, b: V2): number => a[0] * b[1] - a[1] * b[0];
export const length = (a: V2): number => Math.hypot(a[0], a[1]);
export const normalize = (a: V2): V2 => {
  const l = length(a);
  return l === 0 ? [0, 0] : [a[0] / l, a[1] / l];
};
export const rad = (deg: number): number => (deg * Math.PI) / 180;
export const dist = (a: V2, b: V2): number => length(sub(a, b));

/** Point along p + d*t where it crosses q + e*s, or null if parallel. */
export function intersectLines(p: V2, d: V2, q: V2, e: V2): V2 | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), e) / den;
  return add(p, mul(d, t));
}

/** Signed area; negative for clockwise polygons (y up). */
export function signedArea(pts: V2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Andrew's monotone chain. Returns a clockwise hull (y up). */
export function convexHull(points: V2[]): V2[] {
  // Snap to a micron first: near-duplicate points (the same corner reached two ways) otherwise
  // sort apart and make a real corner look like a dent, dropping it.
  const snap = (v: number) => Math.round(v * 1e6) / 1e6;
  const pts = points.map((p): V2 => [snap(p[0]), snap(p[1])]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const turn = (o: V2, a: V2, b: V2) => cross(sub(a, o), sub(b, o));
  const lower: V2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop();
    lower.push(p);
  }
  const upper: V2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  // lower+upper is counter-clockwise; reverse for clockwise.
  return lower.concat(upper).reverse();
}

/** Distance from p to the segment ab. */
export function segmentDistance(p: V2, a: V2, b: V2): number {
  const ab = sub(b, a);
  const k = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return dist(p, add(a, mul(ab, k)));
}

/** Smallest distance between the edges of two closed polygons that don't cross. */
export function polygonGap(a: V2[], b: V2[]): number {
  let best = Infinity;
  for (const [P, Q] of [[a, b], [b, a]]) {
    for (const p of P) {
      for (let i = 0; i < Q.length; i++) best = Math.min(best, segmentDistance(p, Q[i], Q[(i + 1) % Q.length]));
    }
  }
  return best;
}

/** Even-odd point-in-polygon test. */
export function pointInPolygon(p: V2, poly: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
  }
  return inside;
}

export function bounds(pts: V2[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

/** Rectangle in a local frame: origin + u*e + w*n for u in [u0,u1], w in [w0,w1]. */
export function frameRect(origin: V2, e: V2, n: V2, u0: number, u1: number, w0: number, w1: number): V2[] {
  const at = (u: number, w: number) => add(origin, add(mul(e, u), mul(n, w)));
  return [at(u0, w0), at(u1, w0), at(u1, w1), at(u0, w1)];
}

/** Clips a polygon to the vertical band minX ≤ x ≤ maxX (Sutherland–Hodgman). */
export function clipX(pts: V2[], minX: number, maxX: number): V2[] {
  const clip = (poly: V2[], inside: (p: V2) => boolean, edgeX: number): V2[] => {
    const out: V2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (inside(a)) out.push(a);
      if (inside(a) !== inside(b)) {
        const t = (edgeX - a[0]) / (b[0] - a[0]);
        out.push([edgeX, a[1] + t * (b[1] - a[1])]);
      }
    }
    return out;
  };
  const left = clip(pts, (p) => p[0] >= minX - 1e-9, minX);
  return clip(left, (p) => p[0] <= maxX + 1e-9, maxX);
}
