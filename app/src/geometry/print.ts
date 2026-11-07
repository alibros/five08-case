// 3D-print bodies: solid case shells split to fit the bed, joints at the seams, printed rails.
import type { CrossSection, Manifold } from 'manifold-3d';
import * as THREE from 'three';
import type { CaseConfig } from '../model/config';
import { FINGER, HP_MM, M3, MODULE_HOLE_X, PIN, RAILS, TONGUE, TONGUE_MIN_WALL, railSpec, tongueInset } from '../model/specs';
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
  avoid: V2[] = [], avoidZ: [number, number][] = [], report?: { ignored: boolean; axes?: Set<number> },
  windows?: (cutsZ: number[], xy: { axis: 0 | 1; cuts: number[] } | null) => Manifold | null,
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
  // axis at a time, so a section that already fits isn't sliced into slivers. These seams get the
  // same joint as the across-width ones, in the walls (see `profileSeamJoint`); the side panels,
  // which print flat on the bed, get filament pins to line them up.
  // Room on the bed for what stands out of a section: the side-panel fingers (and a wall tongue, which is shorter).
  const reach = joint === 'pins' ? 0 : FINGER.depth + 1;
  const fitsXY = (x: number, y: number) => (x <= bed[0] && y <= bed[1]) || (x <= bed[1] && y <= bed[0]);
  // How far the across-width joint reaches either side of its seam: these joints keep out of it.
  const zMargin = 1 + (joint === 'finger' ? FINGER.depth + FINGER.gap : joint === 'tongue' ? TONGUE + 0.4 : joint === 'pins' ? 0 : LUG_HALF + LUG_REACH * 1.25 + 1);
  const sideT = cfg.print.side;
  let cutXY = false;
  const usedXY = new Set<string>();
  // Where a section too big for the bed is cut across the profile: along whichever axis takes
  // fewest pieces, evenly, each cut slid (as far as the bed allows) 10 mm clear of the rail screws.
  // The same for every section, since they share the profile.
  const planXY = (pb: { min: number[]; max: number[] }): { axis: 0 | 1; cuts: number[]; n: number } | null => {
    const size = [pb.max[0] - pb.min[0], pb.max[1] - pb.min[1]];
    if (fitsXY(size[0], size[1])) return null;
    const opts = [[0, 1], [1, 0]].map(([i, j]) => ({ n: [ceil(size[0] / (bed[i] - reach)), ceil(size[1] / (bed[j] - reach))], len: [bed[i] - reach, bed[j] - reach] }));
    const pick = opts.reduce((a, b) => (a.n[0] * a.n[1] <= b.n[0] * b.n[1] ? a : b));
    const axis = (pick.n[0] > 1 ? 0 : 1) as 0 | 1;
    const n = pick.n[axis];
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
    return { axis, cuts, n };
  };
  // Windows go in once the seams are known, so they keep clear of the joints.
  const win = windows?.(cutsZ, planXY(bb));
  if (win) pieces = pieces.map((p) => s.keep(p.subtract(win)));
  const splitXY = (p: Manifold): Manifold[] => {
    const plan = planXY(p.boundingBox());
    if (!plan) return [p];
    const pb = p.boundingBox();
    cutXY = true;
    const { axis, cuts } = plan;
    report?.axes?.add(axis);
    // The stretch across the width the joint runs (clear of the side panels and the across-width
    // joints), and which end is down as the piece prints (the right-hand end prints upside down).
    const leftEnd = pb.min[2] < bb.min[2] + 0.5;
    const rightEnd = pb.max[2] > bb.max[2] - 0.5;
    const seamNear = (z: number) => cutsZ.reduce((a, c) => (Math.abs(c - z) < Math.abs(a - z) ? c : a), Infinity);
    const span: SeamSpan = {
      lo: leftEnd ? bb.min[2] + sideT : seamNear(pb.min[2]) + zMargin,
      hi: rightEnd ? bb.max[2] - sideT : seamNear(pb.max[2]) - zMargin,
      downAtHi: rightEnd && !leftEnd,
    };
    // The chosen joint in the walls, and fingers in the plane of each side panel (the panels carry
    // the case, so they must interlock too); pins wherever neither fits, or for the pins joint.
    const walls = joint === 'pins' || span.hi - span.lo < 30 ? cuts.map(() => null) : cuts.map((c) => profileSeamJoint(s, shell, keepout, joint, axis, c, span, tally));
    const panelZ: [number, number][] = [
      ...(leftEnd ? [[bb.min[2], bb.min[2] + sideT] as [number, number]] : []),
      ...(rightEnd ? [[bb.max[2] - sideT, bb.max[2]] as [number, number]] : []),
    ];
    const sides = joint === 'pins' || !panelZ.length ? cuts.map(() => null) : cuts.map((c) => sideFingers(s, shell, axis, c, panelZ, avoid));
    const inWalls = (z: number) => z > span.lo - 1 && z < span.hi + 1;
    let q = p;
    cuts.forEach((c, k) => {
      if (walls[k] && sides[k]) return;
      q = addPins(s, q, axis, c, tally, walls[k] ? (z) => !inWalls(z) : sides[k] ? inWalls : undefined);
    });
    const joints = cuts.map((_, k) => {
      const list: SeamJoint[] = [walls[k], sides[k]].filter((j): j is SeamJoint => !!j);
      if (!list.length) return null;
      const all = (key: 'add' | 'cut' | 'lugs') => {
        const ms = list.flatMap((j) => (j[key] ? [j[key]!] : []));
        return ms.length ? unionSolids(s, ms) : undefined;
      };
      return { add: all('add'), cut: all('cut'), lugs: all('lugs') };
    });
    for (const j of joints) if (j?.lugs) q = s.keep(q.add(j.lugs));
    const whole = q;
    for (const j of joints) if (j?.cut) q = s.keep(q.subtract(j.cut));
    let parts = [q];
    for (const c of cuts) {
      const normal: [number, number, number] = [0, 0, 0];
      normal[axis] = 1;
      parts = parts.flatMap((r) => r.splitByPlane(normal, c).map((x) => s.keep(x)).reverse().filter((x) => !x.isEmpty()));
    }
    // Fingers or a tongue join the piece just below their seam; only where there is material (not through a hole).
    joints.forEach((j, k) => {
      if (!j?.add) return;
      const i = parts.findIndex((r) => Math.abs(r.boundingBox().max[axis] - cuts[k]) < 0.6);
      if (i >= 0) parts[i] = s.keep(parts[i].add(s.keep(j.add.intersect(whole))));
    });
    if (walls.some(Boolean)) usedXY.add(joint);
    if (sides.some(Boolean)) usedXY.add('sides');
    if (cuts.some((_, k) => !walls[k] || !sides[k])) usedXY.add('pins');
    return parts.flatMap(splitXY);
  };
  pieces = pieces.flatMap(splitXY);
  if (cutXY) {
    const how = usedXY.has('finger') ? 'fingers across each wall, angled at 45° so they print without support (slide each pair together along that angle before joining the halves)'
      : usedXY.has('tongue') ? 'a tongue running up each wall into a groove'
      : usedXY.has('flange') ? 'bolted lugs inside the walls (M3 bolts and nuts)'
      : usedXY.has('inserts') ? 'lugs inside the walls with M3 screws into heat-set inserts'
      : 'filament pins';
    const sides = usedXY.has('sides') ? ', and fingers in the plane of each side panel between the walls' : '';
    const glue = joint === 'flange' || joint === 'inserts' ? 'Glue the side-panel fingers if the case need not come apart.' : 'Glue them (CA or epoxy) and clamp.';
    notes.push(`The ${label} profile is larger than the bed, so it is also cut front-to-back or top-to-bottom. Those seams are joined with ${how}${sides}. ${glue}`);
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

/** A joint on a cut across the profile: `add` joins the piece below the cut, `cut` comes out of the piece above, `lugs` go on both before the cut. */
type SeamJoint = { add?: Manifold; cut?: Manifold; lugs?: Manifold };

/** Where a joint across the profile runs across the width, and which end of it is down as it prints. */
interface SeamSpan {
  lo: number;
  hi: number;
  downAtHi: boolean;
}

/** Joint lug sizes, shared by the across-width flanges and the lugs on profile seams. */
const LUG_REACH = 9; // how far a lug reaches into the case
const LUG_HALF = 6; // lug thickness either side of the cut

/**
 * The chosen joint on a cut across the profile (perpendicular to x, axis 0, or y, axis 1, at c),
 * in the walls it crosses: `add` joins the piece below the cut, `cut` comes out of the piece above,
 * `lugs` are added to both before the cut. Null when no wall here can take it.
 */
function profileSeamJoint(
  s: Scope, shell: Shell, keepout: V2[][], joint: string, axis: 0 | 1, c: number, span: SeamSpan, tally: Tally,
): { add?: Manifold; cut?: Manifold; lugs?: Manifold } | null {
  if (joint === 'tongue') {
    const t = wallTongues(s, shell, axis, c, span.lo, span.hi, span.downAtHi);
    return t && { add: t.tongue, cut: t.groove };
  }
  if (joint === 'finger') return wallFingers(s, shell, axis, c, span);
  if (joint === 'flange' || joint === 'inserts') return seamLugs(s, shell, keepout, axis, c, span, tally, joint === 'inserts');
  return null;
}

/** A wall the cut crosses: where along it, and helpers to place points in its frame. */
function crossings(shell: Shell, axis: 0 | 1, c: number, room: number) {
  return shell.walls.flatMap((w) => {
    const ea = w.e[axis];
    // Walls running along the cut have nothing to join across it.
    if (Math.abs(ea) < 0.35) return [];
    const dir = Math.sign(ea);
    const crossAt = (nn: number) => (c - w.origin[axis] - w.n[axis] * nn) / ea;
    const at = (u: number, nn: number) => add(w.origin, add(mul(w.e, u), mul(w.n, nn)));
    // A quad across the wall from depth n0 to n1, from `back` behind the cut to `out` past it (along the wall).
    const quad = (n0: number, n1: number, back: number, out: number) =>
      [at(crossAt(n0) - back * dir, n0), at(crossAt(n0) + out * dir, n0), at(crossAt(n1) + out * dir, n1), at(crossAt(n1) - back * dir, n1)];
    const ok = [-1, w.thickness + 1].every((nn) => crossAt(nn) - room > 0 && crossAt(nn) + room < w.length);
    return ok ? [{ w, crossAt, at, quad }] : [];
  });
}

const prismPts = (pts: V2[], z0: number, z1: number): [number, number, number][] =>
  pts.flatMap((p) => [[p[0], p[1], z0], [p[0], p[1], z1]] as [number, number, number][]);

/**
 * Fingers across each wall the cut crosses: alternate stretches across the width, full wall
 * thickness, standing FINGER.depth out along the wall from the piece below the cut. They lean at
 * 45° (rising as they reach out, from the end that is down as the piece prints), so neither the
 * fingers nor the roofs of their notches overhang; the pieces slide together along that lean.
 */
function wallFingers(s: Scope, shell: Shell, axis: 0 | 1, c: number, span: SeamSpan): { add: Manifold; cut: Manifold } | null {
  const D = FINGER.depth;
  const g = FINGER.gap;
  const lean = span.downAtHi ? -1 : 1;
  const from = span.lo + (lean < 0 ? D + g : 0);
  const to = span.hi - (lean > 0 ? D + g : 0);
  const usable = to - from;
  if (usable < FINGER.width) return null;
  const count = Math.max(1, Math.floor(usable / FINGER.width) | 1);
  const step = usable / count;
  const fingers: Manifold[] = [];
  const notches: Manifold[] = [];
  for (const x of crossings(shell, axis, c, D + 2)) {
    const t = x.w.thickness;
    for (let k = 0; k < count; k += 2) {
      const z0 = from + k * step;
      const z1 = z0 + step;
      // A parallelogram along the wall: from 0.5 mm inside the lower piece out to D, rising 1:1.
      fingers.push(s.keep(mf().Manifold.hull([
        ...prismPts(x.quad(0, t, 0.5, -0.49), z0 - lean * 0.5, z1 - lean * 0.5),
        ...prismPts(x.quad(0, t, -D + 0.01, D), z0 + lean * D, z1 + lean * D),
      ])));
      notches.push(s.keep(mf().Manifold.hull([
        ...prismPts(x.quad(-0.5, t + 0.5, 0.01, 0), z0 - g, z1 + g),
        ...prismPts(x.quad(-0.5, t + 0.5, -(D + g) + 0.01, D + g), z0 - g + lean * (D + g), z1 + g + lean * (D + g)),
      ])));
    }
  }
  if (!fingers.length) return null;
  return { add: unionSolids(s, fingers), cut: unionSolids(s, notches) };
}

/**
 * Fingers in the plane of the side panels across a cut through the profile: alternate stretches up
 * the seam, between the walls and clear of the rail screws, full panel thickness, standing
 * FINGER.depth out of the piece below the cut. They print flat like the panel, and let the pieces
 * slide together straight or at the wall fingers' 45°.
 */
function sideFingers(s: Scope, shell: Shell, axis: 0 | 1, c: number, panelZ: [number, number][], avoid: V2[]): { add: Manifold; cut: Manifold } | null {
  const D = FINGER.depth;
  const g = FINGER.gap;
  const zone = s.keep(polygon(s, shell.envelope).offset(-1.5, 'Miter'));
  const keep = avoid.length ? s.keep(zone.subtract(union(s, avoid.map((p) => s.keep(s.keep(mf().CrossSection.circle(5)).translate(p)))))) : zone;
  const polys = contours(keep);
  const other = 1 - axis;
  const at = (t: number, along: number): V2 => (axis === 0 ? [along, t] : [t, along]);
  // Stretches of the seam line where a finger and its notch both fit.
  const all = polys.flat();
  const lo = Math.min(...all.map((p) => p[other]));
  const hi = Math.max(...all.map((p) => p[other]));
  const runs: [number, number][] = [];
  let start: number | null = null;
  for (let t = lo; t <= hi + 0.5; t += 0.5) {
    const ok = t <= hi && [c - 1, c, c + D + g + 0.5].every((x) => pointInside(polys, at(t, x)));
    if (ok && start === null) start = t;
    if (!ok && start !== null) {
      runs.push([start, t - 0.5]);
      start = null;
    }
  }
  const fingers: Manifold[] = [];
  const notches: Manifold[] = [];
  const M = mf().Manifold;
  const box = (t0: number, t1: number, x0: number, x1: number, z0: number, z1: number) => {
    const [p, q] = [at(t0, x0), at(t1, x1)];
    const min: [number, number, number] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), z0];
    return s.keep(s.keep(M.cube([Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), z1 - z0])).translate(min));
  };
  for (const [a, b] of runs) {
    const len = b - a;
    if (len < 1.5 * FINGER.width) continue;
    const n = Math.max(1, Math.floor(len / FINGER.width) | 1);
    const step = len / n;
    for (let k = 0; k < n; k += 2) {
      const t0 = a + k * step;
      const t1 = t0 + step;
      for (const [z0, z1] of panelZ) {
        fingers.push(box(t0, t1, c - 0.5, c + D, z0 - 0.5, z1 + 0.5));
        // From a little behind the cut: a face on the cut plane itself confuses the split.
        notches.push(box(t0 - g, t1 + g, c - 0.3, c + D + g, z0 - 1, z1 + 1));
      }
    }
  }
  if (!fingers.length) return null;
  return { add: unionSolids(s, fingers), cut: unionSolids(s, notches) };
}

/**
 * Lugs inside each wall the cut crosses, one each side of it, held by an M3 bolt (or a screw into
 * a heat-set insert) along the cut: a few across the width. Bevelled underneath (as the piece
 * prints) so they need no support; kept out of the rails, modules and power.
 */
function seamLugs(s: Scope, shell: Shell, keepout: V2[][], axis: 0 | 1, c: number, span: SeamSpan, tally: Tally, inserts: boolean): { lugs: Manifold; cut: Manifold } | null {
  const band = wallBand(s, shell);
  const inside = polygon(s, shell.envelope);
  let ring = s.keep(s.keep(s.keep(band.offset(LUG_REACH, 'Miter')).intersect(inside)).subtract(band));
  if (keepout.length) ring = s.keep(ring.subtract(s.keep(union(s, keepout.map((k) => polygon(s, k))).offset(0.5, 'Miter'))));
  const boltZone = contours(s.keep(ring.offset(-3.6, 'Round')));
  const slab = polygon(s, axis === 0
    ? [[c - LUG_HALF, -1e4], [c + LUG_HALF, -1e4], [c + LUG_HALF, 1e4], [c - LUG_HALF, 1e4]]
    : [[-1e4, c - LUG_HALF], [1e4, c - LUG_HALF], [1e4, c + LUG_HALF], [-1e4, c + LUG_HALF]]);
  const LUG = 20;
  const chamfer = LUG_REACH * 1.25;
  const n = Math.max(1, Math.floor((span.hi - span.lo - chamfer) / 70));
  const lugs: Manifold[] = [];
  const holes: Manifold[] = [];
  const M = mf().Manifold;
  // Turns a cylinder made along z to lie along the cut's axis.
  const alongAxis = (m: Manifold) => s.keep(m.rotate(axis === 0 ? [0, 90, 0] : [-90, 0, 0]));
  for (const x of crossings(shell, axis, c, LUG_HALF + 2)) {
    const bolt = x.at(x.crossAt(0), -LUG_REACH / 2);
    if (!pointInside(boltZone, bolt)) continue;
    // The lug: the ring near this crossing, both sides of the cut.
    const near = s.keep(s.keep(mf().CrossSection.circle(LUG_REACH + 4)).translate(bolt));
    const shape = s.keep(s.keep(ring.intersect(slab)).intersect(near));
    if (shape.isEmpty()) continue;
    const pts = contours(shape).flat();
    const root = contours(s.keep(shape.intersect(s.keep(band.offset(0.8, 'Miter'))))).flat();
    if (!root.length) continue;
    for (let k = 0; k < n; k++) {
      const zc = span.lo + chamfer / 2 + ((k + 0.5) * (span.hi - span.lo - chamfer)) / n;
      const z0 = Math.max(span.lo, zc - LUG / 2 - (span.downAtHi ? 0 : chamfer));
      const z1 = Math.min(span.hi, zc + LUG / 2 + (span.downAtHi ? chamfer : 0));
      // Full size away from the down end, narrowing to the wall over `chamfer` towards it.
      const hull = s.keep(M.hull(span.downAtHi
        ? [...prismPts(pts, z0, z1 - chamfer), ...prismPts(root, z0, z1)]
        : [...prismPts(pts, z0 + chamfer, z1), ...prismPts(root, z0, z1)]));
      lugs.push(s.keep(hull.intersect(s.keep(s.keep(shape.extrude(z1 - z0)).translate([0, 0, z0])))));
      const zb = (z0 + z1) / 2 + (span.downAtHi ? -chamfer / 2 : chamfer / 2);
      const place = (m: Manifold, from: number) => {
        const o: [number, number, number] = [bolt[0], bolt[1], zb];
        o[axis] = from;
        return s.keep(alongAxis(m).translate(o));
      };
      if (inserts) {
        // A screw from the upper lug into an insert melted into the lower one, from the seam face.
        holes.push(place(M.cylinder(LUG_HALF + 1, M3.clearance / 2, -1, 24), c - 0.5));
        holes.push(place(M.cylinder(M3.insertDepth + 0.5, M3.insertHole / 2, -1, 24), c - M3.insertDepth));
        tally.flangeInserts += 1;
      } else {
        holes.push(place(M.cylinder(2 * LUG_HALF + 2, M3.clearance / 2, -1, 24), c - LUG_HALF - 1));
        tally.flangeBolts += 1;
      }
    }
  }
  if (!lugs.length) return null;
  return { lugs: unionSolids(s, lugs), cut: unionSolids(s, holes) };
}

/**
 * Tongues for a cut across the profile (perpendicular to x, axis 0, or y, axis 1, at c): one along
 * each wall the cut crosses, standing TONGUE out along the wall from the piece below the cut, inset
 * from both wall faces, and running across the width from lo to hi. Its bottom end (as the piece
 * prints) is bevelled at 45° so it needs no support. The groove is the same, a little bigger.
 */
export function wallTongues(s: Scope, shell: Shell, axis: 0 | 1, c: number, lo: number, hi: number, downAtHi: boolean): { tongue: Manifold; groove: Manifold } | null {
  const tongues: Manifold[] = [];
  const grooves: Manifold[] = [];
  for (const w of shell.walls) {
    const ea = w.e[axis];
    // Walls running along the cut have nothing to join across it.
    if (Math.abs(ea) < 0.35) continue;
    const t = w.thickness;
    const inset = tongueInset(t);
    const dir = Math.sign(ea);
    // Where the cut crosses the wall at a depth nn into it, measured along the wall.
    const crossAt = (nn: number) => (c - w.origin[axis] - w.n[axis] * nn) / ea;
    const at = (u: number, nn: number) => add(w.origin, add(mul(w.e, u), mul(w.n, nn)));
    const quad = (n0: number, n1: number, back: number, out: number) =>
      [at(crossAt(n0) - back * dir, n0), at(crossAt(n0) + out * dir, n0), at(crossAt(n1) + out * dir, n1), at(crossAt(n1) - back * dir, n1)];
    const fits = [inset - 0.15, t - inset + 0.15].every((nn) => {
      const u = crossAt(nn);
      return u - TONGUE - 1 > 0 && u + TONGUE + 1 < w.length;
    });
    if (!fits) continue;
    const prism = (pts: V2[], z0: number, z1: number): [number, number, number][] => pts.flatMap((p) => [[p[0], p[1], z0], [p[0], p[1], z1]] as [number, number, number][]);
    // The tongue: its full length clear of the bevel, and a sliver at the seam down to the bottom end.
    const full = quad(inset, t - inset, 0.5, TONGUE);
    const root = quad(inset, t - inset, 0.5, 0.05);
    const pts = downAtHi
      ? [...prism(full, lo, hi - TONGUE), ...prism(root, lo, hi)]
      : [...prism(full, lo + TONGUE, hi), ...prism(root, lo, hi)];
    tongues.push(s.keep(mf().Manifold.hull(pts)));
    // From a little behind the cut: a face on the cut plane itself confuses the split.
    grooves.push(s.keep(mf().Manifold.hull(prism(quad(inset - 0.15, t - inset + 0.15, 0.3, TONGUE + 0.4), lo - 0.15, hi + 0.15))));
  }
  if (!tongues.length) return null;
  return { tongue: unionSolids(s, tongues), groove: unionSolids(s, grooves) };
}

/**
 * Pin holes across a cut plane perpendicular to x (axis 0), y (axis 1) or z (axis 2, across the
 * width). `where` (given a hole's position across the width) can leave some out.
 */
export function addPins(s: Scope, body: Manifold, axis: 0 | 1 | 2, c: number, tally: Tally, where?: (z: number) => boolean): Manifold {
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
      // Turned for axes 0 and 1, the width (z) lies along −x or −y.
      const z = axis === 0 ? -p[0] : axis === 1 ? -p[1] : NaN;
      if ((i === 0 || run > 35) && (!where || axis === 2 || where(z))) {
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
  const spec = railSpec(cfg);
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
