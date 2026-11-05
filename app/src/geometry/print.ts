// 3D-print bodies: solid case shells split to fit the bed, joints at the seams, printed rails.
import type { CrossSection, Manifold } from 'manifold-3d';
import * as THREE from 'three';
import type { CaseConfig } from '../model/config';
import { FINGER, HP_MM, M3, MODULE_HOLE_X, PIN, RAILS, TONGUE, TONGUE_MIN_WALL, tongueInset } from '../model/specs';
import { customSeams, planSeams, seamPieces } from './flatten';
import { diagonalLayout, PLATE_EDGE, PLATE_GAP } from '../export/plates';
import { backWallBusy } from './supports';
import { Scope, contours, meshData, mf, polygon, union, unionSolids } from './manifold';
import { wallBand, wallMatrix } from './panels';
import { wallSection, type Shell } from './profile';
import type { ShellParts, SolidPart, Tally } from './types';
import { add, convexHull, frameRect, mul, type V2 } from './vec';

/** Side panels + walls as one solid (profile space). */
export function printBody(s: Scope, sp: ShellParts, shell: Shell, W: number, ts: number): Manifold {
  const panel = (which: 'left' | 'right') => sp.panels.find((p) => p.which === which || p.which === 'both')!.cs;
  const sideL = s.keep(s.keep(panel('left').extrude(ts)).translate([0, 0, -ts]));
  const sideR = s.keep(s.keep(panel('right').extrude(ts)).translate([0, 0, W]));
  const band = wallBand(s, shell);
  const walls = s.keep(s.keep(band.extrude(W + 2 * ts)).translate([0, 0, -ts]));
  let body = unionSolids(s, [sideL, sideR, walls]);
  // Holes in walls (e.g. power inlet) come from the flat wall parts.
  for (const wf of sp.wallFlats) {
    const body2d = s.keep(s.keep(polygon(s, [[0, 0], [W, 0], [W, wf.wall.length], [0, wf.wall.length]])).subtract(wf.flat));
    if (body2d.isEmpty()) continue;
    const m = new THREE.Matrix4().multiplyMatrices(wallMatrix(wf.wall), new THREE.Matrix4().makeTranslation(0, 0, -1));
    const cutter = s.keep(s.keep(body2d.extrude(wf.wall.thickness + 2)).transform(m.elements as never));
    body = s.keep(body.subtract(cutter));
  }
  return body;
}

/**
 * Splits a body so every piece fits the bed. Across-width cuts get bolted flanges, others get
 * pin holes; those only go where a piece is still too big, and keep clear of `avoid` (rail screws).
 */
export function splitForPrinter(
  s: Scope, body: Manifold, shell: Shell, keepout: V2[][], cfg: CaseConfig, notes: string[], label: string, tally: Tally,
  avoid: V2[] = [], avoidZ: [number, number][] = [], report?: { ignored: boolean },
): Manifold[] {
  const tongue = cfg.print.joint === 'tongue' && cfg.print.wall >= TONGUE_MIN_WALL;
  const bed = [cfg.print.bedX, cfg.print.bedY, cfg.print.bedZ].map((v) => v - 4);
  // A tongue or fingers stand proud of the lower section, so leave room for them.
  if (tongue) bed[2] -= TONGUE;
  if (cfg.print.joint === 'finger') bed[2] -= FINGER.depth;
  const bb = body.boundingBox();
  const ext = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  // Profile flat on the bed (x,y → bed x/y), width up (z → bed z). Try the profile rotated too.
  const options = [
    [ceil(ext[0] / bed[0]), ceil(ext[1] / bed[1]), ceil(ext[2] / bed[2])],
    [ceil(ext[0] / bed[1]), ceil(ext[1] / bed[0]), ceil(ext[2] / bed[2])],
  ];
  const counts = options.reduce((a, b) => (a[0] * a[1] * a[2] <= b[0] * b[1] * b[2] ? a : b));
  // Always cut across the width at least once: a body in one piece would have its far
  // side panel as an unsupported ceiling over the whole inside.
  counts[2] = Math.max(2, counts[2]);
  // Where the across-width cuts go: custom positions as given if every section fits the bed,
  // otherwise as the setting places them (by default evenly), slid (as far as the bed allows)
  // off the back-wall connectors.
  const custom = cfg.seams.place === 'custom' ? customSeams(bb.min[2], bb.max[2], cfg.seams.at) : [];
  const customFits = custom.length > 0 && seamPieces(bb.min[2], bb.max[2], custom).every((len) => len <= bed[2]);
  if (cfg.seams.place === 'custom' && !customFits && report) report.ignored = true;
  const place = cfg.seams.place === 'custom' || cfg.seams.place === 'auto' ? 'even' : cfg.seams.place;
  const planned = customFits ? custom : planSeams(bb.min[2], ext[2], counts[2], bed[2], place);
  const slackZ = customFits ? 0 : Math.max(0, (bed[2] - ext[2] / counts[2]) / 2);
  const cutsZ = planned.map((c) => {
    for (let d = 0; d <= slackZ; d += 1) {
      for (const z of d ? [c - d, c + d] : [c]) if (!avoidZ.some(([a, b]) => z > a && z < b)) return z;
    }
    return c;
  });

  let solid = body;
  if (cfg.print.joint === 'tongue' && !tongue) notes.push(`Walls under ${TONGUE_MIN_WALL} mm are too thin for tongue-and-groove, so bolted flanges are used instead.`);
  const joint = cfg.print.joint === 'tongue' && !tongue ? 'flange' : cfg.print.joint;
  if (cutsZ.length && (joint === 'flange' || joint === 'inserts')) solid = addFlanges(s, solid, shell, keepout, cutsZ, tally, joint === 'inserts');
  if (cutsZ.length && joint === 'pins') {
    const before = tally.pins;
    for (const c of cutsZ) solid = addPins(s, solid, 2, c, tally);
    if (tally.pins === before) notes.push(`The walls are too thin for dowel pins across the width; glue the seams flat and clamp them.`);
  }

  // Tongue on the lower section, matching groove in the upper one, running round the whole wall band.
  const band = wallBand(s, shell);
  const inset = tongueInset(cfg.print.wall);
  const tongue2d = s.keep(band.offset(-inset, 'Miter'));
  const groove2d = s.keep(band.offset(-(inset - 0.15), 'Miter'));
  // Fingers: alternate stretches of each wall, full wall thickness, standing up from the lower
  // section into notches in the upper one.
  const fingers2d = joint === 'finger' ? fingerRegion(s, shell, band) : null;
  const notches2d = fingers2d ? s.keep(s.keep(fingers2d.offset(FINGER.gap, 'Miter')).intersect(s.keep(band.offset(1, 'Miter')))) : null;

  let pieces = [solid];
  const cutAll = (axis: number, cuts: number[]) => {
    for (const c of cuts) {
      const normal: [number, number, number] = [0, 0, 0];
      normal[axis] = 1;
      pieces = pieces.flatMap((p) => {
        const [a, b] = p.splitByPlane(normal, c);
        s.keep(a);
        s.keep(b);
        if (axis === 2 && fingers2d && notches2d && !a.isEmpty() && !b.isEmpty()) {
          const lower = s.keep(b.add(s.keep(s.keep(fingers2d.extrude(FINGER.depth + 0.5)).translate([0, 0, c - 0.5]))));
          const upper = s.keep(a.subtract(s.keep(s.keep(notches2d.extrude(FINGER.depth + FINGER.gap + 0.01)).translate([0, 0, c - 0.01]))));
          return [lower, upper];
        }
        if (axis === 2 && joint === 'tongue' && !a.isEmpty() && !b.isEmpty()) {
          // The tongue starts a little inside the section so it fuses into one solid.
          const lower = s.keep(b.add(s.keep(s.keep(tongue2d.extrude(TONGUE + 0.5)).translate([0, 0, c - 0.5]))));
          const upper = s.keep(a.subtract(s.keep(s.keep(groove2d.extrude(TONGUE + 0.4)).translate([0, 0, c - 0.01]))));
          return [lower, upper];
        }
        return [b, a].filter((x) => !x.isEmpty());
      });
    }
  };
  cutAll(2, cutsZ);

  // Then cut front-to-back or top-to-bottom, but only pieces still too big for the bed, one
  // axis at a time, so a section that already fits isn't sliced into slivers.
  const fitsXY = (x: number, y: number) => (x <= bed[0] && y <= bed[1]) || (x <= bed[1] && y <= bed[0]);
  let cutXY = false;
  const splitXY = (p: Manifold): Manifold[] => {
    const pb = p.boundingBox();
    const size = [pb.max[0] - pb.min[0], pb.max[1] - pb.min[1]];
    if (fitsXY(size[0], size[1])) return [p];
    cutXY = true;
    const opts = [[0, 1], [1, 0]].map(([i, j]) => ({ n: [ceil(size[0] / bed[i]), ceil(size[1] / bed[j])], len: [bed[i], bed[j]] }));
    const pick = opts.reduce((a, b) => (a.n[0] * a.n[1] <= b.n[0] * b.n[1] ? a : b));
    const axis = pick.n[0] > 1 ? 0 : 1;
    const n = pick.n[axis];
    // Slide each cut (as far as the bed allows) to keep it 10 mm clear of the rail screws.
    const slack = Math.max(0, Math.min(20, (pick.len[axis] - size[axis] / n) / 2));
    const cuts = evenCuts(pb.min[axis], pb.max[axis], n).map((c) => {
      let best = c;
      let bestGap = -1;
      for (let d = 0; d <= slack; d += 0.5) {
        for (const x of d ? [c - d, c + d] : [c]) {
          const gap = Math.min(10, ...avoid.map((q) => Math.abs(q[axis] - x)));
          if (gap > bestGap + 1e-9) {
            best = x;
            bestGap = gap;
          }
        }
      }
      return best;
    });
    let q = p;
    for (const c of cuts) q = addPins(s, q, axis as 0 | 1, c, tally);
    let parts = [q];
    for (const c of cuts) {
      const normal: [number, number, number] = [0, 0, 0];
      normal[axis] = 1;
      parts = parts.flatMap((r) => r.splitByPlane(normal, c).map((x) => s.keep(x)).reverse().filter((x) => !x.isEmpty()));
    }
    return parts.flatMap(splitXY);
  };
  pieces = pieces.flatMap(splitXY);
  if (cutXY) {
    notes.push(`The ${label} profile is larger than the bed, so it is also cut front-to-back or top-to-bottom. Glue those seams with the filament pins.`);
  }
  return pieces;
}

export const ceil = (v: number) => Math.max(1, Math.ceil(v - 1e-6));

export function evenCuts(min: number, max: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < n; i++) out.push(min + ((max - min) * i) / n);
  return out;
}

/**
 * Internal flange lugs at each across-width cut, one round each M3 bolt. The bolts pull the
 * sections together and line them up, so a flange all the way round would only add plastic.
 */
export function addFlanges(s: Scope, body: Manifold, shell: Shell, keepout: V2[][], cuts: number[], tally: Tally, inserts = false): Manifold {
  const FLANGE = 9; // how far a lug reaches into the case
  const HALF = 6; // lug thickness either side of the cut
  const LUG = 20; // lug length along the wall: 5.8 mm of plastic each side of the bolt-head pocket
  const band = wallBand(s, shell);
  const inside = polygon(s, shell.envelope);
  // Where lugs may go: a band inside the walls, clear of the rails, modules and PSU space.
  let ring = s.keep(s.keep(s.keep(band.offset(FLANGE, 'Miter')).intersect(inside)).subtract(band));
  if (keepout.length) ring = s.keep(ring.subtract(s.keep(union(s, keepout.map((k) => polygon(s, k))).offset(0.5, 'Miter'))));
  const boltZone = contours(s.keep(ring.offset(-3.6, 'Round')));
  const pts: V2[] = [];
  const lugs: CrossSection[] = [];
  for (const w of shell.walls) {
    const n = Math.max(1, Math.floor(w.length / 70));
    for (let k = 0; k < n; k++) {
      const at = ((k + 0.5) * w.length) / n;
      const p = add(w.origin, add(mul(w.e, at), mul(w.n, -FLANGE / 2)));
      if (!pointInside(boltZone, p)) continue;
      pts.push(p);
      lugs.push(polygon(s, frameRect(w.origin, w.e, w.n, at - LUG / 2, at + LUG / 2, -FLANGE - 1, 1)));
    }
  }
  if (!pts.length) return body;
  const flange = s.keep(union(s, lugs).intersect(ring));
  // Each section prints with its flange face up, so the flange's far side would be a flat
  // 9 mm ledge in mid-air. A chamfer back to the wall, a little steeper than 45°, lets it
  // print without support.
  const CHAMFER = FLANGE * 1.25;
  const chamfer = flangeChamfer(s, band, flange, FLANGE, CHAMFER);
  const mirrored = s.keep(chamfer.mirror([0, 0, 1]));
  let out = body;
  for (const c of cuts) {
    const lug = s.keep(s.keep(flange.extrude(2 * HALF)).translate([0, 0, c - HALF]));
    out = s.keep(out.add(unionSolids(s, [lug, s.keep(mirrored.translate([0, 0, c - HALF])), s.keep(chamfer.translate([0, 0, c + HALF]))])));
  }
  if (inserts) tally.flangeInserts += pts.length * cuts.length;
  else tally.flangeBolts += pts.length * cuts.length;
  const holes: Manifold[] = [];
  const POCKET = 4.2; // room for the bolt head, nut and a nut driver through the stepped underside
  for (const c of cuts) {
    for (const p of pts) {
      if (inserts) {
        // A screw down through the upper lug into a heat-set insert melted into the lower one,
        // from the seam face: no nut to hold, and it comes apart as often as you like.
        holes.push(s.keep(s.keep(mf().Manifold.cylinder(HALF + 1, M3.clearance / 2, -1, 24)).translate([p[0], p[1], c - 0.5])));
        holes.push(s.keep(s.keep(mf().Manifold.cylinder(M3.insertDepth + 0.5, M3.insertHole / 2, -1, 24)).translate([p[0], p[1], c - M3.insertDepth - 0.5])));
        holes.push(s.keep(s.keep(mf().Manifold.cylinder(CHAMFER + 1, POCKET, -1, 24)).translate([p[0], p[1], c + HALF])));
        continue;
      }
      holes.push(s.keep(s.keep(mf().Manifold.cylinder(2 * HALF + 2, M3.clearance / 2, -1, 24)).translate([p[0], p[1], c - HALF - 1])));
      for (const z of [c - HALF - CHAMFER - 1, c + HALF]) {
        holes.push(s.keep(s.keep(mf().Manifold.cylinder(CHAMFER + 1, POCKET, -1, 24)).translate([p[0], p[1], z])));
      }
    }
  }
  if (holes.length) out = s.keep(out.subtract(unionSolids(s, holes)));
  return out;
}

/**
 * The flange's chamfer, from z = 0 (full flange) to z = height (nothing): every point
 * whose distance from a wall face is at most reach·(1 − z/height). Built as a roof-shaped wedge
 * over each edge of the wall band, then trimmed to the flange (which already keeps out
 * of rails, modules and the PSU space).
 */
function flangeChamfer(s: Scope, band: CrossSection, flange: CrossSection, reach: number, height: number): Manifold {
  const M = mf().Manifold;
  const wedges: Manifold[] = [];
  for (const poly of contours(band)) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const e: V2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const nn: V2 = [-e[1], e[0]];
      const a1 = add(a, mul(e, -0.5));
      const b1 = add(b, mul(e, 0.5));
      const pts: [number, number, number][] = [
        [...add(a1, mul(nn, reach)), 0], [...add(a1, mul(nn, -reach)), 0],
        [...add(b1, mul(nn, reach)), 0], [...add(b1, mul(nn, -reach)), 0],
        [...a1, height], [...b1, height],
      ];
      wedges.push(s.keep(M.hull(pts)));
    }
  }
  const roof = unionSolids(s, wedges);
  return s.keep(roof.intersect(s.keep(flange.extrude(height))));
}

/** Pin holes across a cut plane perpendicular to x (axis 0), y (axis 1) or z (axis 2, across the width). */
export function addPins(s: Scope, body: Manifold, axis: 0 | 1 | 2, c: number, tally: Tally): Manifold {
  // Rotate so the cut axis becomes z, slice there, drill, rotate back.
  const rot: [number, number, number] = axis === 0 ? [0, -90, 0] : axis === 1 ? [90, 0, 0] : [0, 0, 0];
  const back: [number, number, number] = axis === 0 ? [0, 90, 0] : axis === 1 ? [-90, 0, 0] : [0, 0, 0];
  const turned = axis === 2 ? body : s.keep(body.rotate(rot));
  const section = s.keep(turned.slice(c));
  // Pins sit at least 0.5 mm in from each face, so they fit in walls of 3 mm and up.
  const zone = contours(s.keep(section.offset(-(PIN.hole / 2 + 0.5), 'Round')));
  const holes: Manifold[] = [];
  for (const poly of zone) {
    let run = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (i === 0 || run > 35) {
        holes.push(s.keep(s.keep(mf().Manifold.cylinder(PIN.depth * 2, PIN.hole / 2, -1, 16)).translate([p[0], p[1], c - PIN.depth])));
        run = 0;
      }
      run += l;
    }
  }
  if (!holes.length) return body;
  tally.pins += holes.length;
  const drilled = s.keep(turned.subtract(unionSolids(s, holes)));
  return axis === 2 ? drilled : s.keep(drilled.rotate(back));
}

/**
 * The finger joint's fingers in the profile: alternate stretches of each wall, FINGER.width long,
 * full thickness, starting a finger's width in from each end (the corners belong to both walls).
 */
function fingerRegion(s: Scope, shell: Shell, band: CrossSection): CrossSection {
  const parts: CrossSection[] = [];
  for (const w of shell.walls) {
    const usable = w.length - 2 * FINGER.width;
    if (usable < FINGER.width) continue;
    // An odd number of stretches, so both ends of a wall are fingers.
    const n = Math.max(1, Math.floor(usable / FINGER.width) | 1);
    const step = usable / n;
    for (let k = 0; k < n; k += 2) {
      const a = FINGER.width + k * step;
      parts.push(polygon(s, wallSection(w, a, a + step)));
    }
  }
  return parts.length ? s.keep(union(s, parts).intersect(band)) : s.keep(band.offset(-1000, 'Miter'));
}

export function pointInside(polys: V2[][], p: V2): boolean {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

/**
 * Rotates a piece into a printable orientation and drops it on the bed.
 * Body pieces print with the profile flat (width vertical); rails lie flat.
 */
export function orientForPrint(s: Scope, m: Manifold, cfg: CaseConfig, flip = false): Pick<SolidPart, 'print' | 'size' | 'fits' | 'volume' | 'footprint' | 'turn'> {
  let o = m;
  let turn = 0;
  if (flip) o = s.keep(o.rotate([180, 0, 0]));
  let bb = o.boundingBox();
  let size: [number, number, number] = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  const { bedX, bedY, bedZ } = cfg.print;
  if ((size[0] > bedX || size[1] > bedY) && size[1] <= bedX && size[0] <= bedY) {
    o = s.keep(o.rotate([0, 0, 90]));
    turn = 90;
    bb = o.boundingBox();
    size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  }
  // Long, narrow parts (rail segments) can go corner to corner.
  for (let deg = 5; deg < 90 && (size[0] > bedX || size[1] > bedY); deg += 1) {
    const turned = s.keep(o.rotate([0, 0, deg]));
    const tb = turned.boundingBox();
    if (tb.max[0] - tb.min[0] <= bedX && tb.max[1] - tb.min[1] <= bedY) {
      o = turned;
      turn += deg;
      bb = tb;
      size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
    }
  }
  o = s.keep(o.translate([-bb.min[0], -bb.min[1], -bb.min[2]]));
  const print = meshData(o);
  const xy: V2[] = [];
  for (let i = 0; i < print.positions.length; i += 3) xy.push([print.positions[i], print.positions[i + 1]]);
  return { print, size, fits: size[0] <= bedX && size[1] <= bedY && size[2] <= bedZ, volume: o.volume(), footprint: convexHull(xy), turn };
}

/** Depth of the slot under the printed rail's nut channel that takes screw tips. */
const SCREW_RELIEF = 3;

/** Longest bar `w` wide that lies on an a × b bed, straight or at an angle. */
export function railLengthOnBed(a: number, b: number, w: number): number {
  let best = Math.max(a, b);
  for (let deg = 1; deg < 90; deg += 1) {
    const r = (deg * Math.PI) / 180;
    best = Math.max(best, Math.min((a - w * Math.sin(r)) / Math.cos(r), (b - w * Math.cos(r)) / Math.sin(r)));
  }
  return best;
}

/**
 * One printed rail, split into segments that fit the bed. Coordinates:
 * x along the rail, y across its 10 mm face, z up with the module side on top.
 */
export function printedRailSegments(s: Scope, cfg: CaseConfig, W: number): Manifold[] {
  const spec = RAILS.printed;
  const w = spec.width;
  const h = spec.height;
  const M = mf().Manifold;
  let bar = s.keep(M.cube([W, w, h]));
  const cuts: Manifold[] = [];
  if (cfg.printedRailStyle === 'nuts') {
    const skin = 2;
    cuts.push(s.keep(M.cube([W + 2, M3.slotWidth + 0.1, skin + 2]).translate([-1, (w - M3.slotWidth - 0.1) / 2, h - skin])));
    cuts.push(s.keep(M.cube([W + 2, M3.squareNut, M3.squareNutThick]).translate([-1, (w - M3.squareNut) / 2, h - skin - M3.squareNutThick])));
    // Room under the nuts for screw tips: an M3 × 8 through a 1.6 mm panel reaches 6.4 mm in.
    cuts.push(s.keep(M.cube([W + 2, M3.slotWidth + 0.1, SCREW_RELIEF + 0.1]).translate([-1, (w - M3.slotWidth - 0.1) / 2, h - skin - M3.squareNutThick - SCREW_RELIEF])));
  } else {
    // Pilot holes near the ends stop 1 mm above the heat-set insert pockets instead of breaking into them.
    const pocketTop = h - spec.endHoleDepth + M3.insertHole / 2;
    const nearEnd = (x: number) => x - M3.tapHole / 2 < M3.insertDepth + 1.5 || x + M3.tapHole / 2 > W - M3.insertDepth - 1.5;
    for (let x = MODULE_HOLE_X; x <= W - 2.5; x += HP_MM) {
      if (x < 6 || x > W - 6) continue;
      const depth = nearEnd(x) ? h - pocketTop - 1 : 7.9;
      cuts.push(s.keep(s.keep(M.cylinder(depth + 0.1, M3.tapHole / 2, -1, 16)).translate([x, w / 2, h - depth])));
    }
  }
  // Heat-set inserts in both ends for the side-panel screws.
  const endZ = h - spec.endHoleDepth;
  const insert = (x: number, dir: 1 | -1) =>
    s.keep(s.keep(s.keep(M.cylinder(M3.insertDepth + 1, M3.insertHole / 2, -1, 24)).rotate([0, 90 * dir, 0])).translate([x, w / 2, endZ]));
  cuts.push(insert(-1, 1), insert(W + 1, -1));
  bar = s.keep(bar.subtract(unionSolids(s, cuts)));

  // Cut at the joints with a glued scarf: a long joint running diagonally across the rail's width
  // (a vertical face, so it prints without overhangs), blunted at both tips so neither is a
  // feather edge. Its glue face is about four times a butt joint's, and it sits on a support.
  const joints = railJoints(cfg, W);
  const pieces: Manifold[] = [];
  let rest = bar;
  for (const c of joints) {
    const left = s.keep(s.keep(polygon(s, [
      [-10, -1], [c - SCARF / 2, -1], [c - SCARF / 2, SCARF_NIB], [c + SCARF / 2, w - SCARF_NIB], [c + SCARF / 2, w + 1], [-10, w + 1],
    ]).extrude(h + 2)).translate([0, 0, -1]));
    pieces.push(s.keep(rest.intersect(left)));
    rest = s.keep(rest.subtract(left));
  }
  pieces.push(rest);
  return pieces.filter((p) => !p.isEmpty());
}

/** Length of the scarf joint in printed rails, along the rail, and the blunt end left at each tip. */
export const SCARF = 32;
const SCARF_NIB = 1.2;

/**
 * Where printed rails are cut so every segment, scarf ends and all, fits the bed (straight or
 * corner to corner): as few joints as that takes, or a few more if that prints them on fewer
 * plates, each between two mounting holes and, when
 * supports go under them, slid by whole HP clear of back-wall connectors. Empty when one piece fits.
 */
export function railJoints(cfg: CaseConfig, W: number): number[] {
  if (cfg.rail !== 'printed') return [];
  const w = RAILS.printed.width;
  const maxLen = railLengthOnBed(cfg.print.bedX - 6, cfg.print.bedY - 6, w);
  if (W <= maxLen) return [];
  let nMin = 2;
  while (W / nMin + SCARF > maxLen && nMin < 12) nMin++;
  // A joint or two more can save whole plates: segments short enough to lie straight pack many
  // to a plate, where long ones go corner to corner a couple at a time. Fewest plates, then
  // fewest joints.
  const A = cfg.print.bedX - 2 * PLATE_EDGE;
  const B = cfg.print.bedY - 2 * PLATE_EDGE;
  const copies = cfg.rows.length * 2;
  const platesFor = (k: number) => {
    const len = W / k + SCARF;
    const perPlate = len <= Math.max(A, B)
      ? Math.floor((Math.max(A, B) + PLATE_GAP) / (len + PLATE_GAP)) * Math.floor((Math.min(A, B) + PLATE_GAP) / (w + PLATE_GAP))
      : diagonalLayout(A, B, len, w).length;
    return perPlate ? Math.ceil((copies * k) / perPlate) : Infinity;
  };
  let n = nMin;
  for (let k = nMin + 1; k <= nMin + 3; k++) if (platesFor(k) < platesFor(n)) n = k;
  const busy = cfg.supports === 'auto' ? backWallBusy(cfg, cfg.build === 'laser' ? cfg.laser.thickness : cfg.print.wall) : [];
  const mid = (k: number) => MODULE_HOLE_X + HP_MM / 2 + k * HP_MM;
  return Array.from({ length: n - 1 }, (_, i) => {
    const k0 = Math.round(((W * (i + 1)) / n - MODULE_HOLE_X - HP_MM / 2) / HP_MM);
    for (let d = 0; d <= 8; d++) {
      for (const k of d ? [k0 - d, k0 + d] : [k0]) {
        const x = mid(k);
        if (!busy.some(([a, b]) => x > a && x < b)) return x;
      }
    }
    return mid(k0);
  });
}
