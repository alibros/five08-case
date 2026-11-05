import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { sheetToDxf, sheetToSvg } from '../export/laser';
import { applyPatch, DEFAULT_CONFIG, mergeConfig, type CaseConfig, type EngraveImage, type EngraveItem, type EngraveText } from '../model/config';
import { buildDesign } from './build';
import { ensureFonts, FONTS, textShapes } from './engrave/fonts';
import { loadFontsFromDisk } from './engrave/fontsNode';
import { clipPolylines, insideOutline, wallAxes } from './engrave/place';
import { setManifold } from './manifold';
import { bounds } from './vec';

beforeAll(async () => {
  setManifold(await Module());
  loadFontsFromDisk();
  await ensureFonts(FONTS.map((f) => f.id));
});

let n = 0;
const text = (over: Partial<EngraveText>): EngraveText => ({
  id: `t${++n}`, kind: 'text', panel: 'case:side-right', face: 'outside', mode: 'fill', x: 0, y: 0, rotation: 0,
  text: 'MODULAR', font: 'inter-bold', size: 12, align: 'center', letterSpacing: 0, lineHeight: 1.4, ...over,
});
const withItems = (items: EngraveItem[], extra: Partial<CaseConfig> = {}): CaseConfig =>
  ({ ...structuredClone(DEFAULT_CONFIG), ...extra, engrave: { items, assets: extra.engrave?.assets ?? {} } });

/** A spot on a panel (design coordinates) where a w × h box sits inside the cut zone. */
function clearSpot(d: ReturnType<typeof buildDesign>, key: string, w: number, h: number): [number, number] {
  const zone = d.engrave.panels.find((p) => p.key === key)!.cutZone;
  for (let r = 0; r < 150; r += 5) {
    for (let a = 0; a < 360; a += 30) {
      const x = r * Math.cos((a * Math.PI) / 180), y = r * Math.sin((a * Math.PI) / 180);
      const pts: [number, number][] = [];
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) pts.push([x - w / 2 + (w * i) / 6, y - h / 2 + (h * j) / 6]);
      if (pts.every((p) => insideOutline(p, zone))) return [Math.round(x), Math.round(y)];
    }
  }
  throw new Error('no clear spot');
}

const sidePart = (d: ReturnType<typeof buildDesign>) => d.flatParts.find((p) => p.name.startsWith('Side panel'))!;

describe('text', () => {
  it('sets capitals to the size asked and centres the block', () => {
    const t = textShapes({ text: 'H', font: 'inter', size: 10, align: 'center', letterSpacing: 0, lineHeight: 1.4 })!;
    const b = bounds(t.fill.flat());
    expect(b.maxY - b.minY).toBeCloseTo(10, 0);
    expect((b.minY + b.maxY) / 2).toBeCloseTo(0, 0);
    expect((b.minX + b.maxX) / 2).toBeCloseTo(0, 0);
  });

  it('gives single-line fonts as strokes and lays out several lines', () => {
    const t = textShapes({ text: 'A\nB', font: 'line-sans', size: 8, align: 'left', letterSpacing: 0, lineHeight: 2 })!;
    expect(t.fill).toEqual([]);
    expect(t.lines.length).toBeGreaterThanOrEqual(2);
    expect(t.h).toBeCloseTo(24, 5);
  });

  it('clips polylines to a shape with a hole', () => {
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][];
    const hole = [[4, 4], [6, 4], [6, 6], [4, 6]] as [number, number][];
    const out = clipPolylines([[[-5, 5], [15, 5]]], [square, hole]);
    expect(out.map((l) => l.map((p) => Math.round(p[0])))).toEqual([[0, 4], [6, 10]]);
  });
});

describe('placing on panels', () => {
  it('reads the right way round on each face', () => {
    // On the right side panel, the outside is up on the sheet and right is +x.
    const d = buildDesign(withItems([text({ x: 40, text: 'I' })]));
    const panels = d.engrave.panels.map((p) => p.key);
    expect(panels).toEqual(expect.arrayContaining(['case:side-left', 'case:side-right', 'case:Back wall', 'case:Floor']));
    const right = d.flatParts.find((p) => p.engrave?.some(Boolean))!;
    const copy = right.engrave!.findIndex(Boolean);
    expect(right.paints[copy]).toBe('case:side-right');
    const e = right.engrave![copy]!;
    expect(e.mirror).toBe(false);
    const ob = bounds(right.contours.flat());
    const ab = bounds(e.top!.fill.flat());
    expect((ab.minX + ab.maxX) / 2 - (ob.minX + ob.maxX) / 2).toBeCloseTo(40, 0);
  });

  it('turns the left side panel over to engrave its outside, and mirrors it there', () => {
    const d = buildDesign(withItems([text({ panel: 'case:side-left', x: 40, text: 'I' })]));
    const part = sidePart(d);
    const copy = part.paints.indexOf('case:side-left');
    const e = part.engrave![copy]!;
    // Seen from outside the left panel, right is towards −x in its flat shape; it is laid other side up.
    expect(e.mirror).toBe(true);
    const ob = bounds(part.contours.flat());
    const ab = bounds(e.top!.fill.flat());
    expect((ab.minX + ab.maxX) / 2 - (ob.minX + ob.maxX) / 2).toBeCloseTo(-40, 0);
    const placed = d.sheets.flatMap((sh) => sh.placements).find((p) => p.part === part && p.copy === copy)!;
    expect(placed.mirrored).toBe(true);
    expect(placed.art?.fill.length).toBeGreaterThan(0);
  });

  it('puts right as seen from behind the back wall towards the left side panel', () => {
    const { r } = wallAxes([1, 0], [0, 1], [1, 0]);
    expect(r[0]).toBeCloseTo(-1);
    // A floor seen from below reads with its top towards the back.
    const floor = wallAxes([0, -1], [1, 0], [1, 0]);
    expect(floor.u[1]).toBeCloseTo(1);
  });

  it('shares a design across a split panel', () => {
    const cfg = withItems([text({ panel: 'case:Back wall', text: 'EURORACK MODULAR SYSTEM', size: 20 })], { hp: 168 });
    cfg.laser = { ...cfg.laser, sheetW: 495, sheetH: 279 };
    const d = buildDesign(cfg);
    const backs = d.flatParts.filter((p) => p.name.startsWith('Back wall'));
    expect(backs.length).toBeGreaterThan(1);
    expect(backs.filter((p) => p.engrave?.[0]?.top?.fill.length).length).toBeGreaterThan(1);
  });
});

describe('both faces', () => {
  it('adds a flip sheet with a mirrored jig and the inside design', () => {
    const d = buildDesign(withItems([text({ text: 'OUT' }), text({ face: 'inside', text: 'IN', mode: 'score' })]));
    const flips = d.sheets.filter((sh) => sh.flip);
    expect(flips.length).toBe(1);
    const p = flips[0].placements[0];
    expect(p.contours).toHaveLength(1);
    expect(p.art?.lines.length).toBeGreaterThan(0);
    expect(d.notes.some((x) => x.includes('flip sheet'))).toBe(true);
    // The jig sits where the part did on its cut sheet.
    const cut = d.sheets.find((sh) => !sh.flip && sh.placements.some((q) => q.part === p.part && q.copy === p.copy))!;
    const q = cut.placements.find((x) => x.part === p.part && x.copy === p.copy)!;
    const a = bounds(q.contours.flat()), b = bounds(p.contours.flat());
    expect(Math.abs(a.minX - b.minX)).toBeLessThan(1);
    expect(Math.abs(a.maxY - b.maxY)).toBeLessThan(1);
    // Flip sheets aren't bought.
    const line = d.bom.find((x) => x.item.includes(' mm sheet,'));
    expect(line?.qty).toBe(d.sheets.length - 1);
  });
});

describe('cutting through', () => {
  it('cuts the shape out of the panel, and splits the side panels when they differ', () => {
    const [x, y] = clearSpot(buildDesign(withItems([])), 'case:side-right', 30, 20);
    const d = buildDesign(withItems([text({ mode: 'cut', text: 'II', x, y })]));
    expect(d.warnings.filter((w) => w.key.startsWith('engrave:'))).toEqual([]);
    const sides = d.flatParts.filter((p) => p.name.startsWith('Side panel'));
    expect(sides.map((p) => p.name)).toEqual(['Side panel (left)', 'Side panel (right)']);
    expect(sides[1].contours.length).toBe(sides[0].contours.length + 2);
  });

  it('warns about middles that fall out, and the stencil font clears it', () => {
    const [x, y] = clearSpot(buildDesign(withItems([])), 'case:side-right', 30, 30);
    const cfg = withItems([text({ mode: 'cut', text: 'O', size: 25, x, y })]);
    const d = buildDesign(cfg);
    const w = d.warnings.find((x) => x.key.startsWith('engrave:islands'));
    expect(w?.fix?.label).toBe('Use the stencil font');
    const fixed = buildDesign(applyPatch(cfg, w!.fix!.patch));
    expect(fixed.warnings.some((x) => x.key.startsWith('engrave:islands'))).toBe(false);
  });

  it('warns when a cut-through is too close to the edge', () => {
    const d = buildDesign(withItems([text({ mode: 'cut', text: 'I', size: 10, y: 300 })]));
    const w = d.warnings.find((x) => x.key.startsWith('engrave:near') || x.key.startsWith('engrave:off'));
    expect(w).toBeDefined();
  });

  it('asks single-line text to be scored rather than cut', () => {
    const d = buildDesign(withItems([text({ mode: 'cut', font: 'line-sans' })]));
    expect(d.warnings.find((x) => x.key.startsWith('engrave:linecut'))?.fix?.patch).toBeDefined();
  });
});

describe('files', () => {
  const photo: EngraveImage = { id: 'p1', kind: 'image', panel: 'case:Back wall', face: 'outside', mode: 'fill', x: 0, y: 0, rotation: 0, asset: 'a1', width: 30, invert: false };
  const assets = { a1: { type: 'raster' as const, name: 'photo', w: 4, h: 2, data: 'data:image/png;base64,AAAA' } };

  it('writes engraving before cuts, in their own colours and layers', () => {
    const d = buildDesign(withItems([text({ text: 'FILL' }), text({ text: 'SCORE', mode: 'score', y: -30 })]));
    const sheet = d.sheets.find((sh) => sh.placements.some((p) => p.art))!;
    const svg = sheetToSvg(sheet);
    expect(svg.indexOf('id="engrave-fill"')).toBeGreaterThan(0);
    expect(svg.indexOf('id="score"')).toBeGreaterThan(svg.indexOf('id="engrave-fill"'));
    expect(svg.indexOf('id="cut"')).toBeGreaterThan(svg.indexOf('id="score"'));
    const dxf = sheetToDxf(sheet);
    expect(dxf).toContain('SCORE');
    expect(dxf.indexOf('8\nENGRAVE')).toBeLessThan(dxf.indexOf('8\nCUT'));
  });

  it('puts photos in the SVG only, and only filled', () => {
    const d = buildDesign(withItems([photo], { engrave: { items: [], assets } }));
    const sheet = d.sheets.find((sh) => sh.placements.some((p) => p.art?.images.length))!;
    expect(sheetToSvg(sheet)).toContain('<image href="data:image/png');
    expect(sheetToDxf(sheet)).not.toContain('data:image');
    expect(d.notes.some((x) => x.includes('Photos'))).toBe(true);
    const cut = buildDesign(withItems([{ ...photo, mode: 'cut' }], { engrave: { items: [], assets } }));
    expect(cut.warnings.find((x) => x.key.startsWith('engrave:raster'))?.fix?.label).toBe('Engrave it filled');
  });
});

describe('saved designs', () => {
  it('opens old designs with no engraving and offers to remove items on missing panels', () => {
    expect(mergeConfig({ hp: 84 }).engrave).toEqual({ items: [], assets: {} });
    const d = buildDesign(withItems([text({ panel: 'case:Nowhere' })]));
    const w = d.warnings.find((x) => x.key.startsWith('engrave:panel'))!;
    expect((w.fix!.patch as { engrave: { items: unknown[] } }).engrave.items).toEqual([]);
  });

  it('leaves engraving out of printed cases with a note', () => {
    const d = buildDesign({ ...withItems([text({})]), build: 'print' });
    expect(d.notes.some((x) => x.includes('laser-only'))).toBe(true);
    expect(d.engrave.panels).toEqual([]);
  });
});

describe('paths', () => {
  it('keeps closed loops whole when simplifying', async () => {
    const { flattenPath, simplify } = await import('./engrave/paths');
    const subs = flattenPath('M-40,0 A40,40 0 1 0 40,0 A40,40 0 1 0 -40,0 Z M-25,0 A25,25 0 1 0 25,0 A25,25 0 1 0 -25,0 Z', [1, 0, 0, 1, 50, 50], 0.03);
    const out = subs.map((s) => simplify(s.points, 0.03));
    expect(out).toHaveLength(2);
    for (const c of out) expect(c.length).toBeGreaterThan(20);
    const b = bounds(out[1]);
    expect(b.w).toBeCloseTo(50, 0);
  });
});
