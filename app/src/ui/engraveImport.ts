// Images for engraving, read in the browser: SVG art becomes outlines, photos become a small
// greyscale picture, and a photo can be traced into outlines at a threshold.

import type { EngraveAsset } from '../model/config';
import { flattenPath, simplify } from '../geometry/engrave/paths';
import { pointInPolygon, signedArea, type V2 } from '../geometry/vec';

/** Photos are kept to this many pixels on their longest side. */
const PHOTO_PX = 1200;
/** Tracing works on a smaller copy, for speed and smoother outlines. */
const TRACE_PX = 700;

export async function importImage(file: File): Promise<EngraveAsset> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'image';
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) return importSvg(await file.text(), name);
  return importPhoto(file, name);
}

/** Orients each outline by how deeply it is nested (outers one way, holes the other), so non-zero filling gives what the SVG showed. */
function orientByDepth(polys: V2[][]): V2[][] {
  return polys.map((c, i) => {
    const depth = polys.reduce((n, o, j) => n + (j !== i && pointInPolygon(c[0], o) ? 1 : 0), 0);
    const ccw = signedArea(c) > 0;
    return (depth % 2 === 0) === ccw ? c : [...c].reverse();
  });
}

const shapeToPath = (el: Element): string | null => {
  const n = (a: string) => Number(el.getAttribute(a) ?? 0);
  switch (el.tagName.toLowerCase()) {
    case 'path': return el.getAttribute('d');
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      const rx = Math.min(w / 2, n('rx') || n('ry')), ry = Math.min(h / 2, n('ry') || n('rx'));
      if (!rx && !ry) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z`;
    }
    case 'circle': {
      const cx = n('cx'), cy = n('cy'), r = n('r');
      return `M${cx - r},${cy}A${r},${r} 0 1 0 ${cx + r},${cy}A${r},${r} 0 1 0 ${cx - r},${cy}Z`;
    }
    case 'ellipse': {
      const cx = n('cx'), cy = n('cy'), rx = n('rx'), ry = n('ry');
      return `M${cx - rx},${cy}A${rx},${ry} 0 1 0 ${cx + rx},${cy}A${rx},${ry} 0 1 0 ${cx - rx},${cy}Z`;
    }
    case 'line': return `M${n('x1')},${n('y1')}L${n('x2')},${n('y2')}`;
    case 'polyline':
    case 'polygon': {
      const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4) return null;
      let d = `M${pts[0]},${pts[1]}`;
      for (let i = 2; i + 1 < pts.length; i += 2) d += `L${pts[i]},${pts[i + 1]}`;
      return el.tagName.toLowerCase() === 'polygon' ? `${d}Z` : d;
    }
    default: return null;
  }
};

/** Reads SVG art: filled shapes become outlines, stroked-only shapes become lines. */
export function importSvg(text: string, name: string): EngraveAsset {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = doc.documentElement;
  if (src.tagName.toLowerCase() !== 'svg') throw new Error('Not an SVG file');
  // Laid out off-screen so the browser works out transforms and styles.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:0;height:0;overflow:hidden';
  const svg = document.importNode(src, true) as unknown as SVGSVGElement;
  host.appendChild(svg);
  document.body.appendChild(host);
  try {
    const rootInv = svg.getCTM()?.inverse() ?? null;
    const fill: V2[][] = [];
    const lines: V2[][] = [];
    const shapes = svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon');
    let all: V2[] = [];
    const tolFor = (bboxSize: number) => Math.max(bboxSize / 3000, 1e-4);
    const vb = svg.viewBox?.baseVal;
    const size = vb && vb.width ? Math.max(vb.width, vb.height) : 1000;
    for (const el of shapes) {
      if (el.closest('defs, clipPath, mask, symbol, marker, pattern')) continue;
      const d = shapeToPath(el);
      if (!d) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const ctm = (el as SVGGraphicsElement).getCTM();
      const m = ctm && rootInv ? rootInv.multiply(ctm) : ctm;
      const matrix = m ? [m.a, m.b, m.c, m.d, m.e, m.f] : null;
      const subs = flattenPath(d, matrix, tolFor(size));
      const filled = style.fill !== 'none' && el.tagName.toLowerCase() !== 'line' && el.tagName.toLowerCase() !== 'polyline';
      const stroked = style.stroke !== 'none' && style.stroke !== '';
      if (filled) {
        const polys = subs.map((sp) => simplify(sp.points, tolFor(size))).filter((c) => c.length > 2);
        fill.push(...orientByDepth(polys));
      } else if (stroked) {
        lines.push(...subs.map((sp) => (sp.closed ? [...sp.points, sp.points[0]] : sp.points)));
      }
      all = all.concat(...subs.map((sp) => sp.points));
    }
    if (!all.length) throw new Error('No shapes found in the SVG');
    return normalise(name, fill, lines, all);
  } finally {
    host.remove();
  }
}

/** Centres art on its middle and turns it y-up. */
function normalise(name: string, fill: V2[][], lines: V2[][], pts: V2[]): EngraveAsset {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const tr = (c: V2[]) => c.map(([x, y]): V2 => [x - cx, cy - y]);
  return { type: 'vector', name, w: Math.max(maxX - minX, 1e-6), h: Math.max(maxY - minY, 1e-6), fill: fill.map(tr), lines: lines.map(tr) };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read that image"));
    img.src = src;
  });
}

/** A photo: scaled down, made greyscale on white, kept as a JPEG data URL. */
async function importPhoto(file: File, name: string): Promise<EngraveAsset> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, PHOTO_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.filter = 'grayscale(1)';
    ctx.drawImage(img, 0, 0, w, h);
    return { type: 'raster', name, w, h, data: canvas.toDataURL('image/jpeg', 0.88) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The dark parts of a photo (or the light parts, inverted) as outlines, in pixels of a TRACE_PX copy. */
export async function tracePhoto(asset: Extract<EngraveAsset, { type: 'raster' }>, threshold: number, invert: boolean): Promise<EngraveAsset> {
  const img = await loadImage(asset.data);
  const k = Math.min(1, TRACE_PX / Math.max(asset.w, asset.h));
  const w = Math.max(1, Math.round(asset.w * k)), h = Math.max(1, Math.round(asset.h * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
    on[i] = (invert ? lum > threshold : lum < threshold) ? 1 : 0;
  }
  const loops = traceLoops(on, w, h).map((c) => simplify(c, 0.7)).filter((c) => c.length > 3 && Math.abs(signedArea(c)) > 2);
  const all = loops.flat();
  if (!all.length) throw new Error('Nothing dark enough to trace at that threshold');
  return { ...normalise(`${asset.name} (traced)`, loops, [], [[0, 0], [w, h], ...all]) };
}

/**
 * Outlines of the set pixels: every edge between a set and an unset pixel, walked into loops
 * that keep set pixels on their left.
 */
function traceLoops(on: Uint8Array, w: number, h: number): V2[][] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? on[y * w + x] : 0);
  // Directed edges from vertex to vertex (vertices are pixel corners, (w + 1) per row).
  const next = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = next.get(k);
    if (list) list.push(key(x1, y1));
    else next.set(k, [key(x1, y1)]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!on[y * w + x]) continue;
      if (!at(x, y - 1)) add(x + 1, y, x, y);
      if (!at(x - 1, y)) add(x, y, x, y + 1);
      if (!at(x, y + 1)) add(x, y + 1, x + 1, y + 1);
      if (!at(x + 1, y)) add(x + 1, y + 1, x + 1, y);
    }
  }
  const loops: V2[][] = [];
  const xy = (k: number): V2 => [k % (w + 1), Math.floor(k / (w + 1))];
  for (const [start, outs] of next) {
    while (outs.length) {
      const loop: V2[] = [xy(start)];
      let cur = outs.pop()!;
      let guard = 0;
      while (cur !== start && guard++ < 4 * (w + 1) * (h + 1)) {
        loop.push(xy(cur));
        const list = next.get(cur);
        if (!list || !list.length) break;
        cur = list.pop()!;
      }
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
}
