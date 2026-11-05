import type { FlatPart } from '../geometry/build';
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
  /** Engraved name: centre, text height and rotation in degrees (counter-clockwise). */
  /** Engraved text: the part name plus any extra labels, positioned. */
  texts: SheetText[];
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
}

/**
 * Offsets every cut outward by half the kerf, so outlines grow and holes shrink. Always goes
 * through a boolean pass, even at zero kerf, so a slot touching the outline becomes a notch
 * instead of a hole sharing an edge with it (which the laser would cut twice).
 */
export function compensate(c: V2[][], kerf: number): V2[][] {
  const s = new Scope();
  try {
    const cs = s.keep(new (mf().CrossSection)(c, 'EvenOdd'));
    return contours(s.keep(cs.offset(Math.max(0, kerf) / 2, 'Miter', 4)));
  } finally {
    s.dispose();
  }
}

/** Moves an item to (x, y), turning it 90° counter-clockwise when `rotated`. */
function place(it: Item, rotated: boolean, x: number, y: number): Pick<Placement, 'contours' | 'texts' | 'lines'> {
  const b = bounds(it.c.flat());
  const map = ([px, py]: V2): V2 => {
    const lx = px - b.minX;
    const ly = py - b.minY;
    return rotated ? [x + (b.h - ly), y + lx] : [x + lx, y + ly];
  };
  const l = it.part.label;
  return {
    contours: it.c.map((poly) => poly.map(map)),
    lines: it.part.lines.map((line) => line.map(map)),
    texts: [...(l ? [{ ...l, text: it.part.name }] : []), ...it.part.texts].map((x) => ({
      at: map(x.at), size: x.size, angle: rotated ? 90 : 0, text: x.text,
    })),
  };
}

interface Rect { x: number; y: number; w: number; h: number }

type Item = { part: FlatPart; copy: number; c: V2[][]; w: number; h: number };

/** How many shuffled orders the packer tries on top of the sorted ones. */
const RESTARTS = 48;

/**
 * Packs with a few sorted item orders plus seeded shuffles of them, and keeps whichever
 * uses the fewest sheets (then the emptiest last sheet, which leaves the biggest offcut).
 */
export function nest(parts: FlatPart[], sheetW: number, sheetH: number, spacing: number, kerf: number): Sheet[] {
  const items: Item[] = parts.flatMap((part) => {
    // Holes first, outline last: a part that drops or shifts once it is free is then already finished.
    const c = compensate(part.contours, kerf).sort((p, q) => signedArea(p) - signedArea(q));
    const b = bounds(c.flat());
    return Array.from({ length: part.qty }, (_, copy) => ({ part, copy, c, w: b.w, h: b.h }));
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

/** Sheet as SVG in millimetres, y flipped so it reads like the preview. Red hairlines cut; blue text engraves. */
export function sheetToSvg(sheet: Sheet): string {
  const H = sheet.height;
  // Per part: hinge slits, then holes, then the outline (see nest).
  const paths = sheet.placements.flatMap((p) => [
    ...p.lines.map((line) => `M${line.map(([x, y]) => `${fmt(x)},${fmt(H - y)}`).join('L')}`),
    ...p.contours.map((poly) => `M${poly.map(([x, y]) => `${fmt(x)},${fmt(H - y)}`).join('L')}Z`),
  ]);
  const labels = sheet.placements.flatMap((p) => p.texts).map(({ at, size, angle, text }) => {
    const x = fmt(at[0]);
    const y = fmt(H - at[1]);
    const rot = angle ? ` transform="rotate(${-angle} ${x} ${y})"` : '';
    return `<text x="${x}" y="${y}" font-size="${size}" font-family="Helvetica, Arial, sans-serif" text-anchor="middle" dominant-baseline="central"${rot}>${escape(text)}</text>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(sheet.width)}mm" height="${fmt(sheet.height)}mm" viewBox="0 0 ${fmt(sheet.width)} ${fmt(sheet.height)}">
<g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1">
${paths.map((d) => `<path d="${d}"/>`).join('\n')}
</g>
${labels.length ? `<g id="engrave" fill="#0000ff" stroke="none">\n${labels.join('\n')}\n</g>` : ''}
</svg>
`;
}

function escape(s: string) {
  return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}

/** Sheet as an R12 DXF (closed POLYLINEs on layer CUT, millimetres). */
export function sheetToDxf(sheet: Sheet): string {
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '2',
    '0', 'LAYER', '2', 'CUT', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ENGRAVE', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  for (const p of sheet.placements) {
    for (const line of p.lines) {
      out.push('0', 'POLYLINE', '8', 'CUT', '66', '1', '70', '0', '10', '0', '20', '0', '30', '0');
      for (const [x, y] of line) out.push('0', 'VERTEX', '8', 'CUT', '10', fmt(x), '20', fmt(y), '30', '0');
      out.push('0', 'SEQEND', '8', 'CUT');
    }
    for (const poly of p.contours) {
      out.push('0', 'POLYLINE', '8', 'CUT', '66', '1', '70', '1', '10', '0', '20', '0', '30', '0');
      for (const [x, y] of poly) out.push('0', 'VERTEX', '8', 'CUT', '10', fmt(x), '20', fmt(y), '30', '0');
      out.push('0', 'SEQEND', '8', 'CUT');
    }
    for (const { at, size, angle, text } of p.texts) {
      const ascii = text.replace(/[^\x20-\x7e]/g, '-');
      out.push('0', 'TEXT', '8', 'ENGRAVE', '10', fmt(at[0]), '20', fmt(at[1]), '30', '0', '40', fmt(size), '1', ascii,
        '50', fmt(angle), '72', '1', '11', fmt(at[0]), '21', fmt(at[1]), '31', '0', '73', '2');
    }
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}
