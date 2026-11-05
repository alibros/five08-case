// Fonts for engraved text: outline fonts (filled, scored round their outlines, or cut through)
// and single-line fonts (one stroke per line of a letter, for scoring). Font files are loaded on
// demand through a loader the host sets (the worker fetches them, tests read them from disk);
// text is laid out a character at a time here, with kerning, so spacing is under our control.

import * as opentype from 'opentype.js';
import type { Font } from 'opentype.js';
import type { EngraveText } from '../../model/config';
import type { V2 } from '../vec';
import { flattenPath } from './paths';

export interface FontInfo {
  id: string;
  label: string;
  /** Outline fonts fill and cut; single-line fonts only score. */
  kind: 'outline' | 'line';
  /** The file, relative to node_modules. */
  file: string;
  /** CSS family and weight for showing the font in the picker (outline fonts). */
  family?: string;
  weight?: number;
  /** Letters keep bridges, so nothing falls out when cut through. */
  stencil?: boolean;
}

export const FONTS: FontInfo[] = [
  { id: 'inter', label: 'Inter', kind: 'outline', file: '@fontsource/inter/files/inter-latin-400-normal.woff', family: 'Inter', weight: 400 },
  { id: 'inter-bold', label: 'Inter Bold', kind: 'outline', file: '@fontsource/inter/files/inter-latin-700-normal.woff', family: 'Inter', weight: 700 },
  { id: 'roboto-slab', label: 'Roboto Slab', kind: 'outline', file: '@fontsource/roboto-slab/files/roboto-slab-latin-500-normal.woff', family: 'Roboto Slab', weight: 500 },
  { id: 'playfair', label: 'Playfair Display', kind: 'outline', file: '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff', family: 'Playfair Display', weight: 700 },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', kind: 'outline', file: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff', family: 'JetBrains Mono', weight: 500 },
  { id: 'bebas-neue', label: 'Bebas Neue', kind: 'outline', file: '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff', family: 'Bebas Neue', weight: 400 },
  { id: 'stencil', label: 'Stardos Stencil', kind: 'outline', file: '@fontsource/stardos-stencil/files/stardos-stencil-latin-700-normal.woff', family: 'Stardos Stencil', weight: 700, stencil: true },
  { id: 'orbitron', label: 'Orbitron', kind: 'outline', file: '@fontsource/orbitron/files/orbitron-latin-700-normal.woff', family: 'Orbitron', weight: 700 },
  { id: 'dancing-script', label: 'Dancing Script', kind: 'outline', file: '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff', family: 'Dancing Script', weight: 700 },
  { id: 'line-sans', label: 'Readability · single line', kind: 'line', file: 'hersheytext/svg_fonts/EMSReadability.svg' },
  { id: 'line-tech', label: 'Tech · single line', kind: 'line', file: 'hersheytext/svg_fonts/EMSTech.svg' },
  { id: 'line-serif', label: 'Hershey Serif · single line', kind: 'line', file: 'hersheytext/svg_fonts/HersheySerifMed.svg' },
  { id: 'line-script', label: 'Hershey Script · single line', kind: 'line', file: 'hersheytext/svg_fonts/HersheyScript1.svg' },
];

export const DEFAULT_FONT = 'inter-bold';
export const STENCIL_FONT = 'stencil';
export const fontInfo = (id: string) => FONTS.find((f) => f.id === id);

/** A single-line font: each glyph's strokes (y up, font units) and advance. */
interface LineFont {
  glyphs: Map<string, { adv: number; strokes: V2[][] }>;
  adv: number;
  cap: number;
}

type Loaded = { kind: 'outline'; font: Font; cap: number } | { kind: 'line'; font: LineFont };

let loader: ((file: string) => Promise<ArrayBuffer>) | null = null;
const loaded = new Map<string, Loaded>();
// Vite reads opentype.js as an ES module (named exports), Node as CommonJS (a default export).
const parse: (buf: ArrayBuffer) => Font = (opentype as unknown as { parse?: (b: ArrayBuffer) => Font }).parse
  ?? (opentype as unknown as { default: { parse: (b: ArrayBuffer) => Font } }).default.parse;
const pending = new Map<string, Promise<void>>();
const failed = new Set<string>();

/** Sets how font files are read: `file` is relative to node_modules. */
export function setFontLoader(fn: (file: string) => Promise<ArrayBuffer>) {
  loader = fn;
}

/** Loads the fonts these items use (once each). A font that fails to load is reported by `fontState`. */
export async function ensureFonts(ids: string[]): Promise<void> {
  await Promise.all([...new Set(ids)].map((id) => {
    if (loaded.has(id) || failed.has(id)) return Promise.resolve();
    let p = pending.get(id);
    if (!p) {
      p = load(id).catch((err) => {
        console.warn(`Font ${id} failed to load`, err);
        failed.add(id);
      });
      pending.set(id, p);
    }
    return p;
  }));
}

export const fontState = (id: string): 'ready' | 'failed' | 'missing' => (loaded.has(id) ? 'ready' : failed.has(id) || !fontInfo(id) ? 'failed' : 'missing');

async function load(id: string) {
  const info = fontInfo(id);
  if (!info) throw new Error(`No font ${id}`);
  if (!loader) throw new Error('No font loader set');
  const buf = await loader(info.file);
  if (info.kind === 'outline') {
    const font = parse(buf);
    const H = font.charToGlyph('H');
    const box = H.getBoundingBox();
    const cap = font.tables.os2?.sCapHeight || (box.y2 > 0 ? box.y2 : font.unitsPerEm * 0.7);
    loaded.set(id, { kind: 'outline', font, cap });
  } else {
    loaded.set(id, { kind: 'line', font: parseSvgFont(new TextDecoder().decode(buf)) });
  }
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITY[e] ?? '');

/** Reads an SVG font (the single-line Hershey and EMS fonts): glyphs as strokes, y up. */
export function parseSvgFont(svg: string): LineFont {
  const adv = Number(/<font[^>]*horiz-adv-x="([\d.]+)"/.exec(svg)?.[1] ?? 500);
  const glyphs = new Map<string, { adv: number; strokes: V2[][] }>();
  for (const m of svg.matchAll(/<glyph\b([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const uni = /unicode="([^"]*)"/.exec(attrs)?.[1];
    if (uni === undefined) continue;
    const ch = decode(uni);
    const a = Number(/horiz-adv-x="([\d.]+)"/.exec(attrs)?.[1] ?? adv);
    const d = /\sd="([^"]*)"/.exec(attrs)?.[1];
    const strokes = d ? flattenPath(d, null, 4).map((sp) => (sp.closed ? [...sp.points, sp.points[0]] : sp.points)) : [];
    glyphs.set(ch, { adv: a, strokes });
  }
  const H = glyphs.get('H');
  const cap = H && H.strokes.length ? Math.max(...H.strokes.flat().map((p) => p[1])) : 500;
  return { glyphs, adv, cap };
}

/** Text as shapes, in mm, centred on the middle of the block, y up. */
export interface TextShapes {
  /** Closed outlines (non-zero winding: holes wind the other way). */
  fill: V2[][];
  /** Strokes of single-line fonts. */
  lines: V2[][];
  w: number;
  h: number;
  /** The font is single-line (it only scores). */
  singleLine: boolean;
}

const cache = new Map<string, TextShapes>();

/** Lays out a text item. Null when its font isn't loaded. */
export function textShapes(item: Pick<EngraveText, 'text' | 'font' | 'size' | 'align' | 'letterSpacing' | 'lineHeight'>): TextShapes | null {
  const key = JSON.stringify([item.text, item.font, item.size, item.align, item.letterSpacing, item.lineHeight]);
  const hit = cache.get(key);
  if (hit) return hit;
  const f = loaded.get(item.font);
  if (!f) return null;
  const size = Math.max(0.5, item.size);
  const pitch = size * Math.max(0.5, item.lineHeight);
  const extra = item.letterSpacing * size;
  const lines = item.text.replace(/\r/g, '').split('\n');
  type Row = { fill: V2[][]; lines: V2[][]; width: number };
  const rows: Row[] = lines.map((line) => (f.kind === 'outline' ? outlineRow(f, line, size, extra) : lineRow(f.font, line, size, extra)));
  // Rows aligned against the widest, then the whole block centred on (0, 0).
  const widest = Math.max(0, ...rows.map((r) => r.width));
  const blockH = size + pitch * (rows.length - 1);
  const fill: V2[][] = [];
  const strokes: V2[][] = [];
  rows.forEach((r, i) => {
    const dx = (item.align === 'left' ? 0 : item.align === 'right' ? widest - r.width : (widest - r.width) / 2) - widest / 2;
    const dy = blockH / 2 - size - i * pitch;
    const move = (p: V2): V2 => [p[0] + dx, p[1] + dy];
    for (const c of r.fill) fill.push(c.map(move));
    for (const c of r.lines) strokes.push(c.map(move));
  });
  const out: TextShapes = { fill, lines: strokes, w: widest, h: blockH, singleLine: f.kind === 'line' };
  if (cache.size > 400) cache.clear();
  cache.set(key, out);
  return out;
}

function outlineRow(f: { font: Font; cap: number }, line: string, size: number, extra: number) {
  const { font } = f;
  const scale = size / f.cap;
  const fontSize = font.unitsPerEm * scale;
  const fill: V2[][] = [];
  let x = 0;
  let prev: ReturnType<Font['charToGlyph']> | null = null;
  for (const ch of line) {
    const g = font.charToGlyph(ch);
    if (prev) {
      try {
        x += font.getKerningValue(prev, g) * scale;
      } catch {
        // No kerning for this pair.
      }
    }
    const d = g.getPath(x, 0, fontSize).toPathData(3);
    if (d) for (const sp of flattenPath(d, null, 0.02)) fill.push(sp.points.map(([px, py]) => [px, -py]));
    x += (g.advanceWidth ?? 0) * scale + extra;
    prev = g;
  }
  return { fill, lines: [] as V2[][], width: Math.max(0, x - extra) };
}

function lineRow(font: LineFont, line: string, size: number, extra: number) {
  const scale = size / font.cap;
  const lines: V2[][] = [];
  let x = 0;
  for (const ch of line) {
    const g = font.glyphs.get(ch) ?? font.glyphs.get('?');
    const adv = (g?.adv ?? font.adv) * scale;
    if (g) for (const s of g.strokes) lines.push(s.map(([px, py]) => [x + px * scale, py * scale]));
    x += adv + extra;
  }
  return { fill: [] as V2[][], lines, width: Math.max(0, x - extra) };
}
