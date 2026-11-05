// Engraving during a build: registers each panel that can be engraved, lays its items onto it,
// checks cut-throughs, and works out how each part goes on the sheet.

import type { CaseConfig, EngraveFace, EngraveItem } from '../../model/config';
import { Scope, contours } from '../manifold';
import type { V2 } from '../vec';
import type { EngravePanelInfo, PartEngrave, Warning } from '../types';
import { applyAffine, compilePanel, faceMap, insideOutline, invertAffine, itemShapes, type CompiledPanel, type FaceArtFlat, type LocalShapes, type PanelFrame } from './place';
import { fontInfo, fontState, STENCIL_FONT } from './fonts';

/** What an item is called in a message. */
export function itemLabel(item: EngraveItem, cfg: CaseConfig): string {
  if (item.kind === 'image') return `the ${cfg.engrave.assets[item.asset]?.name ?? 'image'}`;
  const first = item.text.split('\n')[0].trim();
  return `“${first.length > 24 ? `${first.slice(0, 22)}…` : first || 'text'}”`;
}

export class Engraver {
  readonly items: EngraveItem[];
  readonly panels: EngravePanelInfo[] = [];
  readonly compiled = new Map<string, CompiledPanel>();
  private shapeCache = new Map<string, LocalShapes | null>();
  private s: Scope;
  private cfg: CaseConfig;
  private warnings: Warning[];

  constructor(s: Scope, cfg: CaseConfig, warnings: Warning[]) {
    this.s = s;
    this.cfg = cfg;
    this.warnings = warnings;
    this.items = cfg.build === 'laser' ? cfg.engrave.items : [];
  }

  shapes = (item: EngraveItem): LocalShapes | null => {
    if (!this.shapeCache.has(item.id)) this.shapeCache.set(item.id, itemShapes(item, this.cfg.engrave.assets));
    return this.shapeCache.get(item.id)!;
  };

  private patch(id: string, change: Partial<EngraveItem>) {
    return { engrave: { ...this.cfg.engrave, items: this.cfg.engrave.items.map((i) => (i.id === id ? ({ ...i, ...change } as EngraveItem) : i)) } };
  }

  private remove(id: string) {
    return { engrave: { ...this.cfg.engrave, items: this.cfg.engrave.items.filter((i) => i.id !== id) } };
  }

  /** Registers a panel and lays its items onto it. */
  panel(frame: PanelFrame, thickness: number): CompiledPanel {
    const s = this.s;
    const toDesign = invertAffine(faceMap(frame, 'outside'));
    const design = (c: V2[][]) => c.map((poly) => poly.map((p) => applyAffine(toDesign, p)));
    this.panels.push({ key: frame.key, name: frame.name, outline: design(contours(frame.flat)), cutZone: design(contours(frame.cutZone)), thickness });
    const items = this.items.filter((i) => i.panel === frame.key);
    const c = compilePanel(s, frame, items, this.shapes);
    this.compiled.set(frame.key, c);
    const outline = contours(frame.flat);
    const where = frame.name.toLowerCase();
    for (const item of items) {
      const label = itemLabel(item, this.cfg);
      const centre = applyAffine(faceMap(frame, item.face), [item.x, item.y]);
      if (!insideOutline(centre, outline)) {
        this.warnings.push({ key: `engrave:off:${item.id}`, text: `${cap(label)} is off the ${where}.`, fix: { label: 'Move it to the middle', patch: this.patch(item.id, { x: 0, y: 0 }) } });
      }
    }
    // Cut-throughs: clear of edges and joints, nothing falling out, nothing too fine to cut.
    const kerf = this.cfg.laser.kerf;
    const before = frame.flat.decompose().length;
    for (const { item, cs } of c.cutsByItem) {
      const label = itemLabel(item, this.cfg);
      const engraveIt = { label: 'Engrave it instead', patch: this.patch(item.id, { mode: 'fill' }) };
      const stray = s.keep(cs.subtract(frame.cutZone));
      if (stray.area() > 0.5) {
        this.warnings.push({
          key: `engrave:near:${item.id}`,
          text: `${cap(label)} is cut through too close to an edge, joint, slot or screw hole on the ${where}: keep ${(2 * thickness).toFixed(0)} mm clear so the panel stays strong.`,
          fix: engraveIt,
        });
      }
      const left = s.keep(frame.flat.subtract(cs)).decompose();
      if (left.length > before) {
        const stencil = item.kind === 'text' && !fontInfo(item.font)?.stencil;
        this.warnings.push({
          key: `engrave:islands:${item.id}`,
          text: `Cutting ${label} through the ${where} leaves ${left.length - before} piece${left.length - before > 1 ? 's' : ''} that would fall out (like the middle of an O).`,
          fix: stencil ? { label: 'Use the stencil font', patch: this.patch(item.id, { font: STENCIL_FONT }) } : engraveIt,
        });
      }
      for (const piece of left) piece.delete();
      const k = Math.max(0.3, 1.5 * kerf);
      const opened = s.keep(s.keep(cs.offset(-k, 'Round')).offset(k, 'Round'));
      const area = cs.area();
      if (area > 0 && (area - opened.area()) / area > 0.05) {
        const bigger = item.kind === 'text' ? { size: Math.round(item.size * 1.5 * 10) / 10 } : { width: Math.round(item.width * 1.5) };
        this.warnings.push({
          key: `engrave:thin:${item.id}`,
          text: `Parts of ${label} are narrower than about ${(2 * k).toFixed(1)} mm: too fine to cut through cleanly (the laser burns that much away).`,
          fix: { label: 'Make it half as big again', patch: this.patch(item.id, bigger as Partial<EngraveItem>) },
        });
      }
    }
    return c;
  }

  /** Checks that need every panel registered: items on panels that are gone, fonts, images and modes. */
  finish(): Record<string, LocalShapes> {
    const out: Record<string, LocalShapes> = {};
    for (const item of this.items) {
      const label = itemLabel(item, this.cfg);
      const sh = this.shapes(item);
      if (sh) out[item.id] = sh;
      if (!this.compiled.has(item.panel)) {
        this.warnings.push({ key: `engrave:panel:${item.id}`, text: `${cap(label)} is on a panel this case no longer has.`, fix: { label: 'Remove it', patch: this.remove(item.id) } });
        continue;
      }
      if (item.kind === 'image' && !this.cfg.engrave.assets[item.asset]) {
        this.warnings.push({ key: `engrave:asset:${item.id}`, text: 'An engraved image is missing (share links leave photos out). Add it again or remove it.', fix: { label: 'Remove it', patch: this.remove(item.id) } });
        continue;
      }
      if (item.kind === 'text' && !sh) {
        if (fontState(item.font) === 'failed') this.warnings.push({ key: `engrave:font:${item.id}`, text: `The font for ${label} didn't load.`, fix: { label: 'Use Inter Bold', patch: this.patch(item.id, { font: 'inter-bold' }) } });
        continue;
      }
      if (sh?.raster && item.mode !== 'fill') {
        this.warnings.push({ key: `engrave:raster:${item.id}`, text: `${cap(label)} is a photo: it can only be engraved filled. Trace it to outlines to score or cut it.`, fix: { label: 'Engrave it filled', patch: this.patch(item.id, { mode: 'fill' }) } });
      }
      if (sh?.singleLine && item.mode === 'cut') {
        this.warnings.push({ key: `engrave:linecut:${item.id}`, text: `${cap(label)} is in a single-line font, which has no outline to cut round.`, fix: { label: 'Score it instead', patch: this.patch(item.id, { mode: 'score' }) } });
      }
    }
    return out;
  }
}

const cap = (s: string) => (s.startsWith('the ') ? `The ${s.slice(4)}` : s);

/**
 * How a part copy goes on the sheet: the outside up when it is engraved there, else the inside;
 * the other face, if engraved too, goes on a flip sheet.
 */
export function partEngrave(art: Record<EngraveFace, FaceArtFlat | null>, upOutside: boolean): PartEngrave | null {
  if (!art.outside && !art.inside) return null;
  const up: EngraveFace = art.outside ? 'outside' : 'inside';
  return { mirror: (up === 'outside') !== upOutside, top: art[up], flip: art[up === 'outside' ? 'inside' : 'outside'] };
}

/** Joins the art of several walls in one panel (a wrap panel). */
export function mergeArt(list: (FaceArtFlat | null)[]): FaceArtFlat | null {
  const got = list.filter((a): a is FaceArtFlat => !!a);
  if (!got.length) return null;
  return { fill: got.flatMap((a) => a.fill), lines: got.flatMap((a) => a.lines), images: got.flatMap((a) => a.images) };
}

