import type { FlatPart } from '../geometry/build';
import { applyAffine, composeAffine, type Affine, type FaceArtFlat, type SheetImage } from '../geometry/engrave/place';
import { Scope, contours, mf } from '../geometry/manifold';
import { bounds, signedArea, type V2 } from '../geometry/vec';
import { SHEET_EDGE } from '../model/specs';

export interface Placement {
  part: FlatPart;
  copy: number;
  rotated: boolean;
  x: number;
  y: number;
  /** Final contours on the sheet (kerf compensated, positioned). */
  contours: V2[][];
  /** Open cut lines (living-hinge slits), positioned. */
  lines: V2[][];
  /** Engraved text: the part name plus any extra labels, positioned. */
  texts: SheetText[];
  /** Laid other side up (mirrored), so its engraved face is on top. */
  mirrored: boolean;
  /** Engraving on the face that is up, positioned. */
  art: FaceArtFlat | null;
  /** Engraving on the face underneath (done on a flip sheet), positioned as the part lies on it. */
  flipArt: FaceArtFlat | null;
  /** The part's outline for a flip-sheet jig, mirrored, a little loose and kerf compensated. */
  jig: V2[] | null;
}

export interface SheetText {
  at: V2;
  size: number;
  /** Rotation in degrees, counter-clockwise. */
  angle: number;
  text: string;
}

export interface Sheet {
  index: number;
  width: number;
  height: number;
  placements: Placement[];
  oversize: boolean;
  /** The sheet's colour, when the parts come in more than one (acrylic). */
  colour?: string;
  /**
   * A flip sheet: a jig (the parts' mirrored outlines, cut from scrap) and what is engraved on
   * the parts' undersides. Drop the cut parts into the jig face down and engrave.
   */
  flip?: boolean;
}

/** How loose a part sits in a flip-sheet jig, mm. */
export const JIG_CLEARANCE = 0.2;

/**
 * Offsets every cut outward by half the kerf, so outlines grow and holes shrink. Always goes
 * through a boolean pass, even at zero kerf, so a slot touching the outline becomes a notch
 * instead of a hole sharing an edge with it (which the laser would cut twice).
 */
export function compensate(c: V2[][], kerf: number): V2[][] {
  return offsetContours(c, Math.max(0, kerf) / 2);
}

function offsetContours(c: V2[][], by: number): V2[][] {
  const s = new Scope();
  try {
    const cs = s.keep(new (mf().CrossSection)(c, 'EvenOdd'));
    return contours(s.keep(cs.offset(by, 'Miter', 4)));
  } finally {
    s.dispose();
  }
}

const mirrorAbout = (mx: number): Affine => [-1, 0, 0, 1, mx, 0];
const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

function placeArt(art: FaceArtFlat | null, m: Affine): FaceArtFlat | null {
  if (!art) return null;
  const map = (c: V2[]) => c.map((p) => applyAffine(m, p));
  return {
    fill: art.fill.map(map),
    lines: art.lines.map(map),
    images: art.images.map((im): SheetImage => ({ ...im, m: composeAffine(m, im.m), clip: im.clip.map(map) })),
  };
}

/** Moves an item to (x, y), turning it 90° counter-clockwise when `rotated` (after mirroring it if it is laid other side up). */
function place(it: Item, rotated: boolean, x: number, y: number): Pick<Placement, 'contours' | 'texts' | 'lines' | 'mirrored' | 'art' | 'flipArt' | 'jig'> {
  const b = bounds(it.c.flat());
  const map: Affine = rotated ? [0, 1, -1, 0, x + b.h + b.minY, y - b.minX] : [1, 0, 0, 1, x - b.minX, y - b.minY];
  const pre = it.mirror ? mirrorAbout(it.mx) : IDENTITY;
  const m = composeAffine(map, pre);
  const at = (p: V2) => applyAffine(m, p);
  const l = it.part.label;
  const eng = it.part.engrave?.[it.copy] ?? null;
  // The flip sheet: the part turned over in place, so it sits in the same rectangle.
  const flipM = composeAffine(map, it.mirror ? IDENTITY : mirrorAbout(it.mx));
  return {
    contours: it.c.map((poly) => poly.map((p) => applyAffine(map, p))),
    lines: it.part.lines.map((line) => line.map(at)),
    texts: [...(l ? [{ ...l, text: it.part.name }] : []), ...it.part.texts].map((t) => ({
      at: at(t.at), size: t.size, angle: rotated ? 90 : 0, text: t.text,
    })),
    mirrored: it.mirror,
    art: placeArt(eng?.top ?? null, m),
    flipArt: placeArt(eng?.flip ?? null, flipM),
    jig: eng?.flip ? jigOutline(it.part.contours, it.kerf).map((p) => applyAffine(flipM, p)) : null,
  };
}

/** The part's outer outline, JIG_CLEARANCE bigger, as the laser should follow it to cut that hole. */
function jigOutline(c: V2[][], kerf: number): V2[] {
  const outer = [...c].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0];
  const grown = offsetContours([outer], JIG_CLEARANCE - Math.max(0, kerf) / 2);
  return [...grown].sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0] ?? outer;
}

/**
 * Flip sheets for parts engraved on both faces: each holds the jig outlines and underside
 * engraving of one cut sheet's parts, laid out exactly as on that sheet.
 */
export function flipSheets(sheets: Sheet[]): Sheet[] {
  return sheets.flatMap((sh) => {
    const flips = sh.placements.filter((p) => p.flipArt && p.jig);
    if (!flips.length) return [];
    return [{
      ...sh,
      flip: true,
      placements: flips.map((p) => ({ ...p, contours: [p.jig!], lines: [], texts: [], art: p.flipArt, flipArt: null, jig: null })),
    }];
  });
}

interface Rect { x: number; y: number; w: number; h: number }

type Item = { part: FlatPart; copy: number; c: V2[][]; w: number; h: number; mirror: boolean; mx: number; kerf: number };

/** How many shuffled orders the packer tries on top of the sorted ones. */
const RESTARTS = 48;

/**
 * Packs with a few sorted item orders plus seeded shuffles of them, and keeps whichever
 * uses the fewest sheets (then the emptiest last sheet, which leaves the biggest offcut).
 */
export function nest(parts: FlatPart[], sheetW: number, sheetH: number, spacing: number, kerf: number): Sheet[] {
  const items: Item[] = parts.flatMap((part) => {
    const ob = bounds(part.contours.flat());
    const mx = ob.minX + ob.maxX;
    // Holes first, outline last: a part that drops or shifts once it is free is then already finished.
    const shapes = new Map<boolean, V2[][]>();
    const shape = (mirror: boolean) => {
      let c = shapes.get(mirror);
      if (!c) {
        const src = mirror ? part.contours.map((poly) => poly.map(([x, y]): V2 => [mx - x, y]).reverse()) : part.contours;
        c = compensate(src, kerf).sort((p, q) => signedArea(p) - signedArea(q));
        shapes.set(mirror, c);
      }
      return c;
    };
    return Array.from({ length: part.qty }, (_, copy) => {
      const mirror = !!part.engrave?.[copy]?.mirror;
      const c = shape(mirror);
      const b = bounds(c.flat());
      return { part, copy, c, w: b.w, h: b.h, mirror, mx, kerf };
    });
  });
  const orders: ((a: Item, b: Item) => number)[] = [
    (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h),
    (a, b) => b.w * b.h - a.w * a.h,
    (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h),
  ];
  const tries = orders.map((order) => [...items].sort(order));
  let seed = 12345;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < RESTARTS && items.length > 2; k++) {
    // Mostly big-first, with nearby items swapped about.
    const base = tries[k % orders.length];
    const keyed = base.map((it, i) => ({ it, key: i + rand() * base.length * 0.35 }));
    tries.push(keyed.sort((a, b) => a.key - b.key).map((x) => x.it));
  }
  const lastUse = (sh: Sheet[]) => sh.length ? sh[sh.length - 1].placements.reduce((a, p) => a + itemArea(p), 0) : 0;
  let best: Sheet[] | null = null;
  for (const order of tries) {
    const result = maxRects(order, sheetW, sheetH, spacing);
    if (!best || result.length < best.length || (result.length === best.length && lastUse(result) < lastUse(best) - 1)) best = result;
  }
  return best!;
}

const itemArea = (p: Placement) => {
  const b = bounds(p.contours.flat());
  return b.w * b.h;
};

/** MaxRects bin packing (best short-side fit, 90° rotation allowed). */
function maxRects(items: Item[], sheetW: number, sheetH: number, spacing: number): Sheet[] {
  // Each part reserves `spacing` on its right and top; the usable area starts SHEET_EDGE in.
  const binW = sheetW - 2 * SHEET_EDGE + spacing;
  const binH = sheetH - 2 * SHEET_EDGE + spacing;
  const bins: { sheet: Sheet; free: Rect[] }[] = [];
  const oversize: Sheet[] = [];

  const findIn = (free: Rect[], w: number, h: number) => {
    let best: { r: Rect; rotated: boolean; score: number } | null = null;
    for (const r of free) {
      for (const rotated of [false, true]) {
        const pw = (rotated ? h : w) + spacing;
        const ph = (rotated ? w : h) + spacing;
        if (pw <= r.w + 1e-6 && ph <= r.h + 1e-6) {
          const score = Math.min(r.w - pw, r.h - ph);
          if (!best || score < best.score) best = { r, rotated, score };
        }
      }
    }
    return best;
  };

  for (const it of items) {
    const fits = (it.w + spacing <= binW && it.h + spacing <= binH) || (it.h + spacing <= binW && it.w + spacing <= binH);
    if (!fits) {
      oversize.push({
        index: 0,
        width: it.w + 2 * spacing,
        height: it.h + 2 * spacing,
        oversize: true,
        placements: [{ part: it.part, copy: it.copy, rotated: false, x: spacing, y: spacing, ...place(it, false, spacing, spacing) }],
      });
      continue;
    }
    let target: { bin: (typeof bins)[number]; r: Rect; rotated: boolean } | null = null;
    for (const bin of bins) {
      const hit = findIn(bin.free, it.w, it.h);
      if (hit) {
        target = { bin, r: hit.r, rotated: hit.rotated };
        break;
      }
    }
    if (!target) {
      const bin = { sheet: { index: 0, width: sheetW, height: sheetH, placements: [], oversize: false } as Sheet, free: [{ x: SHEET_EDGE, y: SHEET_EDGE, w: binW, h: binH }] };
      bins.push(bin);
      const hit = findIn(bin.free, it.w, it.h)!;
      target = { bin, r: hit.r, rotated: hit.rotated };
    }
    const { bin, r, rotated } = target;
    const used: Rect = { x: r.x, y: r.y, w: (rotated ? it.h : it.w) + spacing, h: (rotated ? it.w : it.h) + spacing };
    bin.sheet.placements.push({ part: it.part, copy: it.copy, rotated, x: used.x, y: used.y, ...place(it, rotated, used.x, used.y) });
    bin.free = splitFree(bin.free, used);
  }
  const sheets = [...bins.map((b) => b.sheet), ...oversize];
  sheets.forEach((sh, i) => (sh.index = i + 1));
  return sheets;
}

function splitFree(free: Rect[], u: Rect): Rect[] {
  const out: Rect[] = [];
  for (const f of free) {
    if (u.x >= f.x + f.w || u.x + u.w <= f.x || u.y >= f.y + f.h || u.y + u.h <= f.y) {
      out.push(f);
      continue;
    }
    if (u.x > f.x) out.push({ x: f.x, y: f.y, w: u.x - f.x, h: f.h });
    if (u.x + u.w < f.x + f.w) out.push({ x: u.x + u.w, y: f.y, w: f.x + f.w - (u.x + u.w), h: f.h });
    if (u.y > f.y) out.push({ x: f.x, y: f.y, w: f.w, h: u.y - f.y });
    if (u.y + u.h < f.y + f.h) out.push({ x: f.x, y: u.y + u.h, w: f.w, h: f.y + f.h - (u.y + u.h) });
  }
  // Drop rectangles contained in another.
  return out.filter((a, i) => !out.some((b, j) => j !== i &&
    a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.w * a.h < b.w * b.h)));
}

const fmt = (v: number) => (Math.round(v * 1000) / 1000).toString();

/**
 * Sheet as SVG in millimetres, y flipped so it reads like the preview. Laser programs map the
 * colours to operations, run in this order: photos (greyscale images), blue fill engraving,
 * green score lines, then red cuts (holes before outlines). On a flip sheet the red lines cut the jig.
 */
export function sheetToSvg(sheet: Sheet): string {
  const H = sheet.height;
  const pt = ([x, y]: V2) => `${fmt(x)},${fmt(H - y)}`;
  const closed = (poly: V2[]) => `M${poly.map(pt).join('L')}Z`;
  const open = (line: V2[]) => `M${line.map(pt).join('L')}`;
  // Per part: hinge slits, then holes, then the outline (see nest).
  const paths = sheet.placements.flatMap((p) => [...p.lines.map(open), ...p.contours.map(closed)]);
  const labels = sheet.placements.flatMap((p) => p.texts).map(({ at, size, angle, text }) => {
    const x = fmt(at[0]);
    const y = fmt(H - at[1]);
    const rot = angle ? ` transform="rotate(${-angle} ${x} ${y})"` : '';
    return `<text x="${x}" y="${y}" font-size="${size}" font-family="Helvetica, Arial, sans-serif" text-anchor="middle" dominant-baseline="central"${rot}>${escape(text)}</text>`;
  });
  const arts = sheet.placements.flatMap((p) => (p.art ? [p.art] : []));
  const defs: string[] = [];
  const images = arts.flatMap((a) => a.images).map((im, i) => {
    const id = `clip${i + 1}`;
    defs.push(`<clipPath id="${id}"><path d="${im.clip.map(closed).join('')}" clip-rule="evenodd"/></clipPath>`);
    // Unit square (u right, v down) → sheet (y flipped).
    const m = composeAffine([1, 0, 0, -1, 0, H], im.m);
    const filter = im.invert ? ' filter="url(#invert)"' : '';
    return `<g clip-path="url(#${id})"><image href="${im.href}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="matrix(${m.map(fmt).join(' ')})"${filter}/></g>`;
  });
  if (arts.some((a) => a.images.some((im) => im.invert))) {
    defs.push('<filter id="invert"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>');
  }
  const fill = arts.flatMap((a) => a.fill);
  const score = arts.flatMap((a) => a.lines);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(sheet.width)}mm" height="${fmt(sheet.height)}mm" viewBox="0 0 ${fmt(sheet.width)} ${fmt(sheet.height)}">
${defs.length ? `<defs>\n${defs.join('\n')}\n</defs>\n` : ''}${images.length ? `<g id="engrave-photos">\n${images.join('\n')}\n</g>\n` : ''}${fill.length ? `<g id="engrave-fill" fill="#0000ff" stroke="none" fill-rule="evenodd">\n<path d="${fill.map(closed).join('')}"/>\n</g>\n` : ''}${labels.length ? `<g id="engrave" fill="#0000ff" stroke="none">\n${labels.join('\n')}\n</g>\n` : ''}${score.length ? `<g id="score" fill="none" stroke="#00a000" stroke-width="0.1">\n${score.map((l) => `<path d="${open(l)}"/>`).join('\n')}\n</g>\n` : ''}<g id="${sheet.flip ? 'jig' : 'cut'}" fill="none" stroke="#ff0000" stroke-width="0.1">
${paths.map((d) => `<path d="${d}"/>`).join('\n')}
</g>
</svg>
`;
}

function escape(s: string) {
  return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}

/**
 * Sheet as an R12 DXF in millimetres: closed POLYLINEs on layer CUT (JIG on a flip sheet), fill
 * engraving outlines on ENGRAVE (the laser program fills them), score lines on SCORE and part
 * names as TEXT on ENGRAVE. Photos can't go in a DXF; the SVG has them.
 */
export function sheetToDxf(sheet: Sheet): string {
  const cutLayer = sheet.flip ? 'JIG' : 'CUT';
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '3',
    '0', 'LAYER', '2', cutLayer, '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ENGRAVE', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'SCORE', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  const poly = (layer: string, pts: V2[], closed: boolean) => {
    out.push('0', 'POLYLINE', '8', layer, '66', '1', '70', closed ? '1' : '0', '10', '0', '20', '0', '30', '0');
    for (const [x, y] of pts) out.push('0', 'VERTEX', '8', layer, '10', fmt(x), '20', fmt(y), '30', '0');
    out.push('0', 'SEQEND', '8', layer);
  };
  // Engraving first, then cuts (parts can shift once they are free).
  for (const p of sheet.placements) {
    for (const c of p.art?.fill ?? []) poly('ENGRAVE', c, true);
    for (const l of p.art?.lines ?? []) poly('SCORE', l, false);
    for (const { at, size, angle, text } of p.texts) {
      const ascii = text.replace(/[^\x20-\x7e]/g, '-');
      out.push('0', 'TEXT', '8', 'ENGRAVE', '10', fmt(at[0]), '20', fmt(at[1]), '30', '0', '40', fmt(size), '1', ascii,
        '50', fmt(angle), '72', '1', '11', fmt(at[0]), '21', fmt(at[1]), '31', '0', '73', '2');
    }
  }
  for (const p of sheet.placements) {
    for (const line of p.lines) poly(cutLayer, line, false);
    for (const c of p.contours) poly(cutLayer, c, true);
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}
