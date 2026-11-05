// Engravings on panels: each item's shapes (text, vector art or a photo), and how a design drawn
// on a panel face (as seen looking at that face) lands on the panel's flat shape as cut.

import type { CrossSection } from 'manifold-3d';
import type { EngraveAsset, EngraveFace, EngraveItem } from '../../model/config';
import { Scope, contours, polygon, union } from '../manifold';
import { pointInPolygon, type V2 } from '../vec';
import { textShapes } from './fonts';

/** An item's shapes in mm, centred on its middle, unrotated, y up. */
export interface LocalShapes {
  /** Closed outlines (non-zero winding). */
  fill: V2[][];
  /** Open strokes (single-line fonts, unfilled lines in SVG art). */
  lines: V2[][];
  w: number;
  h: number;
  /** A photo, w × h mm. */
  raster?: { href: string; invert: boolean };
  /** Text in a single-line font: it can only be scored. */
  singleLine?: boolean;
}

/** An item's shapes; null when its font isn't loaded yet or its image is missing. */
export function itemShapes(item: EngraveItem, assets: Record<string, EngraveAsset>): LocalShapes | null {
  if (item.kind === 'text') {
    const t = textShapes(item);
    return t && { fill: t.fill, lines: t.lines, w: t.w, h: t.h, singleLine: t.singleLine };
  }
  const a = assets[item.asset];
  if (!a || a.w <= 0 || a.h <= 0) return null;
  const k = item.width / a.w;
  const h = a.h * k;
  if (a.type === 'raster') return { fill: [], lines: [], w: item.width, h, raster: { href: a.data, invert: item.invert } };
  const sc = (c: V2[]) => c.map(([x, y]): V2 => [x * k, y * k]);
  return { fill: a.fill.map(sc), lines: a.lines.map(sc), w: item.width, h };
}

/** A 2D affine map [a b c d e f]: (x, y) → (a x + c y + e, b x + d y + f), as in SVG. */
export type Affine = [number, number, number, number, number, number];
export const applyAffine = (m: Affine, [x, y]: V2): V2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** m ∘ n: n first. */
export const composeAffine = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export function invertAffine(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

/**
 * A panel that can be engraved, in its flat coordinates (as it is cut). `r` and `u` are the
 * flat directions of right and up as seen looking at the panel's outside; `upOutside` says
 * whether the flat shape seen from above (the face a laser engraves) is the outside.
 */
export interface PanelFrame {
  key: string;
  name: string;
  /** The panel's whole flat shape, before any engraving is cut through it. */
  flat: CrossSection;
  centre: V2;
  r: V2;
  u: V2;
  upOutside: boolean;
  /** Where a cut-through may go (clear of edges, joints, slots and rail screws). */
  cutZone: CrossSection;
}

/** Design coordinates on a face (mm from the panel centre, as seen looking at it) to flat coordinates. */
export function faceMap(f: PanelFrame, face: EngraveFace): Affine {
  const R: V2 = face === 'outside' ? f.r : [-f.r[0], -f.r[1]];
  return [R[0], R[1], f.u[0], f.u[1], f.centre[0], f.centre[1]];
}

/** Item-local coordinates to design coordinates on its face: rotate, then move to (x, y). */
export function itemMap(item: EngraveItem): Affine {
  const a = (item.rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return [c, s, -s, c, item.x, item.y];
}

/** A photo on a panel: `m` maps the image's unit square (u right, v down) into flat coordinates. */
export interface SheetImage {
  href: string;
  invert: boolean;
  m: Affine;
  /** Only engrave inside these outlines (the panel or piece). */
  clip: V2[][];
}

/** What is engraved on one face, in flat coordinates. */
export interface FaceArt {
  fill: CrossSection | null;
  lines: V2[][];
  images: SheetImage[];
}

export interface CompiledPanel {
  frame: PanelFrame;
  /** Everything cut through the panel. */
  cut: CrossSection | null;
  /** The cut-through shape of each item (for its checks). */
  cutsByItem: { item: EngraveItem; cs: CrossSection }[];
  faces: Record<EngraveFace, FaceArt>;
}

const closeLoop = (c: V2[]): V2[] => [...c, c[0]];

/** Lays a panel's items onto its flat shape. `shapes` gives each item's local shapes (or null). */
export function compilePanel(s: Scope, frame: PanelFrame, items: EngraveItem[], shapes: (item: EngraveItem) => LocalShapes | null): CompiledPanel {
  const fills: Record<EngraveFace, V2[][]> = { outside: [], inside: [] };
  const faces: Record<EngraveFace, FaceArt> = {
    outside: { fill: null, lines: [], images: [] },
    inside: { fill: null, lines: [], images: [] },
  };
  const cutsByItem: CompiledPanel['cutsByItem'] = [];
  const outline = contours(frame.flat);
  for (const item of items) {
    const sh = shapes(item);
    if (!sh) continue;
    const m = composeAffine(faceMap(frame, item.face), itemMap(item));
    const map = (c: V2[]) => c.map((p) => applyAffine(m, p));
    const art = faces[item.face];
    if (sh.raster) {
      if (item.mode !== 'fill') continue;
      // Unit square (u right, v down) → local mm → flat.
      const unit: Affine = [sh.w, 0, 0, -sh.h, -sh.w / 2, sh.h / 2];
      art.images.push({ href: sh.raster.href, invert: sh.raster.invert, m: composeAffine(m, unit), clip: outline });
      continue;
    }
    if (item.mode === 'cut') {
      if (!sh.fill.length) continue;
      const cs = polygon(s, sh.fill.map(map));
      cutsByItem.push({ item, cs });
    } else if (item.mode === 'fill') {
      fills[item.face].push(...sh.fill.map(map));
      art.lines.push(...clipPolylines(sh.lines.map(map), outline));
    } else {
      art.lines.push(...clipPolylines([...sh.fill.map((c) => map(closeLoop(c))), ...sh.lines.map(map)], outline));
    }
  }
  for (const face of ['outside', 'inside'] as const) {
    // Fill items are drawn as one shape: overlapping items merge rather than cancel.
    if (fills[face].length) {
      const merged = union(s, fills[face].map((c) => polygon(s, c)));
      const clipped = s.keep(merged.intersect(frame.flat));
      faces[face].fill = clipped.isEmpty() ? null : clipped;
    }
  }
  const cut = cutsByItem.length ? s.keep(union(s, cutsByItem.map((c) => c.cs)).intersect(frame.flat)) : null;
  return { frame, cut: cut && !cut.isEmpty() ? cut : null, cutsByItem, faces };
}

/** The part of a face's art on one piece of the panel (pieces keep the panel's coordinates). */
export function artOnPiece(s: Scope, art: FaceArt, piece: CrossSection, shift: V2 = [0, 0]): FaceArtFlat | null {
  const moved = (c: V2[]) => c.map(([x, y]): V2 => [x + shift[0], y + shift[1]]);
  const pieceOutline = contours(piece);
  const fill = art.fill ? contours(s.keep(s.keep(art.fill.translate(shift)).intersect(piece))) : [];
  const lines = clipPolylines(art.lines.map(moved), pieceOutline);
  const images = art.images.map((im) => ({ ...im, m: composeAffine([1, 0, 0, 1, shift[0], shift[1]], im.m), clip: pieceOutline }))
    .filter((im) => imageTouches(im, pieceOutline));
  if (!fill.length && !lines.length && !images.length) return null;
  return { fill, lines, images };
}

/** Engraving on one face of a flat part, ready for the sheet: fill outlines (even-odd), lines, photos. */
export interface FaceArtFlat {
  fill: V2[][];
  lines: V2[][];
  images: SheetImage[];
}

function imageTouches(im: SheetImage, outline: V2[][]): boolean {
  const corners = ([[0, 0], [1, 0], [1, 1], [0, 1]] as V2[]).map((p) => applyAffine(im.m, p));
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  const pts = outline.flat();
  const ox = pts.map((p) => p[0]), oy = pts.map((p) => p[1]);
  return Math.max(...xs) > Math.min(...ox) && Math.min(...xs) < Math.max(...ox) && Math.max(...ys) > Math.min(...oy) && Math.min(...ys) < Math.max(...oy);
}

/** Inside a shape given as outlines with holes (even-odd). */
export const insideOutline = (p: V2, outline: V2[][]) => outline.reduce((n, c) => n + (pointInPolygon(p, c) ? 1 : 0), 0) % 2 === 1;

/** Keeps the parts of polylines inside a shape (outlines with holes, even-odd). */
export function clipPolylines(lines: V2[][], outline: V2[][]): V2[][] {
  const edges: [V2, V2][] = outline.flatMap((c) => c.map((p, i): [V2, V2] => [p, c[(i + 1) % c.length]]));
  const out: V2[][] = [];
  for (const line of lines) {
    let run: V2[] = [];
    const flush = () => {
      if (run.length > 1) out.push(run);
      run = [];
    };
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      // Where the segment crosses the outline, as fractions along it.
      const ts = [0, 1];
      for (const [p, q] of edges) {
        const t = segmentCross(a, b, p, q);
        if (t !== null) ts.push(t);
      }
      ts.sort((x, y) => x - y);
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k], t1 = ts[k + 1];
        if (t1 - t0 < 1e-9) continue;
        const at = (t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (insideOutline(at((t0 + t1) / 2), outline)) {
          const p0 = at(t0);
          const last = run[run.length - 1];
          if (!last || Math.hypot(last[0] - p0[0], last[1] - p0[1]) > 1e-6) {
            flush();
            run.push(p0);
          }
          run.push(at(t1));
        } else flush();
      }
    }
    flush();
  }
  return out;
}

function segmentCross(a: V2, b: V2, p: V2, q: V2): number | null {
  const rx = b[0] - a[0], ry = b[1] - a[1];
  const sx = q[0] - p[0], sy = q[1] - p[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p[0] - a[0]) * sy - (p[1] - a[1]) * sx) / den;
  const u = ((p[0] - a[0]) * ry - (p[1] - a[1]) * rx) / den;
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null;
}

/** World up, or (for a floor or top) towards the back, seen from a panel's outside: its right and up. */
export function wallAxes(n: V2, e: V2, back: V2): { r: V2; u: V2 } {
  const n3: [number, number, number] = [n[0], n[1], 0];
  let up: [number, number, number];
  if (Math.abs(n[1]) < 0.9) {
    up = [-n[1] * n[0], 1 - n[1] * n[1], 0];
  } else {
    const d = back[0] * n[0] + back[1] * n[1];
    up = [back[0] - d * n[0], back[1] - d * n[1], 0];
  }
  const len = Math.hypot(...up) || 1;
  up = [up[0] / len, up[1] / len, up[2] / len];
  // Seen from outside (looking along −n), right = up × n.
  const r: [number, number, number] = [up[1] * n3[2] - up[2] * n3[1], up[2] * n3[0] - up[0] * n3[2], up[0] * n3[1] - up[1] * n3[0]];
  // A wall's flat coordinates: across the case (world z), then along the wall (e).
  const toFlat = (v: [number, number, number]): V2 => [v[2], v[0] * e[0] + v[1] * e[1]];
  return { r: toFlat(r), u: toFlat(up) };
}
