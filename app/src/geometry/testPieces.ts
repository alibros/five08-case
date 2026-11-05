// Small calibration pieces to cut or print before committing a whole sheet or spool.
import type { CaseConfig } from '../model/config';
import { TONGUE_MIN_WALL, tongueInset } from '../model/specs';
import { nest, type Sheet } from '../export/laser';
import { Scope, mf } from './manifold';
import { orientForPrint, printedRailSegments } from './print';
import type { FlatPart, SolidPart } from './types';
import type { V2 } from './vec';

const box = (x0: number, y0: number, x1: number, y1: number): V2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Steps either side of the current setting that the coupon tries. */
export const THICKNESS_STEPS = [-0.1, -0.05, 0, 0.05, 0.1];
export const KERF_STEPS = [-0.05, 0, 0.05];

/**
 * Laser coupon. Geometry is drawn already kerf-compensated (each feature for its
 * own value), so the sheet is packed with no further offset.
 *  - Five slots cut for thicknesses around the setting: push an offcut in, and the
 *    snuggest slot's label is the thickness to enter.
 *  - Three square holes and plugs cut for kerfs around the setting: the snug pair's
 *    label is the kerf to enter.
 */
export function laserTestSheet(cfg: CaseConfig): Sheet {
  const t = cfg.laser.thickness;
  const k = cfg.laser.kerf;
  const kerfs = KERF_STEPS.map((d) => Math.max(0, k + d));
  const plateW = 112;
  const plateH = 66;
  const SQ = 14;
  const contours: V2[][] = [box(-k / 2, -k / 2, plateW + k / 2, plateH + k / 2)];
  const texts: FlatPart['texts'] = [
    { at: [24, plateH - 6], size: 3.5, text: 'thickness' },
    { at: [80, plateH - 6], size: 3.5, text: 'kerf' },
  ];
  THICKNESS_STEPS.forEach((d, i) => {
    const w = t + d - k; // a hole grows by the kerf when cut
    const yc = 8 + i * 10.5;
    contours.push(box(6 + k / 2, yc - w / 2, 26 - k / 2, yc + w / 2));
    texts.push({ at: [36, yc], size: 3.2, text: (t + d).toFixed(2) });
  });
  kerfs.forEach((kk, i) => {
    const cx = 60 + i * 20;
    const s = SQ - kk;
    contours.push(box(cx - s / 2, 30 - s / 2, cx + s / 2, 30 + s / 2));
    texts.push({ at: [cx, 14], size: 3.2, text: kk.toFixed(2) });
  });
  const part = (id: string, name: string, c: V2[][], extra: FlatPart['texts'] = []): FlatPart => ({
    id, name, group: 'test', qty: 1, thickness: t, contours: c, width: 0, height: 0, label: null, lines: [], texts: extra, paints: ['test'],
  });
  const keyW = 19.6 + k;
  const parts: FlatPart[] = [
    part('test-plate', 'Fit test plate', contours, texts),
    part('test-key', 'Thickness key', [box(0, 0, keyW, 30 + k)], [{ at: [keyW / 2, 15], size: 3, text: 'key' }]),
    ...kerfs.map((kk, i) => {
      const s = SQ + kk; // a plug shrinks by the kerf when cut
      return part(`test-plug-${i}`, `Kerf plug ${kk.toFixed(2)}`, [box(0, 0, s, s)], [{ at: [s / 2, s / 2], size: 3, text: kk.toFixed(2) }]);
    }),
  ];
  for (const p of parts) {
    const xs = p.contours.flat().map((q) => q[0]);
    const ys = p.contours.flat().map((q) => q[1]);
    p.width = Math.max(...xs) - Math.min(...xs);
    p.height = Math.max(...ys) - Math.min(...ys);
  }
  // Pack onto a small patch (an offcut is enough) rather than spreading over the bed.
  const sheetW = Math.min(cfg.laser.sheetW, 180);
  const sheetH = Math.min(cfg.laser.sheetH, 120);
  const packed = nest(parts, Math.max(sheetW, sheetH), Math.min(sheetW, sheetH), 3, 0);
  // A very small bed can't take everything at once: show it all on one patch and let the size warning speak.
  return packed.length === 1 ? packed[0] : nest(parts, 200, 140, 3, 0)[0];
}

/**
 * Print coupons: a 30 mm rail offcut (nut channel or pilot holes plus the end insert)
 * and, for tongue-and-groove seams, a matching tongue and groove block.
 */
export function printTestParts(s: Scope, cfg: CaseConfig, joints: boolean): SolidPart[] {
  const out: SolidPart[] = [];
  if (cfg.rail === 'printed') {
    const [rail] = printedRailSegments(s, cfg, 30);
    out.push({ ...orientForPrint(s, rail, cfg), id: 'test-rail', name: 'Rail fit test', group: 'test', qty: 1 });
  }
  const wall = cfg.print.wall;
  if (joints && cfg.print.joint === 'tongue' && wall >= TONGUE_MIN_WALL) {
    const M = mf().Manifold;
    const inset = tongueInset(wall);
    const block = s.keep(M.cube([30, wall, 12]));
    const tongue = s.keep(block.add(s.keep(s.keep(M.cube([30, wall - 2 * inset, 6])).translate([0, inset, 12]))));
    const groove = s.keep(block.subtract(s.keep(s.keep(M.cube([32, wall - 2 * inset + 0.3, 6.4])).translate([-1, inset - 0.15, -0.01]))));
    out.push({ ...orientForPrint(s, tongue, cfg), id: 'test-tongue', name: 'Tongue fit test', group: 'test', qty: 1 });
    out.push({ ...orientForPrint(s, groove, cfg), id: 'test-groove', name: 'Groove fit test', group: 'test', qty: 1 });
  }
  return out;
}
