// Supports inside wide cases: ribs shaped like the case's side profile that stand between the side
// panels, stiffening the floor, back and top over a long span and holding the rails up halfway
// along. Each rib fills the inside of the case except where the modules, the power supply and bus
// boards go, with notches the rails sit in. Laser-cut ribs have tabs glued through slots in the
// walls; printed ones are part of the body.

import type { CrossSection } from 'manifold-3d';
import type { CaseConfig } from '../model/config';
import { maxSpan } from '../model/specs';
import { Scope, contours, polygon, union } from './manifold';
import { cutoutExtent } from './panels';
import type { CaseProfile, WallPiece } from './profile';
import { wallSection } from './profile';
import { dot, frameRect, sub, type V2 } from './vec';

/** A tab on a rib: through `wall`, from u0 to u1 along it (measured from the wall's origin). */
export interface RibTab {
  wall: WallPiece;
  u0: number;
  u1: number;
}

export interface Rib {
  /** Across the width, from the left side panel's inner face: the rib's middle. */
  z: number;
  /** The rib in the side profile, without tabs. */
  body: CrossSection;
  /** The rib with its tabs (laser), as cut. */
  cut: CrossSection;
  tabs: RibTab[];
}


/** How many ribs the case gets: as set, or (automatically) enough that no span is too long. */
export function ribCount(cfg: CaseConfig, W: number): number {
  if (cfg.supports !== 'auto') return Math.max(0, Math.min(4, Math.round(cfg.supports)));
  return Math.max(0, Math.ceil(W / maxSpan(cfg)) - 1);
}

/** Roles of the walls a rib is fixed to (not filler strips between rows, which sit in front of it). */
const FIXED_TO = new Set(['floor', 'back', 'front', 'cap']);

/** The smallest rib piece worth having, mm². */
const MIN_AREA = 900;

/** Stretches across the width a rib keeps out of: 8 mm round each back-wall connector. */
export function backWallBusy(cfg: CaseConfig, t: number): [number, number][] {
  return cfg.cutouts.filter((c) => c.place === 'back').map((c): [number, number] => {
    const { hw } = cutoutExtent(c);
    return [c.x - hw - 8 - t / 2, c.x + hw + 8 + t / 2];
  });
}

/**
 * Where the ribs go across the inside width W. Automatically: one under every joint in printed
 * rails, so the joints carry no bending, then more wherever a span is still too long, each in the
 * middle of the longest gap. A set number: evenly spaced. Either way slid (up to 40 mm) off
 * back-wall connectors, except under a rail joint, which already keeps clear of them.
 */
export function ribPositions(cfg: CaseConfig, W: number, t: number, railJoints: number[] = []): number[] {
  const busy = backWallBusy(cfg, t);
  const free = (z: number) => z > t + 10 && z < W - t - 10 && !busy.some(([a, b]) => z > a && z < b);
  const slide = (z0: number) => {
    for (let d = 0; d <= 40; d += 1) {
      const hit = [z0 - d, z0 + d].find(free);
      if (hit !== undefined) return hit;
    }
    return z0;
  };
  if (cfg.supports !== 'auto') {
    const n = ribCount(cfg, W);
    return Array.from({ length: n }, (_, i) => slide((W * (i + 1)) / (n + 1)));
  }
  const out = [...railJoints].sort((a, b) => a - b);
  const span = maxSpan(cfg);
  for (let guard = 0; guard < 6; guard++) {
    const edges = [0, ...out, W];
    let at = -1;
    for (let i = 0; i + 1 < edges.length; i++) if (edges[i + 1] - edges[i] > span && (at < 0 || edges[i + 1] - edges[i] > edges[at + 1] - edges[at])) at = i;
    if (at < 0) break;
    out.push(slide((edges[at] + edges[at + 1]) / 2));
    out.sort((a, b) => a - b);
  }
  return out;
}

/**
 * The case's ribs, at `ribPositions`, each shaped round everything that has to pass it. `t` is
 * the rib's thickness.
 */
export function planRibs(s: Scope, cfg: CaseConfig, profile: CaseProfile, W: number, t: number, railJoints: number[] = []): Rib[] {
  const zs = ribPositions(cfg, W, t, railJoints);
  if (!zs.length) return [];
  const shell = profile.case;
  const inside = polygon(s, shell.envelope);
  // Modules (2 mm to spare), the rails (notches with 0.6 mm round them, so the rails slide in),
  // and the filler strips that close gaps between rows: the rib keeps out of all of them.
  const always: V2[][] = shell.walls.filter((w) => w.role === 'filler').map((w) => wallSection(w));
  const rails = profile.rows.flatMap((r) => r.rails.map((x) => s.keep(polygon(s, x.section).offset(0.6, 'Miter'))));
  const modules = union(s, [...profile.rows.map((r) => s.keep(polygon(s, r.moduleBox).offset(2, 'Miter'))), ...rails]);
  const ribs: Rib[] = [];
  for (const z of zs) {
    // The power supply and bus boards only where they reach across this rib.
    const power = profile.power.filter((p) => p.z[0] < z + t / 2 + 2 && p.z[1] > z - t / 2 - 2).map((p) => p.box);
    const keepOut = union(s, [modules, ...[...always, ...power].map((p) => polygon(s, p))]);
    const whole = s.keep(inside.subtract(keepOut));
    // Keep only pieces big enough to be worth fitting and that reach a wall to be fixed to.
    const kept = whole.decompose().map((c) => s.keep(c)).filter((c) => c.area() >= MIN_AREA);
    if (!kept.length) continue;
    const pieces = union(s, kept);
    const tabs = cfg.build === 'laser' ? ribTabs(s, pieces, shell.walls, cfg.laser.tabLength) : [];
    const tabShapes = tabs.map((tb) => polygon(s, frameRect(tb.wall.origin, tb.wall.e, tb.wall.n, tb.u0, tb.u1, 0, tb.wall.thickness)));
    const cut = tabShapes.length ? union(s, [pieces, ...tabShapes]) : pieces;
    if (cfg.build === 'laser' && !tabs.length) continue;
    ribs.push({ z, body: pieces, cut, tabs });
  }
  return ribs;
}

/**
 * Tabs for a rib through the walls it meets: along each wall's inner face, wherever the rib
 * touches it for long enough, one tab per ~110 mm (up to three), clear of the wall's ends.
 */
function ribTabs(s: Scope, rib: CrossSection, walls: WallPiece[], tabLength: number): RibTab[] {
  const L = Math.max(14, Math.min(40, tabLength));
  const out: RibTab[] = [];
  for (const w of walls) {
    if (!FIXED_TO.has(w.role)) continue;
    // A thin strip just inside the wall: where the rib reaches the wall's inner face.
    const strip = polygon(s, frameRect(w.origin, w.e, w.n, 0, w.length, -1.5, 0));
    const touch = s.keep(rib.intersect(strip));
    if (touch.isEmpty()) continue;
    const runs = contours(touch).map((c) => {
      const us = c.map((p) => dot(sub(p, w.origin), w.e));
      return [Math.max(Math.min(...us), w.thickness + 4), Math.min(Math.max(...us), w.length - w.thickness - 4)] as [number, number];
    });
    for (const [a, b] of runs) {
      const len = b - a;
      if (len < L + 16) continue;
      const k = Math.max(1, Math.min(3, Math.floor(len / 110)));
      for (let j = 0; j < k; j++) {
        const c = a + (len * (j + 0.5)) / k;
        out.push({ wall: w, u0: c - L / 2, u1: c + L / 2 });
      }
    }
  }
  return out;
}
