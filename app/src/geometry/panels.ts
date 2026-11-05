// Flat panel features: tab and finger layouts, hinge slits, vents and wall geometry.
import type { CrossSection } from 'manifold-3d';
import * as THREE from 'three';
import type { Cutout } from '../model/config';
import { CONNECTORS, CONNECTOR_SCREW, M3 } from '../model/specs';
import { Scope, circle, mf, polygon, rect, union } from './manifold';
import { bendSection, wallSection, type Shell, type WallPiece } from './profile';
import type { V2 } from './vec';

export interface Joint {
  tabs: [number, number][];
  bolts: number[];
}

/**
 * How far a slot (or bolt hole) over [a, b] along a wall edge falls short of the material it
 * should leave round it, in mm: 0 when it is fine where it is.
 */
export type SlotCheck = (a: number, b: number) => number;

const anywhere: SlotCheck = () => 0;

/**
 * Tabs (and optional T-bolts between them) along a wall edge of length L. Tabs that `check`
 * rejects (too near a rail hole or the panel outline) slide or shrink within their share
 * of the edge, and are dropped if nothing fits; a bolt only goes where `check` allows it.
 */
export function jointLayout(L: number, tabLen: number, bolts: boolean, check: SlotCheck = anywhere): Joint {
  if (L < 8) return { tabs: [], bolts: [] };
  const boltGap = M3.hexNutWidth + 4;
  let n = Math.max(1, Math.round(L / (tabLen * 3)));
  if (bolts && n === 1 && L >= tabLen * 2.5) n = 2;
  const tl = Math.min(tabLen, L / (2 * n));
  let cells: [number, number][] = Array.from({ length: n }, (_, k) => [(k * L) / n, ((k + 1) * L) / n]);
  let len = tl;
  // A short wall still gets a bolt: two short tabs near its ends with the bolt between them.
  const short = Math.min(tabLen, (L - boltGap - 6) / 2);
  const shortWall = bolts && n === 1 && short >= 5;
  if (shortWall) {
    cells = [[0, L / 2], [L / 2, L]];
    len = short;
  }
  const tabs: [number, number][] = [];
  // The least-bad spot seen, in case no tab fits anywhere.
  let fallback: Spot = { a: L / 2 - len / 2, l: len, miss: Infinity };
  cells.forEach(([lo, hi], k) => {
    // Short-wall tabs sit near the ends; otherwise each tab is centred in its cell.
    const c = !shortWall ? (lo + hi) / 2 : k === 0 ? 3 + len / 2 : L - 3 - len / 2;
    // Keep 1 mm between neighbouring cells' tabs, and inside the wall.
    const spot = findTabSpot(c, len, k === 0 ? 0.5 : lo + 1, k === cells.length - 1 ? L - 0.5 : hi - 1, check);
    if (spot.miss <= 0) tabs.push([spot.a, spot.a + spot.l]);
    else if (spot.miss < fallback.miss) fallback = spot;
  });
  // Both short-wall tabs are needed for the bolt; otherwise fall back to one middle tab.
  if (shortWall && tabs.length < 2) return jointLayout(L, tabLen, false, check);
  // Every wall needs holding: if no spot passed, use the one that came closest.
  if (!tabs.length) tabs.push([fallback.a, fallback.a + fallback.l]);
  const boltPos: number[] = [];
  if (bolts) {
    for (let k = 1; k < tabs.length; k++) {
      const v = (tabs[k - 1][1] + tabs[k][0]) / 2;
      if (tabs[k][0] - tabs[k - 1][1] >= boltGap && check(v - M3.hexNutWidth / 2, v + M3.hexNutWidth / 2) <= 0) boltPos.push(v);
    }
  }
  return { tabs, bolts: boltPos };
}

type Spot = { a: number; l: number; miss: number };

/**
 * The tab nearest centre `c` within [min, max] that `check` accepts, trying full length
 * and then shorter; otherwise the spot that came closest (miss > 0).
 */
function findTabSpot(c: number, len: number, min: number, max: number, check: SlotCheck): Spot {
  let best: Spot = { a: c - len / 2, l: len, miss: Infinity };
  for (const l of [len, len * 0.8, len * 0.6]) {
    if (l < 4) break;
    for (let d = 0; d <= max - min; d += 1) {
      for (const x of d ? [c - d, c + d] : [c]) {
        const a = x - l / 2;
        if (a < min - 1e-9 || a + l > max + 1e-9) continue;
        const miss = check(a, a + l);
        if (miss <= 0) return { a, l, miss };
        if (miss < best.miss) best = { a, l, miss };
      }
    }
  }
  return best;
}

/**
 * Finger joint along an edge of length L: an odd number of equal segments.
 * Returns the segments that belong to the wall (odd ones), so both ends stay with the other part.
 * A finger that `check` rejects slides or shrinks between its neighbours, or stays with the
 * side panel (unless that would leave the wall with none).
 */
export function fingerLayout(L: number, fingerWidth: number, check: SlotCheck = anywhere): Joint {
  if (L < 6) return { tabs: [], bolts: [] };
  let n = Math.max(3, Math.round(L / fingerWidth));
  if (n % 2 === 0) n += 1;
  const w = L / n;
  const spots: Spot[] = [];
  for (let k = 1; k < n; k += 2) {
    const min = k === 1 ? w / 2 : (k - 1) * w + 1;
    const max = k === n - 2 ? L - w / 2 : (k + 2) * w - 1;
    spots.push(findTabSpot((k + 0.5) * w, w, min, max, check));
  }
  const kept = spots.filter((x) => x.miss <= 0);
  const best = spots.reduce((p, q) => (q.miss < p.miss ? q : p));
  return { tabs: (kept.length ? kept : [best]).map((x) => [x.a, x.a + x.l]), bolts: [] };
}

/** Notches across the width at a finger-jointed wall corner (the segments this wall gives up). */
export function cornerNotches(s: Scope, W: number, y0: number, y1: number, fingerWidth: number, owner: boolean): CrossSection[] {
  let n = Math.max(3, Math.round(W / fingerWidth));
  if (n % 2 === 0) n += 1;
  const w = W / n;
  const out: CrossSection[] = [];
  // The owning wall keeps the even segments (including both edges); the other wall keeps the odd ones.
  for (let k = owner ? 1 : 0; k < n; k += 2) out.push(rect(s, k * w - (k === 0 ? 1 : 0), y0, (k + 1) * w + (k === n - 1 ? 1 : 0), y1));
  return out;
}

/**
 * Living-hinge pattern across a bend zone [y0, y1] of a panel W wide: staggered rows of
 * slits with solid bridges. Even rows stop short of the side edges; odd rows run out through
 * them (past 0 and W), so no solid strip runs along the edge of the bend, where it would
 * have to bend outright and crack. Pitch stays near 2 mm whatever the thickness, and thicker
 * material gets longer slits, so the thin ligaments between rows twist instead of bending.
 */
export function hingeSlits(W: number, y0: number, y1: number, t: number): V2[][] {
  const pitch = Math.min(2.2, Math.max(1.5, 0.6 * t + 0.2));
  const slit = Math.max(24, 8 * t);
  const bridge = 4;
  const period = slit + bridge;
  const out: V2[][] = [];
  let row = 0;
  for (let y = y0 + pitch / 2; y <= y1 - pitch / 2 + 1e-9; y += pitch, row++) {
    const open = row % 2 === 1;
    const offset = open ? period / 2 : 0;
    const [lo, hi] = open ? [-1, W + 1] : [bridge, W - bridge];
    const slits: V2[][] = [];
    for (let x = offset - period + bridge; x < W; x += period) {
      const a = Math.max(x, lo);
      const b = Math.min(x + slit, hi);
      if (b - a >= 3) slits.push([[a, y], [b, y]]);
    }
    // An open row must also cross the far edge: stretch its last slit over a short end bridge.
    const last = slits[slits.length - 1];
    if (open && last && last[1][0] < W) last[1][0] = W + 1;
    out.push(...slits);
  }
  return out;
}

/** Matrix mapping a wall's flat coords (x across width, y along wall, z thickness) to profile space. */
export function wallMatrix(w: WallPiece): THREE.Matrix4 {
  return new THREE.Matrix4().set(
    0, w.e[0], w.n[0], w.origin[0],
    0, w.e[1], w.n[1], w.origin[1],
    1, 0, 0, 0,
    0, 0, 0, 1,
  );
}

/** Wall material in the side profile: straight walls plus bends. */
export function wallBand(s: Scope, shell: Shell): CrossSection {
  const t = shell.walls[0]?.thickness ?? 0;
  return union(s, [
    ...shell.walls.map((w) => polygon(s, wallSection(w))),
    ...shell.bends.map((b) => polygon(s, bendSection(b, t))),
  ]);
}

export function stadium(s: Scope, c: V2, length: number, radius: number): CrossSection {
  const a = circle(s, [c[0] - length / 2, c[1]], radius * 2);
  const b = circle(s, [c[0] + length / 2, c[1]], radius * 2);
  return s.keep(mf().CrossSection.hull([a, b]));
}

/** Size of a cut-out (the user's for sizeable types, the part's otherwise). */
export function cutoutSize(cut: Cutout): { w: number; h: number } {
  const spec = CONNECTORS[cut.type];
  const [w, h] = spec.sized ? [cut.w, spec.shape === 'round' ? cut.w : cut.h] : [spec.w, spec.h];
  return { w, h };
}

/** Half-width and half-height of a cut-out including its screw holes. */
export function cutoutExtent(cut: Cutout): { hw: number; hh: number } {
  const { w, h } = cutoutSize(cut);
  const screws = CONNECTORS[cut.type].screws ?? [];
  const r = CONNECTOR_SCREW / 2;
  return {
    hw: Math.max(w / 2, ...screws.map((p) => Math.abs(p[0]) + r)),
    hh: Math.max(h / 2, ...screws.map((p) => Math.abs(p[1]) + r)),
  };
}

/** The holes for a cut-out centred on c: the opening plus any fixing-screw holes. */
export function cutoutShape(s: Scope, c: V2, cut: Cutout): CrossSection[] {
  const spec = CONNECTORS[cut.type];
  const { w, h } = cutoutSize(cut);
  const main = spec.shape === 'round' ? circle(s, c, w)
    : spec.shape === 'slot' ? stadium(s, c, Math.max(0, w - h), h / 2)
    : rect(s, c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2);
  return [main, ...(spec.screws ?? []).map((p) => circle(s, [c[0] + p[0], c[1] + p[1]], CONNECTOR_SCREW))];
}

/** Back-wall ventilation slots, kept clear of the edges and any cut-outs. */
export function ventSlots(s: Scope, W: number, L: number, avoid: { c: V2; hw: number; hh: number }[]): CrossSection[] {
  const slotLen = 26;
  const r = 2;
  if (L < 24) return [];
  const rows = Math.min(4, Math.floor((L - 16) / 10) + 1);
  const y0 = L / 2 - ((rows - 1) * 10) / 2;
  const out: CrossSection[] = [];
  for (let x = 24; x + slotLen / 2 + r <= W - 16; x += slotLen + 10) {
    for (let k = 0; k < rows; k++) {
      const c: V2 = [x, y0 + k * 10];
      if (avoid.some((a) => Math.abs(c[0] - a.c[0]) < a.hw + slotLen / 2 + r + 6 && Math.abs(c[1] - a.c[1]) < a.hh + r + 6)) continue;
      out.push(stadium(s, c, slotLen, r));
    }
  }
  return out;
}
