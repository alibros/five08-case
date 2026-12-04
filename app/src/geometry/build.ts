// Turns a CaseConfig into parts: flat laser parts, printable solids and preview meshes.
// 3D "profile space": x = depth (back +), y = up, z = across the width (left 0 → right +).

import type { CrossSection, Manifold } from 'manifold-3d';
import * as THREE from 'three';
import { flipSheets, nest, type Sheet } from '../export/laser';
import { applyPatch, type CaseConfig, type Fix } from '../model/config';
import { baseSwatch, colourKind, RAILS_PAINT, swatchName, swatchOf, type Swatch } from '../model/colours';
import { BUS_PRESETS, CONNECTORS, HP_MM, LASER_MATERIALS, connectorName, maxSpan, M3, PIN, PSU_PRESETS, RAILS, SHEET_EDGE, TONGUE_MIN_WALL, railEndScrew, railSpec, stockRailsFit } from '../model/specs';
import { clipLines, labelSpot, findSpot, splitToFit } from './flatten';
import { Scope, circle, contours, meshData, mf, polygon, rect, union, unionSolids } from './manifold';
import {
  cornerNotches, cutoutExtent, cutoutShape, fingerLayout, hingeSlits, jointLayout, stadium, ventSlots, wallMatrix, type SlotCheck,
} from './panels';
import type { ExplodeMove } from './explode';
import { orientForPrint, printBody, printedRailSegments, railJoints, SCARF, splitForPrinter } from './print';
import { maxOpen, minBarFor, sideWindows, WINDOW_BORDER, WINDOW_PANELS, wallWindows, windowArea, windowsInRegion, windowSpecs, type WindowPanel, type WindowSpec } from './windows';
import { planRibs } from './supports';
import { Engraver, mergeArt, partEngrave } from './engrave/engraver';
import { artOnPiece, applyAffine, wallAxes, type CompiledPanel, type FaceArtFlat } from './engrave/place';
import { busParts, psuParts, railParts, railScrewHeads, type HardwarePart } from './hardware';
import { rackPower } from '../model/modulargrid';
import { laserTestSheet, printTestParts } from './testPieces';
import {
  bendLength, bendSection, computeProfile, topAngle, wallSection, type CaseProfile, type ProfileWarning, type RowGeom, type Shell, type WallPiece,
} from './profile';
import type {
  BomLine, Design, Estimates, FlatPart, PartEngrave, PartGroup, PreviewItem, ShellParts, SolidPart, StripFlat, Tally, Warning,
} from './types';
import { add, bounds, dot, frameRect, mul, normalize, polygonGap, sub, type V2 } from './vec';

export type { BomLine, Design, FlatPart, PartGroup, PreviewItem, SolidPart } from './types';

/** g/cm³; walls print close to solid, so this slightly overestimates a sparse-infill print. */
const PETG_DENSITY = 1.27;

/**
 * After windows are laid out: a note for any panel with no room for them, a warning (with a fix)
 * for bars too thin for the window size or a panel opened too far, and a note listing the
 * windowed panels. Returns their names.
 */
function checkWindows(
  specs: Partial<Record<WindowPanel, WindowSpec>>, opened: Partial<Record<WindowPanel, number[]>>, cfg: CaseConfig,
  warnings: Warning[], notes: string[], build: 'laser' | 'print',
): string[] {
  const windowed: string[] = [];
  const set = (panel: WindowPanel, spec: WindowSpec) => {
    const windows = { ...specs, [panel]: spec };
    return build === 'laser' ? { laser: { ...cfg.laser, windows } } : { print: { ...cfg.print, windows } };
  };
  for (const pnl of WINDOW_PANELS) {
    const spec = specs[pnl.id];
    if (!spec) continue;
    const opens = opened[pnl.id];
    if (!opens) {
      notes.push(`No room for windows in the ${pnl.label.toLowerCase()} at that size: try smaller windows.`);
      continue;
    }
    windowed.push(pnl.label.toLowerCase());
    const open = Math.max(...opens);
    const minBar = minBarFor(spec);
    if (spec.bar < minBar) {
      warnings.push({
        key: `windows:bars:${pnl.id}`,
        text: `The bars between the ${pnl.label.toLowerCase()}'s ${spec.size} mm windows are only ${spec.bar} mm: long, thin bars flex. Windows that size want bars of at least ${minBar} mm.`,
        fix: { label: `Use ${minBar} mm bars`, patch: set(pnl.id, { ...spec, bar: minBar }) },
      });
    } else if (open > maxOpen(spec.shape)) {
      warnings.push({
        key: `windows:open:${pnl.id}`,
        text: `The ${pnl.label.toLowerCase()} is ${Math.round(open * 100)}% open: windows that big with ${spec.bar} mm bars leave it floppy. Keep ${spec.shape === 'slot' ? 'slotted panels' : 'panels'} under ${Math.round(maxOpen(spec.shape) * 100)}% open${spec.shape === 'slot' ? ' (slots have no diagonal bars to brace them)' : ''}.`,
        fix: { label: `Use ${spec.bar + 3} mm bars`, patch: set(pnl.id, { ...spec, bar: spec.bar + 3 }) },
      });
    }
  }
  if (windowed.length) {
    const list = windowed.join(', ').replace(/, ([^,]*)$/, ' and $1');
    notes.push(build === 'laser'
      ? `Windows in the ${list}: each panel keeps a solid border and bars between windows, clear of seams, dovetails, tabs, slots, rail holes and fixings.`
      : `Windows in the ${list}: each panel keeps a solid border and bars between windows, clear of the seams, rails and fixings. Upright panels' windows slope at 45° or steeper, so nothing needs support.`);
  }
  return windowed;
}

/** A thin rectangle along a segment (score lines in the preview). */
function segmentQuad(a: V2, b: V2, w: number): V2[] {
  const d = normalize(sub(b, a));
  const n: V2 = [-d[1] * w / 2, d[0] * w / 2];
  return [add(a, n), add(b, n), sub(b, n), sub(a, n)];
}

function laserEstimates(sheets: Sheet[]): Estimates {
  const perimeter = (poly: V2[]) => poly.reduce((a, p, i) => a + Math.hypot(...sub(poly[(i + 1) % poly.length], p)), 0);
  const area = (poly: V2[]) => poly.reduce((a, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return a + (p[0] * q[1] - q[0] * p[1]) / 2;
  }, 0);
  let cutLength = 0;
  let engraveArea = 0;
  let scoreLength = 0;
  const cutSheets = sheets.filter((sh) => !sh.flip);
  for (const sh of sheets) {
    for (const p of sh.placements) {
      if (!p.art) continue;
      engraveArea += Math.abs(p.art.fill.reduce((a, c) => a + area(c), 0));
      for (const l of p.art.lines) for (let i = 0; i + 1 < l.length; i++) scoreLength += Math.hypot(...sub(l[i + 1], l[i]));
    }
  }
  const sheetUse = cutSheets.map((sh) => {
    let used = 0;
    for (const p of sh.placements) {
      for (const c of p.contours) {
        cutLength += perimeter(c);
        used += area(c);
      }
      for (const l of p.lines) cutLength += Math.hypot(...sub(l[1], l[0]));
    }
    return Math.abs(used) / (sh.width * sh.height);
  });
  return { cutLength, sheetUse, engraveArea, scoreLength };
}

/** The example modules' parts, each merged into one mesh per row, with how each is finished. */
const MODULE_PARTS = {
  black: { color: '#1c1d20', finish: 'anodised' },
  alu: { color: '#c4c7cc', finish: 'anodised' },
  white: { color: '#e6e4de', finish: 'plastic' },
  navy: { color: '#26324a', finish: 'anodised' },
  knobBlack: { color: '#17181a', finish: 'plastic' },
  knobCream: { color: '#e8e0cc', finish: 'plastic' },
  capRed: { color: '#d4402c', finish: 'plastic' },
  capBlue: { color: '#2f6db0', finish: 'plastic' },
  capYellow: { color: '#e5b52f', finish: 'plastic' },
  printLight: { color: '#e4e4de', finish: 'plastic' },
  printDark: { color: '#2b2c2f', finish: 'plastic' },
  metal: { color: '#c9ccd2', finish: 'metal' },
  hole: { color: '#0a0a0b', finish: 'plastic' },
  ledRed: { color: '#ff4a3a', finish: 'plastic' },
  ledGreen: { color: '#62e386', finish: 'plastic' },
  button: { color: '#8e9298', finish: 'plastic' },
} as const satisfies Record<string, { color: string; finish: 'metal' | 'anodised' | 'plastic' }>;
type ModulePart = keyof typeof MODULE_PARTS;

/** Row-local frame: x across the width, y along the face, z out of the panels. */
function rowFrame(r: RowGeom): THREE.Matrix4 {
  const out = [-r.inward[0], -r.inward[1]];
  return new THREE.Matrix4().set(
    0, r.dir[0], out[0], r.start[0],
    0, r.dir[1], out[1], r.start[1],
    1, 0, 0, 0,
    0, 0, 0, 1,
  );
}

/**
 * A plausible-looking row of modules (same layout every time for a given row and width), for a
 * sense of scale: panels in black, brushed aluminium, white or navy, each laid out as a kind of
 * module (oscillator, filter, sequencer, mixer, digital, utility) with the knobs, jacks, LEDs,
 * buttons, faders and screens such a module has, panel screws and printed label marks.
 */
function exampleModules(s: Scope, r: RowGeom, hp: number, z0: number, placed?: { col: number; hp: number; seed: number }[]): Record<ModulePart, Manifold | null> {
  const M = mf().Manifold;
  const f = r.format;
  const y0 = (f.pitch - f.panelHeight) / 2;
  const ph = f.panelHeight;
  const tall = f.id === '3U';
  let seed = 1013 * (r.index + 1) + hp;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const parts = Object.fromEntries(Object.keys(MODULE_PARTS).map((k) => [k, [] as Manifold[]])) as Record<ModulePart, Manifold[]>;
  const add = (part: ModulePart, m: Manifold, at: [number, number, number], turn = 0) => {
    let out = s.keep(m);
    if (turn) out = s.keep(out.rotate([0, 0, turn]));
    parts[part].push(s.keep(out.translate(at)));
  };
  const cyl = (h: number, r0: number, r1 = r0, n = 18) => M.cylinder(h, r0, r1, n);
  const box = (x: number, y: number, z: number) => M.cube([x, y, z], true);
  const T = 2; // Panel thickness: everything on the face starts at z = T.

  // The shapes on a panel. `light` says whether the panel is pale (so its print is dark).
  type Knob = 'davies' | 'cream' | 'mini' | 'cap' | 'trim' | 'encoder';
  const knob = (kind: Knob, x: number, y: number, size: number, light: boolean) => {
    const turn = -150 + rand() * 300;
    const line = (len: number, z: number, part: ModulePart) => {
      // A pointer line from the middle to the rim, turned to where the knob is set.
      const m = s.keep(s.keep(box(0.9, len, 0.4)).translate([0, len / 2, 0]));
      parts[part].push(s.keep(s.keep(m.rotate([0, 0, turn])).translate([x, y, z])));
    };
    if (kind === 'davies') {
      add('knobBlack', cyl(3, size * 1.18, size * 1.12, 22), [x, y, T]);
      add('knobBlack', cyl(12, size * 0.82, size * 0.7, 22), [x, y, T + 3]);
      line(size * 0.68, T + 15.2, 'printLight');
    } else if (kind === 'cream') {
      add('knobCream', cyl(11, size, size * 0.9, 24), [x, y, T]);
      line(size * 0.85, T + 11.2, 'printDark');
    } else if (kind === 'mini') {
      add('knobBlack', cyl(9, size, size * 0.85, 20), [x, y, T]);
      line(size * 0.8, T + 9.2, 'printLight');
    } else if (kind === 'cap') {
      add('knobBlack', cyl(10, size, size * 0.9, 24), [x, y, T]);
      add(pick(['capRed', 'capBlue', 'capYellow'] as const), cyl(1.4, size * 0.78, size * 0.74, 24), [x, y, T + 10]);
    } else if (kind === 'trim') {
      add('knobCream', cyl(5, size, size, 16), [x, y, T]);
      line(size * 0.9, T + 5.2, 'printDark');
    } else {
      add('metal', cyl(4, size * 0.75, size * 0.75, 24), [x, y, T]);
      add('metal', cyl(10, size, size * 0.95, 24), [x, y, T + 4]);
    }
    // The marks round it: a short arc of printed ticks below on bigger knobs.
    if (size >= 6 && kind !== 'trim') {
      for (const a of [-130, 0, 130]) {
        const rad = (a * Math.PI) / 180;
        const d = size * 1.25 + 2.5;
        add(light ? 'printDark' : 'printLight', box(0.8, 2, 0.1), [x + Math.sin(rad) * d, y + Math.cos(rad) * d, T + 0.05], -a);
      }
    }
  };
  const jack = (x: number, y: number, light: boolean, label = true) => {
    add('metal', cyl(1.8, 4.1, 4.1, 6), [x, y, T]);
    add('metal', cyl(2.6, 3, 3, 14), [x, y, T + 1.8]);
    add('hole', cyl(0.4, 1.9, 1.9, 12), [x, y, T + 4.4]);
    if (label) add(light ? 'printDark' : 'printLight', box(5, 1.1, 0.1), [x, y + 6.6, T + 0.05]);
  };
  const led = (x: number, y: number) => add(rand() < 0.6 ? 'ledRed' : 'ledGreen', cyl(1.6, 1.5, 1.4, 12), [x, y, T]);
  const button = (x: number, y: number) => {
    add('button', box(6.5, 6.5, 2.4), [x, y, T + 1.2]);
    add('button', cyl(2.2, 2.4, 2.2, 16), [x, y, T + 2.4]);
  };
  const fader = (x: number, yLo: number, yHi: number, light: boolean) => {
    add('hole', box(2.2, yHi - yLo, 0.3), [x, (yLo + yHi) / 2, T + 0.15]);
    add(light ? 'knobBlack' : 'knobCream', box(8, 5, 8), [x, yLo + (yHi - yLo) * (0.2 + rand() * 0.6), T + 0.3 + 4]);
    for (let k = 0; k <= 4; k++) add(light ? 'printDark' : 'printLight', box(3, 0.6, 0.1), [x - 7, yLo + ((yHi - yLo) * k) / 4, T + 0.05]);
  };

  // Imported modules sit where they are in the rack (gaps left empty); otherwise a made-up row.
  const widths = [4, 6, 8, 8, 10, 12, 12, 14, 16, 20];
  const slots = placed ?? (() => {
    const list: { col: number; hp: number; seed: number }[] = [];
    for (let x = 0; x < hp;) {
      const w = Math.min(hp - x, widths[Math.floor(rand() * widths.length)]);
      list.push({ col: x, hp: w, seed: list.length });
      x += w;
    }
    return list;
  })();
  for (const { col, hp: w } of slots) {
    const xa = z0 + col * HP_MM + 0.1;
    const width = w * HP_MM - 0.2;
    const cx = xa + width / 2;
    const finish: ModulePart = (() => {
      const v = rand();
      return v < 0.45 ? 'black' : v < 0.75 ? 'alu' : v < 0.9 ? 'white' : 'navy';
    })();
    const light = finish === 'alu' || finish === 'white';
    const ink: ModulePart = light ? 'printDark' : 'printLight';
    add(finish, box(width, ph, T), [cx, y0 + ph / 2, T / 2]);
    // Panel screws in the rail holes: one each end on narrow panels, two on wide ones.
    const screwXs = w >= 10 ? [xa + 7.5, xa + width - 7.5] : [xa + 7.5];
    for (const sx of screwXs) for (const sy of [y0 + 3, y0 + ph - 3]) {
      add('metal', cyl(1.2, 2.8, 2.6, 16), [sx, sy, T]);
      add('hole', box(3, 0.6, 0.2), [sx, sy, T + 1.3]);
    }
    const cols = Math.max(1, Math.floor(w / 4));
    const pitch = width / cols;
    const colX = (c: number) => xa + pitch * (c + 0.5);
    if (!tall) {
      // A 1U tile: a row of small knobs over a row of jacks.
      for (let c = 0; c < cols; c++) {
        knob(light ? 'mini' : pick(['mini', 'cap'] as const), colX(c), y0 + ph * 0.66, 4, light);
        jack(colX(c), y0 + ph * 0.28, light, false);
      }
      continue;
    }
    // The module's name, printed along the top.
    add(ink, box(Math.min(width * 0.6, 26), 2.4, 0.1), [cx, y0 + ph - 11, T + 0.05]);
    add(ink, box(Math.min(width * 0.35, 14), 1.1, 0.1), [cx, y0 + ph - 15, T + 0.05]);
    const big: Knob = light ? 'cream' : pick(['davies', 'davies', 'cream'] as const);
    const small: Knob = light ? pick(['mini', 'trim', 'cap'] as const) : pick(['mini', 'cap', 'davies'] as const);
    const jackRows = (n: number) => {
      for (let k = 0; k < n; k++) for (let c = 0; c < cols; c++) jack(colX(c), y0 + 12 + k * 15.5, light);
    };
    const kind = w <= 6 ? 'util' : pick(w >= 12 ? ['osc', 'filter', 'seq', 'mixer', 'digital'] as const : ['osc', 'filter', 'mixer', 'digital', 'util'] as const);
    if (kind === 'osc') {
      knob(big, cx, y0 + ph - 36, Math.min(10, width * 0.22), light);
      const side = Math.min(width * 0.28, 22);
      knob(small === 'trim' ? 'mini' : small, cx - side, y0 + ph - 66, 6, light);
      knob(small === 'trim' ? 'mini' : small, cx + side, y0 + ph - 66, 6, light);
      for (let c = 0; c < cols; c++) knob('trim', colX(c), y0 + 45, 3.2, light);
      led(cx, y0 + ph - 54);
      jackRows(2);
    } else if (kind === 'filter') {
      knob(big, cx, y0 + ph - 44, Math.min(13, width * 0.27), light);
      for (let c = 0; c < cols; c++) knob(small, colX(c), y0 + 58, 5, light);
      led(xa + width - 6, y0 + ph - 22);
      jackRows(2);
    } else if (kind === 'seq') {
      const steps = Math.min(8, Math.max(4, Math.floor(w / 2)));
      const sp = (width - 8) / steps;
      for (let i = 0; i < steps; i++) {
        const x = xa + 4 + sp * (i + 0.5);
        led(x, y0 + ph - 24);
        knob('mini', x, y0 + ph - 38, Math.min(4.2, sp * 0.36), light);
        knob('mini', x, y0 + ph - 56, Math.min(4.2, sp * 0.36), light);
        button(x, y0 + 50);
      }
      jackRows(2);
    } else if (kind === 'mixer') {
      const n = Math.max(2, Math.min(4, Math.floor(w / 3)));
      for (let i = 0; i < n; i++) fader(xa + (width / n) * (i + 0.5) + 3, y0 + 52, y0 + ph - 24, light);
      jackRows(2);
    } else if (kind === 'digital') {
      // A small screen in a dark bezel, an encoder and two buttons.
      const sw = Math.min(width - 10, 34);
      add('hole', box(sw + 4, 18, 0.8), [cx, y0 + ph - 30, T + 0.4]);
      add('navy', box(sw, 13, 0.3), [cx, y0 + ph - 30, T + 0.95]);
      knob('encoder', cx, y0 + ph - 60, 7, light);
      button(cx - Math.min(14, width * 0.3), y0 + 56);
      button(cx + Math.min(14, width * 0.3), y0 + 56);
      jackRows(2);
    } else {
      // A narrow utility: a column of small knobs or trimmers, an LED, and jacks most of the way up.
      const knobsN = w <= 4 ? 2 : 3;
      for (let k = 0; k < knobsN; k++) knob(k === 0 ? small : 'trim', cx, y0 + ph - 28 - k * 17, k === 0 ? 5 : 3.4, light);
      led(cx, y0 + ph - 28 - knobsN * 17 + 4);
      jackRows(3);
    }
  }
  const merge = (list: Manifold[]) => (list.length ? s.keep(M.compose(list)) : null);
  return Object.fromEntries(Object.entries(parts).map(([k, list]) => [k, merge(list)])) as Record<ModulePart, Manifold | null>;
}

const PSU_LABEL = (cfg: CaseConfig) => {
  const p = PSU_PRESETS.find((x) => x.id === cfg.psu.preset);
  return p && p.id !== 'custom' ? p.label : `Power supply, ${cfg.psu.w} × ${cfg.psu.d} × ${cfg.psu.h} mm`;
};

const BUS_LABEL = (cfg: CaseConfig) => {
  const p = BUS_PRESETS.find((x) => x.id === cfg.bus.preset);
  return p && p.id !== 'custom' ? p.label : `Bus board, ${cfg.bus.w} × ${cfg.bus.d} mm`;
};

const COLORS = {
  laserSide: '#c9a27a',
  laserWall: '#d9b58f',
  laserHinge: '#e4c39e',
  print: ['#5b8def', '#e07a5f', '#81b29a', '#f2cc8f', '#9b7ede', '#4ecdc4'],
  rail: '#b8bcc4',
  railPrinted: '#f4a259',
  module: '#2b2d33',
  ghost: '#7aa2ff',
  psu: '#ff9f43',
  bus: '#4fbf8b',
};

const ROLE_NAMES: Record<string, string> = {
  front: 'Front wall',
  floor: 'Floor',
  back: 'Back wall',
  cap: 'Top cap',
  filler: 'Filler strip',
  lid: 'Panel',
};

/** The side profile for a config, with the joint settings the builder uses. */
/** Side panel beyond the walls: laser panels keep at least 2 mm round the walls' tabs; a printed body can be flush. */
export const sideMarginOf = (cfg: CaseConfig) => (cfg.build === 'laser' ? Math.max(2, cfg.sideMargin) : Math.max(0, cfg.sideMargin));

/** Living hinges bend reliably down to this many times the sheet thickness. */
export const HINGE_MIN_RADIUS = 5;
/** The flat a wrap's end keeps for its joints into the side panels: two fingers, or a full tab, and some. */
export const wrapEndFlat = (cfg: CaseConfig) => Math.max(25, (cfg.laser.joint === 'finger' ? 2 * cfg.laser.fingerWidth : cfg.laser.tabLength) + 10);

function profileOf(cfg: CaseConfig): CaseProfile {
  const laser = cfg.build === 'laser';
  const hinges = laser && cfg.laser.corners === 'hinge';
  return computeProfile(cfg, laser ? cfg.laser.thickness : cfg.print.wall, {
    margin: laser && cfg.laser.joint === 'finger' ? 0 : sideMarginOf(cfg),
    cornerFingers: laser && cfg.laser.corners === 'finger',
    bendRadius: hinges || (!laser && cfg.print.corners === 'rounded') ? cfg.bendRadius : 0,
    // Living hinges: each end of the wrap keeps a flat long enough for proper tabs into the side
    // panels (its bend tightens to leave it, down to the radius the hinge check accepts).
    endFlat: hinges ? wrapEndFlat(cfg) : 0,
    minBend: hinges ? HINGE_MIN_RADIUS * cfg.laser.thickness : 0,
  });
}

/**
 * The first suggested change that clears a profile warning without raising a new one. The
 * profile takes a fraction of a millisecond, so every suggestion is tried for real.
 */
function workingFix(cfg: CaseConfig, profile: CaseProfile, tries: Fix[], clears: (p: CaseProfile, c: CaseConfig) => boolean): Fix | undefined {
  const before = new Set(profile.warnings.map((x) => x.key));
  return tries.find((f) => {
    try {
      const c = applyPatch(cfg, f.patch);
      const p = profileOf(c);
      return clears(p, c) && p.warnings.every((x) => before.has(x.key));
    } catch {
      return false;
    }
  });
}
const profileFix = (cfg: CaseConfig, profile: CaseProfile, w: ProfileWarning) =>
  workingFix(cfg, profile, w.tries, (p) => !p.warnings.some((x) => x.key === w.key));

/** Tightest living-hinge bend as built (short walls can pull a corner below the setting). */
const tightestBend = (p: CaseProfile, cfg: CaseConfig) =>
  Math.min(...[p.case, p.lid].flatMap((sh) => sh?.bends.map((b) => b.radius) ?? []), cfg.bendRadius);

/** Sizes counting down from `from` in `step`s, not below `min`. */
const countDown = (from: number, step: number, min: number) =>
  Array.from({ length: Math.max(0, Math.floor((from - min) / step)) + 1 }, (_, i) => from - i * step);

/** A warning while the design is built: `tries` are fixes to check by rebuilding when no direct one was found. */
type Found = Warning & { tries?: Fix[] };

/** More space below makes the side panels and back wall taller, and gives room under the modules. */
/** The body-section joint a print gets: a tongue needs walls thick enough, or it falls back to flanges. */
export const printJointUsed = (cfg: CaseConfig) => (cfg.print.joint === 'tongue' && cfg.print.wall < TONGUE_MIN_WALL ? 'flange' : cfg.print.joint);

const PRINT_JOINT_NOTE: Record<CaseConfig['print']['joint'], string> = {
  flange: `Body sections bolt together through the internal flanges with M3 × 16 bolts and nuts; ${PIN.hole} mm holes take 1.75 mm filament pins.`,
  inserts: 'Body sections screw together through the internal flanges: melt an M3 heat-set insert into each lug of the lower section, then M3 × 10 screws from the upper one. They come apart as often as you like.',
  tongue: 'Body sections slot together with a tongue and groove round the walls: glue them (CA or epoxy).',
  finger: 'Body sections interlock with fingers in the walls: glue them (CA or epoxy) and clamp them on a flat surface.',
  pins: `Body sections line up on 1.75 mm filament pins in ${PIN.hole} mm holes round the walls: glue the pins and the seam faces (CA or epoxy).`,
};

const spaceBelowTries = (cfg: CaseConfig): Fix[] =>
  [10, 20, 30, 45, 60].map((n) => ({ label: `Add ${n} mm space below`, patch: { bottomClearance: cfg.bottomClearance + n } }));

export function buildDesign(cfg: CaseConfig, findFixes = true): Design {
  const s = new Scope();
  let d: Design;
  try {
    d = build(cfg, s, !findFixes);
  } finally {
    s.dispose();
  }
  if (findFixes) rebuildFixes(cfg, d);
  return d;
}

/**
 * For warnings without a direct fix, rebuilds the case with each suggestion until one clears the
 * warning without raising a new one. A build takes tens of milliseconds, so the tries are time-boxed.
 */
function rebuildFixes(cfg: CaseConfig, d: Design) {
  const before = new Set(d.warnings.map((w) => w.key));
  // Big designs take longer to build: stop trying after about a second rather than after a count.
  const deadline = performance.now() + 1000;
  for (const w of d.warnings as Found[]) {
    for (const f of w.fix ? [] : w.tries ?? []) {
      if (performance.now() > deadline) break;
      try {
        const after = buildDesign(applyPatch(cfg, f.patch), false).warnings;
        if (!after.some((x) => x.key === w.key) && after.every((x) => before.has(x.key))) {
          w.fix = f;
          break;
        }
      } catch {
        // A suggestion that can't be built is no fix.
      }
    }
    delete w.tries;
  }
}

/** `check` builds only what the warnings need (no preview meshes, nesting or test pieces), for trying fixes. */
function build(cfg: CaseConfig, s: Scope, check = false): Design {
  const laser = cfg.build === 'laser';
  const t = laser ? cfg.laser.thickness : cfg.print.wall;
  const ts = laser ? cfg.laser.thickness : cfg.print.side;
  // Set when custom seam positions leave a piece too long for the sheet or bed.
  const seamReport = { ignored: false };
  const fingers = laser && cfg.laser.joint === 'finger';
  const hinges = laser && cfg.laser.corners === 'hinge';
  const profile = profileOf(cfg);
  const W = profile.internalWidth;
  // Ribs that stiffen a wide case and hold its rails up halfway along.
  const ribT = laser ? t : cfg.print.wall;
  const ribs = planRibs(s, cfg, profile, W, ribT, railJoints(cfg, W));
  const ribName = (i: number) => (ribs.length === 1 ? 'Centre support' : `Support ${i + 1}`);
  const warnings: Found[] = profile.warnings.map((w) => ({ key: w.key, text: w.text, fix: profileFix(cfg, profile, w) }));
  const moveCutout = (id: string, change: Partial<CaseConfig['cutouts'][number]>) =>
    ({ cutouts: cfg.cutouts.map((c) => (c.id === id ? { ...c, ...change } : c)) });
  const notes: string[] = [];
  const engraver = new Engraver(s, cfg, warnings);
  if (!laser && cfg.engrave.items.length) notes.push('Engraving is laser-only for now: your engraving designs are kept, but a printed case leaves them out.');
  // Seen from above, which way is the back of the case (for reading text on a floor or top).
  const backDir: V2 = profile.case.walls.find((w) => w.role === 'back')?.n ?? [1, 0];
  if (cfg.rack) {
    const onRows = cfg.rack.modules.filter((m) => cfg.rows.some((r) => r.id === m.rowId));
    const gone = cfg.rack.modules.length - onRows.length;
    if (gone) notes.push(`${gone} imported module${gone > 1 ? 's were' : ' was'} on a row that has since been removed.`);
    const p = rackPower(onRows);
    if (onRows.length) {
      notes.push(`${cfg.rack.name}: ${onRows.length} modules drawing +12 V ${p.plus12} mA, −12 V ${p.minus12} mA, +5 V ${p.plus5} mA (ModularGrid's figures). Choose a supply with 20–25% to spare.`);
    }
  }
  const rail = RAILS[cfg.rail];
  const useBolts = laser && cfg.laser.joint === 'tbolt';
  const tally: Tally = { tbolts: 0, flangeBolts: 0, flangeInserts: 0, pins: 0 };
  // T-bolt nut pocket: at least one sheet thickness in from the wall end so the edge can't break out.
  const NUT_AT = Math.max(5, t);
  // A stock bolt long enough to pass the side panel and the nut with a thread to spare; its slot
  // in the wall runs 1 mm past the tip, so the head always pulls up tight.
  const BOLT = [10, 12, 16, 20, 25, 30].find((l) => l >= ts + NUT_AT + M3.hexNutThick + 1) ?? 30;
  const SHANK = BOLT - ts + 1;
  // Material left between a slot and a rail-end hole or the panel outline (thin webs split).
  const WEB = Math.max(4.5, 1.5 * ts);

  if (hinges) {
    if (!cfg.laser.material.startsWith('ply')) {
      const ply = LASER_MATERIALS.filter((m) => m.id.startsWith('ply')).sort((a, b) => Math.abs(a.thickness - t) - Math.abs(b.thickness - t))[0];
      warnings.push({
        key: 'hinge:material',
        text: 'Living hinges need plywood: acrylic and MDF crack when bent.',
        fix: { label: `Switch to ${ply.label.toLowerCase()}`, patch: { laser: { material: ply.id, thickness: ply.thickness, kerf: ply.kerf } } },
      });
    }
    // An end of the wrap too short to bend to and still hold is left out: say where the gap is.
    const left = new Set(profile.case.edges.filter((e) => e.kind === 'seam' && e.role).map((e) => e.role));
    if (left.has('front')) notes.push('The front below the first row is too short to bend the wrap up to and still hold, so the wrap stops at the floor, leaving a gap under the first row\'s rail. More space below closes it; finger corners keep a separate front strip.');
    if (left.has('cap')) notes.push('The top behind the last row is too short to bend the wrap over and still hold, so the wrap stops square at the back wall, leaving a narrow gap behind the top rail.');
    // Short walls pull the radius below the setting, so check the bends as built.
    const tightest = tightestBend(profile, cfg);
    if (tightest < HINGE_MIN_RADIUS * t - 0.01) {
      const shrunk = tightest < cfg.bendRadius - 0.5 ? ` (short walls bring one corner down to ${tightest.toFixed(1)} mm)` : '';
      const need = Math.ceil(HINGE_MIN_RADIUS * t);
      const tries = [need, need + 5, need + 10].filter((r) => r > cfg.bendRadius)
        .map((r) => ({ label: `Use a ${r} mm bend radius`, patch: { bendRadius: r } }));
      warnings.push({
        key: 'hinge:tight',
        text: `A ${tightest.toFixed(0)} mm bend is tight for ${t} mm material${shrunk}; ${need} mm or more bends more reliably.`,
        // When short walls set the radius, a bigger setting can't help: square the corners instead.
        fix: workingFix(cfg, profile, tries, (p, c) => tightestBend(p, c) >= HINGE_MIN_RADIUS * t - 0.01)
          ?? { label: 'Use finger corners', patch: { laser: { corners: 'finger' } } },
      });
    }
  }
  // A flat or angled top is somewhere to put things, but thin sheet over a long span is springy.
  if (ribs.length) {
    const span = W / (ribs.length + 1);
    notes.push(laser
      ? `${ribs.length === 1 ? 'A centre support stands' : `${ribs.length} supports stand`} between the side panels, so no wall spans more than ${span.toFixed(0)} mm (${maxSpan(cfg)} mm is the most ${t} mm sheet should). Glue ${ribs.length === 1 ? 'its' : 'their'} tabs into the slots in the walls before fitting the second side panel; the rails sit in ${ribs.length === 1 ? 'its' : 'their'} notches.`
      : `${ribs.length === 1 ? 'A centre support is' : `${ribs.length} supports are`} printed into the body, so no wall spans more than ${span.toFixed(0)} mm; the rails sit in ${ribs.length === 1 ? 'its' : 'their'} notches.`);
  }
  // The span the top has to cross: a rib under a case top (not a lid) shortens it.
  const topSpan = profile.lid ? W : W / (ribs.length + 1);
  if (laser && topAngle(cfg) !== null && t < 5 && topSpan > 350) {
    const m = cfg.laser.material;
    const thick = LASER_MATERIALS.find((x) => x.id === (m.startsWith('mdf') ? 'mdf6' : m.startsWith('acrylic') ? 'acrylic5' : 'ply6'))!;
    warnings.push({
      key: 'top:bow',
      text: `A ${t} mm ${profile.lid ? 'lid ' : ''}top spanning ${topSpan.toFixed(0)} mm will bow under anything heavy. Use 6 mm sheet, or glue a 25 mm strip on edge under the top as a stiffener.`,
      fix: { label: `Switch to ${thick.label.toLowerCase()}`, patch: { laser: { material: thick.id, thickness: thick.thickness, kerf: thick.kerf } } },
    });
  }
  // A rib holds the rails up where it crosses them, halving the span.
  if (cfg.rail === 'printed' && cfg.hp / (ribs.length + 1) > 104) {
    warnings.push({
      key: 'rails:sag',
      text: `Printed rails sag in the middle over ${cfg.hp} HP. Support them halfway along or use aluminium rails.`,
      fix: { label: 'Use aluminium rails', patch: { rail: 'vector', railScrewDepth: RAILS.vector.endHoleDepth, railScrewDia: RAILS.vector.endHoleDia } },
    });
  }
  const railSections = profile.rows.flatMap((r) => r.rails.map((x) => x.section));
  const railHoles = profile.rows.flatMap((r) => r.rails.flatMap((x) => x.holes));
  const moduleBoxes = profile.rows.map((r) => r.moduleBox);

  // Power supply and bus-board spaces, and how far each leaves from a side panel.
  const powerBoxes = profile.power.map((p) => p.box);
  const sideGap = (p: (typeof profile.power)[number], side: 'left' | 'right') => (side === 'left' ? p.z[0] : W - p.z[1]);

  /** Side panel + flat wall panels for one shell (case or lid). */
  // Back-wall cut-outs with no spot on the wall: offered a side panel once we know one has room.
  const needsSide: { cut: CaseConfig['cutouts'][number]; warning: Found }[] = [];
  // Where a cut-out moved to the back wall would go: the nearest whole-millimetre spot clear of the others.
  let backWallSpot: (cut: CaseConfig['cutouts'][number]) => number | undefined = () => undefined;
  const shellParts = (shell: Shell, group: 'case' | 'lid', subtractOutline: V2[] | null): ShellParts => {
    let side = polygon(s, shell.outline);
    if (subtractOutline) side = s.keep(side.subtract(polygon(s, subtractOutline)));
    // Flush finger-jointed edges need sharp corners.
    if (cfg.cornerRadius > 0 && !fingers) {
      side = s.keep(s.keep(side.offset(-cfg.cornerRadius, 'Round')).offset(cfg.cornerRadius, 'Round'));
    }
    const cuts: CrossSection[] = [];
    const keepouts: CrossSection[] = [];
    const wallFlats: ShellParts['wallFlats'] = [];
    const counts: Record<string, number> = {};
    const edges = contours(side);
    const holesHere = group === 'case' ? railHoles : [];
    // How much a slot falls short of the web it should keep to the rail-end holes and the
    // outline. The outline web can't beat the side margin; flush finger notches open onto the
    // edge on purpose, so only their inner corners need to stay clear of an angled edge.
    const edgeWeb = fingers ? ts - 0.5 : Math.min(WEB, sideMarginOf(cfg) - 0.5);
    const slotCheck = (w: WallPiece): SlotCheck => (a, b) => {
      const slot = wallSection(w, a, b);
      const probe = fingers ? [slot[0], slot[1]] : slot;
      // Finger-jointed corners take the first and last t of the wall: no tab there.
      let miss = Math.max(0, w.ends[0].startsWith('finger') ? t + 1 - a : 0, w.ends[1].startsWith('finger') ? b - (w.length - t - 1) : 0);
      for (const h of holesHere) miss = Math.max(miss, h.d / 2 + WEB - polygonGap([h.c], slot));
      for (const poly of edges) miss = Math.max(miss, edgeWeb - polygonGap(poly, probe));
      return miss;
    };
    for (const w of shell.walls) {
      const j = !laser ? { tabs: [], bolts: [] }
        : fingers ? fingerLayout(w.length, cfg.laser.fingerWidth, slotCheck(w))
        : jointLayout(w.length, cfg.laser.tabLength, useBolts, slotCheck(w));
      const parts: CrossSection[] = [rect(s, 0, 0, W, w.length)];
      const holes: CrossSection[] = [];
      w.ends.forEach((end, k) => {
        if (end !== 'fingerOver' && end !== 'fingerUnder') return;
        const [y0, y1] = k === 0 ? [-1, t] : [w.length - t, w.length + 1];
        holes.push(...cornerNotches(s, W, y0, y1, cfg.laser.fingerWidth, end === 'fingerOver'));
      });
      for (const [a, b] of j.tabs) {
        parts.push(rect(s, -ts, a, 0, b), rect(s, W, a, W + ts, b));
        // Flush finger joints put the slot's outer edge on the panel edge: run it 1 mm past
        // so it cuts as a clean notch rather than a hole sharing a line with the outline.
        const slot = polygon(s, fingers ? frameRect(w.origin, w.e, w.n, a, b, 0, w.thickness + 1) : wallSection(w, a, b));
        cuts.push(slot);
      }
      keepouts.push(polygon(s, wallSection(w)));
      const shank = SHANK;
      const nutAt = NUT_AT;
      tally.tbolts += j.bolts.length * 2;
      for (const v of j.bolts) {
        const hw = M3.slotWidth / 2;
        const nw = M3.hexNutWidth / 2;
        holes.push(
          rect(s, 0, v - hw, shank, v + hw), rect(s, nutAt, v - nw, nutAt + M3.hexNutThick, v + nw),
          rect(s, W - shank, v - hw, W, v + hw), rect(s, W - nutAt - M3.hexNutThick, v - nw, W - nutAt, v + nw),
        );
        cuts.push(circle(s, add(w.origin, add(mul(w.e, v), mul(w.n, t / 2))), M3.clearance));
      }
      if (group === 'case' && w.role === 'back') {
        // Cut-outs sit across the middle of the back wall, measured from the left side panel.
        const placed = cfg.cutouts.filter((cut) => cut.place === 'back').map((cut) => ({ cut, c: [cut.x, w.length / 2] as V2, ...cutoutExtent(cut) }));
        // Clear of the T-bolt slots that run in from each end of the wall.
        const endClear = useBolts ? SHANK + WEB : 3;
        const spotFor = (cut: CaseConfig['cutouts'][number], others: typeof placed) => {
          const { hw, hh } = cutoutExtent(cut);
          if (w.length < 2 * hh + 4) return undefined;
          const ok = (x: number) => x >= hw + endClear && x <= W - hw - endClear && others.every((q) => Math.abs(q.c[0] - x) >= q.hw + hw + 3);
          const x0 = Math.round(cut.x);
          for (let d = 0; d <= W; d++) {
            const x = [x0 - d, x0 + d].find(ok);
            if (x !== undefined) return x;
          }
          return undefined;
        };
        backWallSpot = (cut) => spotFor(cut, placed);
        placed.forEach((p, i) => {
          const clear = p.hw + endClear;
          const name = connectorName(p.cut.type);
          const offWall = w.length < 2 * p.hh + 4 || p.c[0] < clear || p.c[0] > W - clear;
          const hits = placed.slice(0, i).some((q) => Math.abs(q.c[0] - p.c[0]) < q.hw + p.hw + 3);
          if (offWall || hits) {
            const x = spotFor(p.cut, placed.filter((_, k) => k !== i));
            const fix: Fix | undefined = x === undefined ? undefined : { label: `Move the ${name} to ${x} mm from the left`, patch: moveCutout(p.cut.id, { x }) };
            // No spot on the wall: a side panel (checked below), a taller case, or a wider one.
            const hp = Math.ceil((2 * clear + 2 - cfg.widthClearance) / HP_MM);
            const tries = [...spaceBelowTries(cfg), ...(hp > cfg.hp ? [hp, hp + 2, hp + 4] : [])
              .map((n) => ({ label: `Widen the case to ${n} HP`, patch: { hp: n } }))];
            for (const [kind, text] of [[offWall, 'does not fit on the back wall there'], [hits, 'runs into another cut-out on the back wall']] as const) {
              if (!kind) continue;
              const warning: Found = { key: `cutout:back:${p.cut.id}:${text.slice(0, 4)}`, text: `The ${name} ${text}.`, fix, tries };
              warnings.push(warning);
              if (!fix) needsSide.push({ cut: p.cut, warning });
            }
          }
          holes.push(...cutoutShape(s, p.c, p.cut));
        });
        if (cfg.vents) holes.push(...ventSlots(s, W, w.length, placed));
      }
      let flat = union(s, parts);
      if (holes.length) flat = s.keep(flat.subtract(union(s, holes)));
      const base = ROLE_NAMES[w.role];
      counts[base] = (counts[base] ?? 0) + 1;
      wallFlats.push({ wall: w, flat, name: base });
    }
    // Slots through the walls for the ribs' tabs.
    if (group === 'case' && laser) {
      for (const wf of wallFlats) {
        const slots = ribs.flatMap((rb) => rb.tabs.filter((tb) => tb.wall === wf.wall).map((tb) => rect(s, rb.z - ribT / 2, tb.u0, rb.z + ribT / 2, tb.u1)));
        if (slots.length) wf.flat = s.keep(wf.flat.subtract(union(s, slots)));
      }
    }
    // Number duplicate names (e.g. two caps).
    const seen: Record<string, number> = {};
    for (const wf of wallFlats) {
      if (counts[wf.name] > 1) {
        seen[wf.name] = (seen[wf.name] ?? 0) + 1;
        wf.name = `${wf.name} ${seen[wf.name]}`;
      }
    }
    // Engraving on the walls; cut-throughs go through the wall before it is joined or split.
    const wallEngrave = new Map<WallPiece, CompiledPanel>();
    if (group === 'case' && laser) {
      for (const wf of wallFlats) {
        const w = wf.wall;
        const c = engraver.panel({
          key: `case:${wf.name}`, name: wf.name, flat: wf.flat, centre: [W / 2, w.length / 2], ...wallAxes(w.n, w.e, backDir), upOutside: true,
          cutZone: s.keep(wf.flat.offset(-Math.max(2 * t, WEB), 'Round')),
        }, t);
        wallEngrave.set(w, c);
        if (c.cut) wf.flat = s.keep(wf.flat.subtract(c.cut));
      }
    }

    // Panels to cut: each run of walls, joined by living hinges where corners bend.
    const strips: StripFlat[] = shell.strips.map((items) => {
      const segments: StripFlat['segments'] = [];
      const parts: CrossSection[] = [];
      const lines: V2[][] = [];
      const keepOut: [number, number][] = [];
      let y = 0;
      for (const item of items) {
        if (item.kind === 'wall') {
          const wf = wallFlats.find((x) => x.wall === item.wall)!;
          parts.push(y === 0 ? wf.flat : s.keep(wf.flat.translate([0, y])));
          segments.push({ item, y0: y, y1: y + item.wall.length });
          y += item.wall.length;
        } else {
          const L = bendLength(item.bend, t);
          parts.push(rect(s, 0, y - 0.01, W, y + L + 0.01));
          lines.push(...hingeSlits(W, y, y + L, t));
          keepOut.push([y - 12, y + L + 12]);
          segments.push({ item, y0: y, y1: y + L });
          y += L;
        }
      }
      const members = items.flatMap((i) => (i.kind === 'wall' ? [wallFlats.find((x) => x.wall === i.wall)!] : []));
      const name = members.length === 1 ? members[0].name
        : group === 'lid' || members.some((m) => m.wall.role === 'floor') ? 'Wrap panel'
        : members.map((m) => m.name).join(' + ');
      const flat = parts.length === 1 ? parts[0] : union(s, parts);
      const pieces = laser
        ? splitToFit(s, flat, t, cfg.laser.sheetW, cfg.laser.sheetH, lines.length
          ? { axes: [1, 0], keepOut, shift: 45, span: true, seams: cfg.seams, report: seamReport, axisFirst: true }
          : { axes: [0, 1], span: true, seams: cfg.seams, report: seamReport })
        : [flat];
      if (lines.length && pieces.some((cs) => cs.bounds().max[0] - cs.bounds().min[0] < flat.bounds().max[0] - flat.bounds().min[0] - 1)) {
        const need = Math.ceil(flat.bounds().max[0] - flat.bounds().min[0] + 2 * SHEET_EDGE + 1);
        warnings.push({
          key: `hinge:seam:${name}`,
          text: `The ${name.toLowerCase()} is wider than the sheet, so a glued seam runs through its living hinges and they will be stiff along that line. A sheet at least ${need} mm across avoids it, or use butt or finger corners.`,
          fix: { label: 'Use finger corners', patch: { laser: { corners: 'finger' } } },
        });
      }
      return { name, flat, lines, segments, pieces: pieces.map((cs) => ({ cs, lines: clipLines(cs, lines, W) })) };
    });

    for (const b of shell.bends) keepouts.push(polygon(s, bendSection(b, t)));
    if (group === 'case') {
      for (const h of railHoles) cuts.push(circle(s, h.c, h.d));
      for (const sec of railSections) keepouts.push(polygon(s, sec));
    }

    const handle: CrossSection[] = [];
    if (cfg.handles.style !== 'none' && cfg.handles.placement === group) {
      // Keep a proper web round the hand-hold: it carries the whole case.
      const blocked = [...cuts, ...keepouts].map((c) => s.keep(c.offset(Math.max(2 * ts, 6), 'Round')));
      // Bolt-on handle holes only go through the side panel; a hand-hold also needs a clear way in past the modules.
      const boltAllowed = s.keep(s.keep(side.offset(-8, 'Round')).subtract(union(s, blocked)));
      if (cfg.handles.style === 'cutout' && group === 'case') {
        for (const m of moduleBoxes) blocked.push(s.keep(polygon(s, m).offset(2, 'Round')));
        for (const b of powerBoxes) blocked.push(polygon(s, b));
      }
      const allowed = cfg.handles.style === 'cutout' && group === 'case' ? s.keep(s.keep(side.offset(-8, 'Round')).subtract(union(s, blocked))) : boltAllowed;
      const SPACINGS = [128, 96, 76, 64, 32];
      // Fixes that need a rebuild to check: a taller case or lid, the other place, or doing without.
      const otherPlace: Fix[] = group === 'case'
        ? (cfg.lid.enabled ? [{ label: 'Put the handles on the lid', patch: { handles: { placement: 'lid' } } }] : [])
        : [{ label: 'Put the handles on the case', patch: { handles: { placement: 'case' } } }];
      const taller = group === 'case' ? spaceBelowTries(cfg)
        : [15, 30].map((n) => ({ label: `Give the lid ${n} mm more clearance`, patch: { lid: { clearance: cfg.lid.clearance + n } } }));
      if (cfg.handles.style === 'cutout') {
        const r = cfg.handles.height / 2;
        const len = Math.max(0, cfg.handles.width - cfg.handles.height);
        const spot = findSpot(s, allowed, len, r);
        if (spot) handle.push(stadium(s, spot, len, r));
        else {
          // The biggest smaller hand-hold that fits on the same panel, keeping it wide enough for a hand if it can.
          const sizes = countDown(cfg.handles.height, 5, 25).flatMap((h) => countDown(cfg.handles.width, 10, Math.max(h, 60)).map((w) => [w, h]))
            .filter(([w, h]) => w !== cfg.handles.width || h !== cfg.handles.height)
            .sort((a, b) => Number(b[0] >= 90) - Number(a[0] >= 90) || b[0] * b[1] - a[0] * a[1]);
          const size = sizes.find(([w, h]) => findSpot(s, allowed, Math.max(0, w - h), h / 2));
          // Failing that, bolt-on handle holes, which only need the side panel itself.
          const bolts = [cfg.handles.boltSpacing, ...SPACINGS].find((sp) => findSpot(s, boltAllowed, sp, 8));
          const fix: Fix | undefined = size ? { label: `Make the hand-holds ${size[0]} × ${size[1]} mm`, patch: { handles: { width: size[0], height: size[1] } } }
            : bolts ? { label: `Use bolt-on handles, ${bolts} mm apart`, patch: { handles: { style: 'boltOn', boltSpacing: bolts } } } : undefined;
          warnings.push({
            key: `handle:${group}`,
            text: `No room for a ${cfg.handles.width} × ${cfg.handles.height} mm hand-hold on the ${group} sides. Try a smaller cut-out or a bolt-on handle.`,
            fix,
            tries: [...taller, ...otherPlace, { label: 'Leave out the hand-holds', patch: { handles: { style: 'none' } } }],
          });
        }
      } else {
        const spot = findSpot(s, allowed, cfg.handles.boltSpacing, 8);
        if (spot) {
          handle.push(circle(s, [spot[0] - cfg.handles.boltSpacing / 2, spot[1]], 4.5));
          handle.push(circle(s, [spot[0] + cfg.handles.boltSpacing / 2, spot[1]], 4.5));
        } else {
          // Common cabinet-handle spacings.
          const fits = SPACINGS.find((sp) => sp < cfg.handles.boltSpacing && findSpot(s, allowed, sp, 8));
          warnings.push({
            key: `handle-holes:${group}`,
            text: `No room for ${cfg.handles.boltSpacing} mm handle holes on the ${group} sides.`,
            fix: fits ? { label: `Use ${fits} mm hole spacing`, patch: { handles: { boltSpacing: fits } } } : undefined,
            tries: [...taller, ...otherPlace, { label: 'Leave out the handle holes', patch: { handles: { style: 'none' } } }],
          });
        }
      }
    }

    const sideHoles = [...cuts, ...handle];
    const sideFinal = sideHoles.length ? s.keep(side.subtract(union(s, sideHoles))) : side;

    // Cut-outs on a side panel go low and towards the back (near the power), clear of joints,
    // rails, modules, the PSU space and the handle; each side panel is placed on its own.
    const extra: Record<'left' | 'right', CrossSection[]> = { left: [], right: [] };
    if (group === 'case') {
      const sideAllowed = (which: 'left' | 'right') => {
        const blocked = [...cuts, ...keepouts, ...handle].map((c) => s.keep(c.offset(WEB, 'Round')));
        for (const m of moduleBoxes) blocked.push(s.keep(polygon(s, m).offset(2, 'Round')));
        // A connector reaches about 40 mm in: keep it off power parts that come near this side.
        for (const p of profile.power) if (sideGap(p, which) < 40) blocked.push(s.keep(polygon(s, p.box).offset(WEB, 'Round')));
        return s.keep(s.keep(side.offset(-WEB, 'Round')).subtract(union(s, blocked)));
      };
      for (const { cut, warning } of needsSide) {
        const { hw, hh } = cutoutExtent(cut);
        const which = (['left', 'right'] as const).find((side) => findSpot(s, sideAllowed(side), 2 * Math.max(0, hw - hh), hh, 'lowBack'));
        if (which) warning.fix = { label: `Put the ${connectorName(cut.type)} on the ${which} side panel`, patch: moveCutout(cut.id, { place: which }) };
      }
      for (const which of ['left', 'right'] as const) {
        const mine = cfg.cutouts.filter((cut) => cut.place === which);
        if (!mine.length) continue;
        let allowed = sideAllowed(which);
        for (const cut of mine) {
          const { hw, hh } = cutoutExtent(cut);
          const spot = findSpot(s, allowed, 2 * Math.max(0, hw - hh), hh, 'lowBack');
          const name = connectorName(cut.type);
          if (!spot) {
            // The other side panel, then the back wall, then a taller case.
            const other = which === 'left' ? 'right' : 'left';
            const there = findSpot(s, sideAllowed(other), 2 * Math.max(0, hw - hh), hh, 'lowBack');
            const x = there ? undefined : backWallSpot(cut);
            warnings.push({
              key: `cutout:side:${cut.id}`,
              text: `No room for the ${name} on the ${which} side panel.`,
              fix: there ? { label: `Move the ${name} to the ${other} side panel`, patch: moveCutout(cut.id, { place: other }) }
                : x !== undefined ? { label: `Move the ${name} to the back wall`, patch: moveCutout(cut.id, { place: 'back', x }) } : undefined,
              tries: spaceBelowTries(cfg),
            });
            continue;
          }
          const shape = cutoutShape(s, spot, cut);
          extra[which].push(...shape);
          allowed = s.keep(allowed.subtract(s.keep(union(s, shape).offset(WEB + hh, 'Round'))));
        }
      }
    }
    const make = (holes: CrossSection[]) => (holes.length ? s.keep(sideFinal.subtract(union(s, holes))) : sideFinal);
    const pieces = (cs: CrossSection) => (laser ? splitToFit(s, cs, t, cfg.laser.sheetW, cfg.laser.sheetH, { axes: [0, 1] }) : [cs]);
    // Engraving on each side panel, seen from outside: the left one's outside faces −z, so its right is −x.
    const sideEngrave: ShellParts['engrave']['sides'] = {};
    if (group === 'case' && laser) {
      const sb = bounds(edges.flat());
      const centre: V2 = [(sb.minX + sb.maxX) / 2, (sb.minY + sb.maxY) / 2];
      for (const which of ['left', 'right'] as const) {
        const flat = make(extra[which]);
        const blocked = [...cuts, ...keepouts, ...handle, ...extra[which]].map((c) => s.keep(c.offset(WEB, 'Round')));
        const cutZone = s.keep(s.keep(flat.offset(-2 * ts, 'Round')).subtract(union(s, blocked)));
        sideEngrave[which] = engraver.panel({
          key: `case:side-${which}`, name: `${which === 'left' ? 'Left' : 'Right'} side panel`, flat, centre,
          r: which === 'left' ? [-1, 0] : [1, 0], u: [0, 1], upOutside: which === 'right', cutZone,
        }, ts);
      }
    }
    const engCut = (which: 'left' | 'right') => (sideEngrave[which]?.cut ? [sideEngrave[which]!.cut!] : []);
    // Laser windows differing between the two side panels make them two parts.
    const laserSpecs = laser && group === 'case' ? windowSpecs(cfg) : {};
    const sidesDiffer = JSON.stringify(laserSpecs.left ?? null) !== JSON.stringify(laserSpecs.right ?? null);
    const panels: ShellParts['panels'] = extra.left.length || extra.right.length || engCut('left').length || engCut('right').length || sidesDiffer
      ? (['left', 'right'] as const).map((which) => {
        const cs = make([...extra[which], ...engCut(which)]);
        return { which, cs, pieces: pieces(cs) };
      })
      : [{ which: 'both', cs: sideFinal, pieces: pieces(sideFinal) }];
    if (Object.keys(laserSpecs).length) {
      laserWindows(laserSpecs, shell, strips, wallFlats, panels, { sides: sideEngrave, walls: wallEngrave });
    }
    return { side: make([...extra.left, ...extra.right]), panels, wallFlats, strips, handle, engrave: { sides: sideEngrave, walls: wallEngrave } };
  };

  /**
   * Windows cut through laser panels, on the pieces as split for the sheet: a window stays only
   * where it sits wholly inside a piece with a solid border to spare, so none crosses a seam or a
   * dovetail or comes near a tab, slot, T-bolt slot, support slot, rail hole, hand-hold or
   * connector. One lattice per panel, so the pattern lines up across its pieces. Walls also keep
   * clear of their ends (the corners) and the living hinges, and every panel of its engraving.
   */
  const laserWindows = (
    specs: Partial<Record<WindowPanel, WindowSpec>>, shell: Shell, strips: StripFlat[], wallFlats: ShellParts['wallFlats'],
    panels: ShellParts['panels'], engr: ShellParts['engrave'],
  ) => {
    const B = WINDOW_BORDER;
    const opened: Partial<Record<WindowPanel, number[]>> = {};
    const add = (panel: WindowPanel, v: number) => (opened[panel] ??= []).push(v);
    // Engraving fills on either face, a little grown: windows keep off them.
    const artOf = (c: CompiledPanel | undefined) =>
      c ? ([c.faces.outside.fill, c.faces.inside.fill].filter(Boolean) as CrossSection[]).map((f) => s.keep(f.offset(3, 'Round'))) : [];
    for (const st of strips) {
      for (const seg of st.segments) {
        if (seg.item.kind !== 'wall') continue;
        const w = seg.item.wall;
        const panel = w.role as WindowPanel;
        const spec = specs[panel];
        if (!spec || (panel === 'back' && cfg.vents)) continue;
        // This wall in its panel, clear of the side panels' joints and the corners at its ends.
        let area = rect(s, B, seg.y0 + w.thickness + B, W - B, seg.y1 - w.thickness - B);
        const art = artOf(engr.walls.get(w)).map((a) => s.keep(a.translate([0, seg.y0])));
        if (art.length) area = s.keep(area.subtract(union(s, art)));
        const box: [number, number, number, number] = [0, W, seg.y0, seg.y1];
        let total = 0;
        const all: V2[][] = [];
        for (const piece of st.pieces) {
          const region = contours(s.keep(s.keep(piece.cs.offset(-B, 'Miter')).intersect(area)));
          const win = windowsInRegion(region, spec, box, true);
          if (!win.length) continue;
          piece.cs = s.keep(piece.cs.subtract(polygon(s, win)));
          total += windowArea(win);
          all.push(...win);
        }
        if (!all.length) continue;
        add(panel, total / (W * w.length));
        // The wall on its own (wrap panels draw from it in the preview).
        const wf = wallFlats.find((x) => x.wall === w);
        if (wf) wf.flat = s.keep(wf.flat.subtract(polygon(s, all.map((c) => c.map(([x, y]): V2 => [x, y - seg.y0])))));
      }
    }
    const ob = bounds(shell.outline);
    const box: [number, number, number, number] = [ob.minX, ob.maxX, ob.minY, ob.maxY];
    const inside = s.keep(polygon(s, shell.envelope).offset(-B, 'Miter'));
    const rails = railSections.map((sec) => s.keep(polygon(s, sec).offset(6, 'Miter')));
    const sideArea = polygon(s, shell.outline).area();
    for (const panel of panels) {
      const which = panel.which === 'both' ? 'left' : panel.which;
      const spec = specs[which];
      if (!spec) continue;
      let keep = inside;
      const avoid = [...rails, ...artOf(engr.sides[which]), ...(panel.which === 'both' ? artOf(engr.sides.right) : [])];
      if (avoid.length) keep = s.keep(keep.subtract(union(s, avoid)));
      let total = 0;
      panel.pieces = panel.pieces.map((piece) => {
        const win = windowsInRegion(contours(s.keep(s.keep(piece.offset(-B, 'Miter')).intersect(keep))), spec, box);
        if (!win.length) return piece;
        total += windowArea(win);
        return s.keep(piece.subtract(polygon(s, win)));
      });
      if (!total) continue;
      for (const id of panel.which === 'both' ? ['left', 'right'] as const : [which]) add(id, total / sideArea);
    }
    checkWindows(specs, opened, cfg, warnings, notes, 'laser');
  };

  const caseParts = shellParts(profile.case, 'case', null);
  const lidParts = profile.lid ? shellParts(profile.lid, 'lid', profile.case.outline) : null;

  const outlineBounds = bounds(profile.case.outline);
  const lidBounds = profile.lid ? bounds(profile.lid.outline) : null;
  const stats = {
    width: W + 2 * ts,
    depth: outlineBounds.w,
    height: (lidBounds ? Math.max(lidBounds.maxY, outlineBounds.maxY) : outlineBounds.maxY) - outlineBounds.minY,
    internalWidth: W,
    railLength: W,
  };

  // ---------- Preview ----------
  const preview: PreviewItem[] = [];
  // Modules and the lid leave along one direction that is outward for every row face,
  // so rows at different angles never cross on the way out; the lid goes first and further.
  const outward = normalize(profile.rows.reduce<V2>((a, r) => add(a, mul(r.inward, -1)), [0, 0]));
  const LID_LIFT: ExplodeMove = { dir: [outward[0] * 3.2, outward[1] * 3.2, 0], stage: 0 };
  const lidLift = cfg.lid.show === 'open' ? new THREE.Matrix4().makeTranslation(0, 90, 0) : new THREE.Matrix4();
  const addPreview = (p: {
    id: string; name: string; m: Manifold; matrix?: THREE.Matrix4; color: string; group: PreviewItem['group'];
    explode?: ExplodeMove[]; opacity?: number; edges?: boolean; sheet?: number; paint?: string; finish?: PreviewItem['finish'];
  }) => {
    if (check) return;
    preview.push({
      id: p.id, name: p.name, mesh: meshData(p.m), matrix: [...(p.matrix ?? new THREE.Matrix4()).elements],
      explode: p.explode ?? [], color: p.color, opacity: p.opacity ?? 1, group: p.group, edges: p.edges ?? true,
      ...(p.paint ? { paint: p.paint } : {}), ...(p.sheet ? { sheet: p.sheet } : {}), ...(p.finish ? { finish: p.finish } : {}),
    });
  };

  /**
   * A wrap panel stays put, in one piece, in the exploded view while everything else comes off it:
   * it curves round the rails and modules, so no single direction takes it clear of them, and
   * moving each wall its own way made its short ends look like separate parts.
   */
  const wrapDir = (_st: StripFlat): [number, number, number] => [0, 0, 0];

  // Burnt wood, or the frosted mark a laser leaves on acrylic.
  const burnt = cfg.laser.material.startsWith('acrylic') ? '#eef1f3' : cfg.laser.material.startsWith('mdf') ? '#24170e' : '#3a2213';
  /** A panel's engraving in the preview, in the panel's local space (flat x, y; the sheet along z, `th` thick). */
  const addDecals = (c: CompiledPanel, matrix: THREE.Matrix4, explode: ExplodeMove[], th: number, upOutside: boolean) => {
    if (check) return;
    for (const face of ['outside', 'inside'] as const) {
      const art = c.faces[face];
      // The face up in flat coordinates (+z) is at z = th; the other at z = 0.
      const top = (face === 'outside') === upOutside;
      const z0 = top ? th + 0.03 : -0.05;
      const id = `engrave-${c.frame.key}-${face}`;
      const name = `${c.frame.name} · engraved ${face}`;
      const lineShapes = art.lines.flatMap((l) => l.slice(1).map((b, i) => segmentQuad(l[i], b, 0.3)));
      const shapes = [...(art.fill ? [art.fill] : []), ...(lineShapes.length ? [polygon(s, lineShapes)] : [])];
      if (shapes.length) {
        const m = s.keep(s.keep(union(s, shapes).extrude(0.02)).translate([0, 0, z0]));
        addPreview({ id, name, m, matrix, color: burnt, group: 'engrave', explode, edges: false });
      }
      art.images.forEach((im, k) => {
        const z = top ? th + 0.06 : -0.06;
        const o = applyAffine(im.m, [0, 0]), pu = applyAffine(im.m, [1, 0]), pv = applyAffine(im.m, [0, 1]);
        preview.push({
          id: `${id}-photo-${k}`, name, mesh: { positions: new Float32Array(0), indices: new Uint32Array(0) }, matrix: [...matrix.elements],
          explode, color: burnt, opacity: 1, group: 'engrave', edges: false,
          image: { href: im.href, invert: im.invert, corners: [[o[0], o[1], z], [pu[0] - o[0], pu[1] - o[1], 0], [pv[0] - o[0], pv[1] - o[1], 0]], clip: im.clip, z },
        });
      });
    }
  };

  const flatParts: FlatPart[] = [];
  const solidParts: SolidPart[] = [];

  const pushFlat = (id: string, name: string, group: PartGroup, paints: string[], cs: CrossSection, lines: V2[][] = [], avoid: CrossSection[] = [], engrave: (PartEngrave | null)[] = []) => {
    const qty = paints.length;
    const c = contours(cs);
    const b = bounds(c.flat());
    // The part name keeps off engraving on the face it is engraved on.
    const art = engrave[0]?.top?.fill;
    const keepOff = art?.length ? [...avoid, s.keep(polygon(s, art).offset(2, 'Round'))] : avoid;
    const labelArea = keepOff.length ? s.keep(cs.subtract(union(s, keepOff))) : cs;
    const label = cfg.laser.labels ? labelSpot(s, labelArea, name) : null;
    flatParts.push({ id, name, group, qty, thickness: t, contours: c, width: b.w, height: b.h, label, lines, texts: [], paints, ...(engrave.some(Boolean) ? { engrave } : {}) });
  };
  /** One face's engraving on a piece of a panel (the piece keeps the panel's coordinates; `shift` moves a wall into its wrap panel). */
  const faceOn = (c: CompiledPanel | undefined, face: 'outside' | 'inside', piece: CrossSection, shift: V2 = [0, 0]): FaceArtFlat | null =>
    c ? artOnPiece(s, c.faces[face], piece, shift) : null;
  const sideEngraving = (sp: ShellParts, which: 'left' | 'right', piece: CrossSection) => {
    const c = sp.engrave.sides[which];
    return partEngrave({ outside: faceOn(c, 'outside', piece), inside: faceOn(c, 'inside', piece) }, which === 'right');
  };
  const stripEngraving = (sp: ShellParts, st: StripFlat, piece: CrossSection) => {
    const on = (face: 'outside' | 'inside') => mergeArt(st.segments.map((g) => (g.item.kind === 'wall' ? faceOn(sp.engrave.walls.get(g.item.wall), face, piece, [0, g.y0]) : null)));
    return partEngrave({ outside: on('outside'), inside: on('inside') }, true);
  };

  const shells: [ShellParts, 'case' | 'lid'][] = [[caseParts, 'case']];
  if (lidParts) shells.push([lidParts, 'lid']);

  if (laser) {
    for (const [sp, group] of shells) {
      const prefix = group === 'lid' ? 'Lid ' : '';
      for (const panel of sp.panels) {
        const side = panel.which === 'both' ? '' : ` (${panel.which})`;
        panel.pieces.forEach((piece, k) => {
          const of = panel.pieces.length > 1 ? ` (${k + 1} of ${panel.pieces.length})` : '';
          const paints = panel.which === 'both' ? [`${group}:side-left`, `${group}:side-right`] : [`${group}:side-${panel.which}`];
          const engrave = panel.which === 'both' ? [sideEngraving(sp, 'left', piece), sideEngraving(sp, 'right', piece)] : [sideEngraving(sp, panel.which, piece)];
          pushFlat(`${group}-side-${panel.which}-${k}`, `${prefix}Side panel${side}${of}`, group, paints, piece, [], [], engrave);
        });
      }
      sp.strips.forEach((st, i) => {
        const hingeZones = st.segments.filter((g) => g.item.kind === 'bend').map((g) => rect(s, -50, g.y0 - 2, W + 50, g.y1 + 2));
        st.pieces.forEach((piece, k) => {
          const of = st.pieces.length > 1 ? ` (${k + 1} of ${st.pieces.length})` : '';
          pushFlat(`${group}-wall-${i}-${k}`, `${prefix}${st.name}${of}`, group, [`${group}:${st.name}`], piece.cs, piece.lines, hingeZones, [stripEngraving(sp, st, piece.cs)]);
        });
      });
      if (group === 'case') {
        ribs.forEach((rb, i) => {
          const pieces = splitToFit(s, rb.cut, t, cfg.laser.sheetW, cfg.laser.sheetH, { axes: [0, 1] });
          pieces.forEach((piece, k) => {
            const of = pieces.length > 1 ? ` (${k + 1} of ${pieces.length})` : '';
            pushFlat(`case-support-${i}-${k}`, `${ribName(i)}${of}`, 'case', [`case:${ribName(i)}`], piece);
          });
          // It stays put as the case comes apart: the walls slide off its tabs, the rails out of its notches.
          addPreview({ id: `case-support-${i}`, name: ribName(i), m: s.keep(rb.cut.extrude(t)), matrix: new THREE.Matrix4().makeTranslation(0, 0, rb.z - t / 2), color: COLORS.laserWall, group: 'case', paint: `case:${ribName(i)}`, sheet: t });
        });
      }
      if (group === 'lid' && cfg.lid.show === 'hidden') continue;
      const lift = group === 'lid' ? lidLift : new THREE.Matrix4();
      // The lid lifts clear before anything else moves.
      const lidMoves: ExplodeMove[] = group === 'lid' ? [LID_LIFT] : [];
      for (const panel of sp.panels) {
        const side = panel.which === 'both' ? '' : ` (${panel.which})`;
        panel.pieces.forEach((piece, k) => {
          const solid = s.keep(piece.extrude(ts));
          const name = `${prefix}Side panel${side}${panel.pieces.length > 1 ? ` (${k + 1} of ${panel.pieces.length})` : ''}`;
          // The left side panel sits at z < 0, the right one beyond the internal width.
          if (panel.which !== 'right') addPreview({ id: `${group}-side-l-${k}`, name, m: solid, matrix: lift.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -ts)), color: COLORS.laserSide, group, explode: [...lidMoves, { dir: [0, 0, -1], stage: 2 }], paint: `${group}:side-left`, sheet: ts });
          if (panel.which !== 'left') addPreview({ id: `${group}-side-r-${k}`, name, m: solid, matrix: lift.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, W)), color: COLORS.laserSide, group, explode: [...lidMoves, { dir: [0, 0, 1], stage: 2 }], paint: `${group}:side-right`, sheet: ts });
        });
      }
      sp.strips.forEach((st, i) => {
        if (st.segments.length === 1) {
          // A single wall: show it as cut, including any dovetailed pieces.
          const wall = (st.segments[0].item as { wall: WallPiece }).wall;
          const dir: ExplodeMove[] = [...lidMoves, { dir: [wall.n[0], wall.n[1], 0], stage: 3 }];
          st.pieces.forEach((piece, k) => {
            const name = `${prefix}${st.name}${st.pieces.length > 1 ? ` (${k + 1} of ${st.pieces.length})` : ''}`;
            addPreview({ id: `${group}-wall-${i}-${k}`, name, m: s.keep(piece.cs.extrude(t)), matrix: lift.clone().multiply(wallMatrix(wall)), color: COLORS.laserWall, group, explode: dir, paint: `${group}:${st.name}`, sheet: t });
          });
          return;
        }
        // A wrap panel: straight runs as walls, hinges as curved bands, all moving as one piece.
        const whole = wrapDir(st);
        st.segments.forEach((seg, k) => {
          if (seg.item.kind === 'wall') {
            const wall = seg.item.wall;
            const wf = sp.wallFlats.find((x) => x.wall === wall)!;
            const dir: ExplodeMove[] = [...lidMoves, { dir: whole ?? [wall.n[0], wall.n[1], 0], stage: 3 }];
            addPreview({ id: `${group}-strip-${i}-${k}`, name: `${prefix}${st.name}`, m: s.keep(wf.flat.extrude(t)), matrix: lift.clone().multiply(wallMatrix(wall)), color: COLORS.laserWall, group, explode: dir, paint: `${group}:${st.name}`, sheet: t });
          } else {
            const b = seg.item.bend;
            const mid = b.points[Math.floor(b.points.length / 2)];
            const d = normalize(sub(mid, b.center));
            addPreview({ id: `${group}-bend-${i}-${k}`, name: `${prefix}${st.name} · living hinge`, m: s.keep(polygon(s, bendSection(b, t)).extrude(W)), matrix: lift, color: COLORS.laserHinge, group, explode: [...lidMoves, { dir: whole ?? [d[0], d[1], 0], stage: 3 }], paint: `${group}:${st.name}` });
          }
        });
      });
      // Engraving, drawn just off the face it is on.
      for (const which of ['left', 'right'] as const) {
        const c = sp.engrave.sides[which];
        if (c) addDecals(c, lift.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, which === 'left' ? -ts : W)), [...lidMoves, { dir: [0, 0, which === 'left' ? -1 : 1], stage: 2 }], ts, which === 'right');
      }
      for (const [wall, c] of sp.engrave.walls) {
        const st = sp.strips.find((x) => x.segments.length > 1 && x.segments.some((g) => g.item.kind === 'wall' && g.item.wall === wall));
        const whole = st ? wrapDir(st) : null;
        addDecals(c, lift.clone().multiply(wallMatrix(wall)), [...lidMoves, { dir: whole ?? [wall.n[0], wall.n[1], 0], stage: 3 }], t, true);
      }
      if (hinges && sp.strips.some((st) => st.lines.length)) {
        notes.push('Living hinges: bend the wrap panel slowly round the side panel. Birch ply bends best; acrylic and MDF will crack.');
      }
      if (sp.panels.some((p) => p.pieces.length > 1) || sp.strips.some((st) => st.pieces.length > 1)) {
        notes.push(`${group === 'lid' ? 'Lid panels' : 'Panels'} larger than the bed are split with dovetails: glue them flat on the bench before assembly.`);
      }
    }
  } else if (!check) {
    // Cutting the body for the bed is the slow part, and no fix depends on it, so checks skip it.
    for (const [sp, group] of shells) {
      const prefix = group === 'lid' ? 'Lid' : 'Case';
      const shell = group === 'lid' ? profile.lid! : profile.case;
      let body = printBody(s, sp, shell, W, ts);
      if (group === 'case' && ribs.length) {
        body = s.keep(body.add(unionSolids(s, ribs.map((rb) => s.keep(s.keep(rb.body.extrude(ribT)).translate([0, 0, rb.z - ribT / 2]))))));
      }
      // Flanges stay out of the rails, the modules and the PSU / bus-board space.
      const keep = group === 'case' ? [...railSections, ...moduleBoxes, ...powerBoxes] : [];
      const avoid = group === 'case' ? railHoles.map((h) => h.c) : [];
      const avoidZ = group === 'case'
        ? [
          ...cfg.cutouts.filter((c) => c.place === 'back').map((c): [number, number] => [c.x - cutoutExtent(c).hw - 8, c.x + cutoutExtent(c).hw + 8]),
          // Not through a rib: its section would have nothing to join to.
          ...ribs.map((rb): [number, number] => [rb.z - ribT / 2 - 12, rb.z + ribT / 2 + 12]),
        ]
        : [];
      // Which axes the body is cut along: pieces only move apart along those in the exploded view,
      // since the joints interlock across the others.
      const cutAxes = new Set<number>([2]);
      // Windows, panel by panel, clear of the seams' joints (both ways), the supports, the back
      // connectors, anything standing on the floor, and on the side panels the walls, rails,
      // screws and holes.
      const specs = group === 'case' ? windowSpecs(cfg) : {};
      const windowed: string[] = [];
      const windows = Object.keys(specs).length ? (cutsZ: number[], xy: { axis: 0 | 1; cuts: number[] } | null) => {
        const margin = 20;
        const keepU: [number, number][] = [
          ...cutsZ.map((c): [number, number] => [c - margin, c + margin]),
          ...ribs.map((rb): [number, number] => [rb.z - ribT / 2 - 8, rb.z + ribT / 2 + 8]),
        ];
        const cutters: Manifold[] = [];
        const opened: Partial<Record<WindowPanel, number[]>> = {};
        const record = (panel: WindowPanel, open: number) => (opened[panel] ??= []).push(open);
        for (const w of shell.walls) {
          const panel = w.role as WindowPanel;
          const spec = specs[panel];
          if (!spec || (panel === 'back' && cfg.vents)) continue;
          // Seams across the profile: where each crosses this wall, along it.
          const keepV: [number, number][] = [];
          let lengthwise = false;
          for (const c of xy?.cuts ?? []) {
            const a = xy!.axis;
            if (Math.abs(w.e[a]) < 0.05) {
              if (Math.abs(w.origin[a] + w.n[a] * w.thickness / 2 - c) < w.thickness + margin) lengthwise = true;
              continue;
            }
            const vs = [0, w.thickness].map((nn) => (c - w.origin[a] - w.n[a] * nn) / w.e[a]);
            keepV.push([Math.min(...vs) - margin, Math.max(...vs) + margin]);
          }
          if (lengthwise) continue;
          const along = (q: V2) => dot(sub(q, w.origin), w.e);
          const keepUV: [number, number, number, number][] = panel === 'back'
            ? cfg.cutouts.filter((c) => c.place === 'back').map((c) => {
              const { hw, hh } = cutoutExtent(c);
              return [c.x - hw - 6, c.x + hw + 6, w.length / 2 - hh - 6, w.length / 2 + hh + 6];
            })
            // Power parts on the floor keep solid floor under them for their screws.
            : panel === 'floor' ? profile.power.map((pw) => {
              const vs = pw.box.map(along);
              return [pw.z[0] - 6, pw.z[1] + 6, Math.min(...vs) - 6, Math.max(...vs) + 6];
            }) : [];
          const got = wallWindows(s, w, W, spec, keepU, keepV, keepUV);
          if (got) {
            cutters.push(got.cutter);
            record(panel, got.open);
          }
        }
        const sideArea = polygon(s, shell.outline).area();
        const inside = s.keep(polygon(s, shell.envelope).offset(-WINDOW_BORDER, 'Miter'));
        const rails = railSections.map((sec) => s.keep(polygon(s, sec).offset(6, 'Miter')));
        for (const which of ['left', 'right'] as const) {
          const spec = specs[which];
          if (!spec) continue;
          const panelCs = sp.panels.find((x) => x.which === which || x.which === 'both')!.cs;
          let allowed = s.keep(s.keep(panelCs.offset(-8, 'Miter')).intersect(inside));
          if (rails.length) allowed = s.keep(allowed.subtract(union(s, rails)));
          const [z0, z1] = which === 'left' ? [-ts - 1, 0.5] : [W - 0.5, W + ts + 1];
          const keep = (xy?.cuts ?? []).map((c) => ({ axis: xy!.axis, lo: c - margin, hi: c + margin }));
          const got = sideWindows(s, allowed, sideArea, spec, z0, z1, keep);
          if (got) {
            cutters.push(got.cutter);
            record(which, got.open);
          }
        }
        windowed.push(...checkWindows(specs, opened, cfg, warnings, notes, 'print'));
        return cutters.length ? unionSolids(s, cutters) : null;
      } : undefined;
      const pieces = splitForPrinter(s, body, shell, keep, cfg, notes, `${prefix.toLowerCase()} body`, tally, avoid, avoidZ, Object.assign(seamReport, { axes: cutAxes }), windows);

      const bb = body.boundingBox();
      // The right-hand end prints upside down so its side panel sits on the bed.
      const isRightEnd = (p: Manifold) => {
        const pb = p.boundingBox();
        return pb.max[2] > bb.max[2] - 0.5 && pb.min[2] > bb.min[2] + 0.5;
      };
      const centre = [0, 1, 2].map((k) => (bb.min[k] + bb.max[k]) / 2);
      pieces.forEach((p, i) => {
        const name = pieces.length > 1 ? `${prefix} body ${i + 1} of ${pieces.length}` : `${prefix} body`;
        solidParts.push({ ...orientForPrint(s, p, cfg, isRightEnd(p)), id: `${group}-body-${i}`, name, group, qty: 1, paint: `${group}:body-${i}` });
        if (group === 'lid' && cfg.lid.show === 'hidden') return;
        // Move only along axes the body was cut on, away from the middle.
        const pb = p.boundingBox();
        // A section holding part of a rib moves only across the width, as the rails slide out,
        // so they stay in its notches.
        const holdsRib = group === 'case' && ribs.some((rb) => pb.min[2] < rb.z + ribT / 2 && pb.max[2] > rb.z - ribT / 2);
        const d = [0, 1, 2].map((k) => {
          const whole = pb.max[k] - pb.min[k] >= 0.8 * (bb.max[k] - bb.min[k]);
          return whole || !cutAxes.has(k) || (holdsRib && k < 2) ? 0 : Math.sign((pb.min[k] + pb.max[k]) / 2 - centre[k]);
        });
        const dir: ExplodeMove[] = [...(group === 'lid' ? [LID_LIFT] : []), { dir: [d[0], d[1], d[2]], stage: 2 }];
        addPreview({ id: `${group}-piece-${i}`, name, m: p, matrix: group === 'lid' ? lidLift : undefined, color: COLORS.print[i % COLORS.print.length], group, explode: dir, paint: `${group}:body-${i}` });
      });
    }
  }

  // Rails.
  const railColor = cfg.rail === 'printed' ? COLORS.railPrinted : COLORS.rail;
  const railCount = profile.rows.length * 2;
  // The rails as they look (extrusion, strip, holes), built once in a rail's own frame and placed on each.
  const railModel = check ? [] : railParts(s, cfg.rail, cfg.printedRailStyle, W, cfg.hp, railSpec(cfg).height);
  profile.rows.forEach((r) => r.rails.forEach((x, k) => {
    // Rail frame: x across the face (mirrored so the frame stays right-handed), y into the case, z along.
    const frame = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-r.dir[0], -r.dir[1], 0), new THREE.Vector3(r.inward[0], r.inward[1], 0), new THREE.Vector3(0, 0, 1),
    ).setPosition(x.holeLine[0], x.holeLine[1], 0);
    const name = `Row ${r.index + 1} ${x.position} rail · ${W.toFixed(1)} mm`;
    // Rails slide out sideways with the right-hand side panel, along their length, so they never cross a wall.
    railModel.forEach((part, j) => addPreview({
      id: `rail-${r.index}-${k}-${j}`, name: part.name ?? name, m: part.m, matrix: frame, color: part.paint ? railColor : part.color, group: 'rail',
      explode: [{ dir: [0, 0, 1], stage: 2 }], edges: part.edges ?? false, finish: part.finish, ...(part.paint ? { paint: RAILS_PAINT } : {}),
    }));
  }));
  // The screws through each side panel into the rail ends, going with their panel when it comes off.
  if (!check) {
    const heads = railScrewHeads(s, profile.rows.flatMap((r) => r.rails.flatMap((x) => x.holes)), W, ts);
    const screw = `Rail end screw · ${railEndScrew(cfg.rail, ts)}`;
    addPreview({ id: 'rail-screws-l', name: screw, m: heads.left, color: '#b8bcc4', group: 'case', explode: [{ dir: [0, 0, -1], stage: 2 }], edges: false, finish: 'metal' });
    addPreview({ id: 'rail-screws-r', name: screw, m: heads.right, color: '#b8bcc4', group: 'case', explode: [{ dir: [0, 0, 1], stage: 2 }], edges: false, finish: 'metal' });
  }
  if (cfg.rail === 'printed' && !check) {
    const segs = printedRailSegments(s, cfg, W);
    segs.forEach((seg, i) => {
      solidParts.push({
        ...orientForPrint(s, seg, cfg),
        id: `rail-${i}`,
        name: segs.length > 1 ? `Rail segment ${i + 1} of ${segs.length}` : 'Rail',
        group: 'rail',
        qty: railCount,
        paint: RAILS_PAINT,
        bar: { length: seg.boundingBox().max[0] - seg.boundingBox().min[0], width: RAILS.printed.width },
      });
    });
    // Is every rail joint over a support?
    const joints = railJoints(cfg, W);
    const held = joints.every((x) => ribs.some((rb) => Math.abs(rb.z - x) < 1));
    const joined = segs.length > 1
      ? ` (${segs.length} segments each, the longest ${Math.max(...segs.map((g) => g.boundingBox().max[0] - g.boundingBox().min[0])).toFixed(0)} mm, to fit the ${cfg.print.bedX} × ${cfg.print.bedY} mm bed). The segments meet in ${SCARF} mm scarf joints: glue them (epoxy, or CA on PETG) on a flat surface with the module side down, so the nut channel lines up${held ? ', and each joint sits in a notch of a support' : ''}`
      : '';
    if (joints.length && !held) {
      warnings.push({
        key: 'rails:joints',
        text: 'The printed rails are jointed, but not every joint sits over a support, so a joint carries the modules\' weight in bending. Let the supports go automatically to put one under each joint.',
        fix: { label: 'Place supports automatically', patch: { supports: 'auto' } },
      });
    }
    const depth = railSpec(cfg).height;
    const shallow = depth < RAILS.printed.height ? ` They are ${depth} mm deep: a ${cfg.hp} HP span needs no more to stay as stiff as a 20 mm rail at 84 HP.` : '';
    notes.push(`Print ${railCount} rails${joined}.${shallow} ` +
      (cfg.printedRailStyle === 'nuts' ? 'Slide M3 square nuts (DIN 562) into the channel before mounting.' : 'Holes are pilot holes for M3 self-tapping screws.'));
  }

  // Modules: example faceplates with knobs and jacks for scale, plus a ghost of the space behind them.
  const panelW = cfg.hp * HP_MM;
  const z0 = (W - panelW) / 2;
  const out: ExplodeMove[] = [{ dir: [outward[0] * 1.5, outward[1] * 1.5, 0], stage: 1 }];
  if (!check) profile.rows.forEach((r) => {
    const rowId = cfg.rows[r.index].id;
    const mine = cfg.rack?.modules.filter((m) => m.rowId === rowId) ?? [];
    const label = mine.length ? `Row ${r.index + 1} · ${cfg.rack!.name}` : `Row ${r.index + 1} · ${r.format.id} · ${r.angle}° · ${cfg.hp} HP`;
    // A rack row with no modules in it stays empty, as it is on ModularGrid.
    const placed = cfg.rack ? mine.map((m) => ({ col: m.col, hp: m.hp, seed: Number(m.id) || m.col })) : undefined;
    const mods = exampleModules(s, r, cfg.hp, z0, placed);
    const frame = rowFrame(r);
    // Each imported module's body, as deep as ModularGrid says, so a deep one shows behind the others.
    const f = r.format;
    mine.forEach((m, j) => {
      if (!m.depth) return;
      const xa = z0 + m.col * HP_MM + 0.6;
      const body = s.keep(s.keep(mf().Manifold.cube([Math.max(1, m.hp * HP_MM - 1.2), Math.max(8, f.panelHeight - 24), m.depth])).translate([xa, (f.pitch - f.panelHeight) / 2 + 12, -m.depth]));
      addPreview({ id: `modbody-${r.index}-${j}`, name: `${m.maker ? `${m.maker} ` : ''}${m.name} · ${m.hp} HP · ${m.depth} mm deep`, m: body, matrix: frame,
        color: '#2c5238', group: 'module', explode: out, edges: false, finish: 'plastic' });
    });
    for (const [key, part] of Object.entries(mods)) {
      if (!part) continue;
      const look = MODULE_PARTS[key as ModulePart];
      addPreview({ id: `mod-${key}-${r.index}`, name: label, m: part, matrix: frame, color: look.color, finish: look.finish, group: 'module', explode: out, edges: false });
    }
    const ghost = s.keep(polygon(s, r.moduleBox).extrude(panelW));
    addPreview({ id: `ghost-${r.index}`, name: `Row ${r.index + 1} module space · ${r.depth} mm deep`, m: ghost, matrix: new THREE.Matrix4().makeTranslation(0, 0, z0), color: COLORS.ghost, group: 'module', explode: out, opacity: 0.12, edges: false });
  });
  // Power supplies and bus boards as they look, each in the frame of the surface it's mounted to.
  if (!check) profile.power.forEach((p, i) => {
    const psu = p.kind === 'psu';
    const spec = psu ? cfg.psu : cfg.bus;
    const w = p.z[1] - p.z[0];
    const parts: HardwarePart[] = psu ? psuParts(s, spec.preset, w, spec.d, spec.h) : busParts(s, spec.preset, w, spec.d, spec.h);
    const { origin, along, up } = p.frame;
    const matrix = new THREE.Matrix4().makeBasis(new THREE.Vector3(along[0], along[1], 0), new THREE.Vector3(up[0], up[1], 0), new THREE.Vector3(0, 0, 1))
      .setPosition(origin[0], origin[1], p.z[0]);
    const name = psu ? PSU_LABEL(cfg) : `${p.name}: ${BUS_LABEL(cfg)}`;
    parts.forEach((part, j) => addPreview({
      id: `${psu ? 'psu' : `bus-${i}`}-${j}`, name: part.name ?? name, m: part.m, matrix, color: part.color, group: 'psu', edges: part.edges ?? false, finish: part.finish,
    }));
  });

  const engraveShapes = engraver.finish();
  // Sanity checks on sizes.
  if (laser) {
    const sw = cfg.laser.sheetW;
    const sh = cfg.laser.sheetH;
    for (const p of flatParts) {
      const fits = (p.width <= sw && p.height <= sh) || (p.width <= sh && p.height <= sw);
      if (!fits) warnings.push({ key: `bed:${p.name}`, text: `${p.name} (${p.width.toFixed(0)} × ${p.height.toFixed(0)} mm) is bigger than the ${sw} × ${sh} mm bed.` });
    }
  } else {
    const big = solidParts.filter((p) => !p.fits);
    for (const p of big) warnings.push({ key: `bed:${p.name}`, text: `${p.name} does not fit the printer bed.` });
    if (solidParts.some((p) => p.name.includes(' of '))) {
      notes.push(PRINT_JOINT_NOTE[printJointUsed(cfg)]);
    }
  }
  const bom: BomLine[] = [];
  const addBom = (item: string, qty: number | null, note?: string) => {
    if (qty === null || qty > 0) bom.push({ item, qty, note });
  };
  const kind = colourKind(cfg);
  // Filament by colour, from the solid volumes.
  const filament = new Map<string, { swatch: Swatch; mm3: number }>();
  for (const p of solidParts) {
    const sw = swatchOf(cfg, p.paint);
    const f = filament.get(sw.id) ?? { swatch: sw, mm3: 0 };
    f.mm3 += p.volume * p.qty;
    filament.set(sw.id, f);
  }
  const addFilament = (what: string) => {
    for (const { swatch, mm3 } of filament.values()) {
      addBom(`PETG or ASA filament, ${swatch.label.toLowerCase()}${swatch.id.startsWith('#') ? ` (${swatch.hex})` : ''}${what}`, null,
        `About ${Math.ceil(mm3 / 1000 * PETG_DENSITY / 10) * 10} g; see the slicer`);
    }
  };
  if (laser) {
    if (kind !== 'acrylic') addBom(`${cfg.laser.thickness} mm sheet, ${cfg.laser.sheetW} × ${cfg.laser.sheetH} mm`, null, 'One per cut sheet');
    // Stain or paint for wood, before assembly.
    if (kind === 'wood') {
      const used = new Map(flatParts.flatMap((p) => p.paints).map((key) => swatchOf(cfg, key)).filter((sw) => !sw.natural).map((sw) => [sw.id, sw]));
      for (const sw of used.values()) {
        addBom(sw.finish === 'stain' ? `${sw.label} (wood stain)` : `${sw.id.startsWith('#') ? `Paint ${sw.hex}` : sw.label} (primer and paint)`, null,
          sw.finish === 'stain' ? 'Wipe on before assembly; it darkens the cut edges less' : 'Paint before assembly and keep it out of the slots');
      }
    }
    addBom(`M3 × ${BOLT} mm bolt (T-slot joints)`, tally.tbolts);
    addBom('M3 hex nut (T-slot joints)', tally.tbolts);
    if (cfg.laser.joint !== 'tbolt' || cfg.laser.corners === 'finger') addBom(cfg.laser.material.startsWith('acrylic') ? 'Acrylic solvent cement' : 'Wood glue', null);
  } else {
    addFilament('');
    const used = printJointUsed(cfg);
    if (used === 'tongue' || used === 'finger' || used === 'pins') addBom('CA glue or epoxy (section seams)', null);
    addBom('M3 × 16 mm bolt (flange joints)', tally.flangeBolts);
    addBom('M3 nut (flange joints)', tally.flangeBolts);
    addBom('M3 × 10 mm screw (flange joints)', tally.flangeInserts);
    addBom('M3 heat-set insert, 4.6 × 5.7 mm (flange joints)', tally.flangeInserts);
    addBom('1.75 mm filament offcut, 16 mm long (alignment pins)', tally.pins);
  }
  if (cfg.rail === 'printed') {
    const segs = solidParts.filter((p) => p.group === 'rail').length;
    addBom('M3 heat-set insert, 4.6 × 5.7 mm (rail ends)', railCount * 2);
    addBom(`${railEndScrew(cfg.rail, ts)} screw (side panel into rail)`, railCount * 2);
    addBom('1.75 mm filament offcut, 16 mm long (rail joints)', (segs - 1) * 2 * railCount);
    addBom(cfg.printedRailStyle === 'nuts' ? 'M3 square nut, DIN 562' : 'M3 self-tapping screws', null, 'One per module mounting hole');
    if (laser) addFilament(' (rails)');
  } else {
    if (stockRailsFit(cfg.widthClearance)) addBom(`${rail.label}, ${cfg.hp} HP (${(cfg.hp * HP_MM).toFixed(1)} mm)`, railCount, 'Stock length: fits without cutting');
    else addBom(`${rail.label}, cut to ${W.toFixed(1)} mm`, railCount);
    addBom(`${railEndScrew(cfg.rail, ts)} ${rail.screw.replace(/^M\d /, '')}`, railCount * 2, 'Side panel into rail end');
    addBom('M3 threaded strip or sliding nuts', null, 'Usually supplied with the rails');
  }
  addBom('M3 × 6 mm module screws', null, 'Two or four per module');
  // One line per kind of panel part (cable slots and plain holes need nothing).
  const parts = new Map<string, number>();
  for (const cut of cfg.cutouts) {
    const spec = CONNECTORS[cut.type];
    if (!spec.bom) continue;
    const item = spec.sized && spec.shape === 'round' ? `${spec.bom} for a Ø${cut.w} mm hole` : spec.bom;
    parts.set(item, (parts.get(item) ?? 0) + 1);
  }
  for (const [item, qty] of parts) addBom(item, qty);
  if (cfg.psu.enabled) addBom(PSU_LABEL(cfg), 1);
  const buses = profile.power.filter((p) => p.kind === 'bus').length;
  addBom(BUS_LABEL(cfg), buses);
  if (buses) addBom('M3 standoffs and screws for the bus boards', null, 'Usually four per board');
  if (cfg.handles.style === 'boltOn') addBom(`Handle, ${cfg.handles.boltSpacing} mm hole spacing, with M4 screws`, 2);
  // With the handles on the lid, the latches carry the whole case: use one at each corner.
  if (cfg.lid.enabled) addBom('Draw latches or case catches for the lid', cfg.handles.style !== 'none' && cfg.handles.placement === 'lid' ? 4 : 2);
  addBom('Self-adhesive rubber feet', 4);

  const sides = { case: contours(caseParts.side), lid: lidParts ? contours(lidParts.side) : null };
  // Acrylic comes in coloured sheets, so each colour is laid out on its own sheets and bought on its own.
  function nestByColour(): Sheet[] {
    // Parts engraved on both faces get flip sheets after their cut sheets.
    const nestOf = (parts: FlatPart[]) => {
      const cut = nest(parts, cfg.laser.sheetW, cfg.laser.sheetH, cfg.laser.spacing, cfg.laser.kerf);
      const all = [...cut, ...flipSheets(cut)];
      all.forEach((sh, i) => (sh.index = i + 1));
      return all;
    };
    if (kind !== 'acrylic') return nestOf(flatParts);
    const groups = new Map<string, { swatch: Swatch; parts: FlatPart[] }>();
    for (const p of flatParts) {
      p.paints.forEach((key, copy) => {
        const sw = swatchOf(cfg, key);
        const g = groups.get(sw.id) ?? { swatch: sw, parts: [] };
        // One part per copy, so the two side panels can go on different colours.
        g.parts.push({ ...p, qty: 1, paints: [p.paints[copy]], ...(p.engrave ? { engrave: [p.engrave[copy]] } : {}) });
        groups.set(sw.id, g);
      });
    }
    const lines: BomLine[] = [];
    // The case colour first, then the painted panels' colours.
    const base = baseSwatch(cfg).id;
    const all = [...groups.values()].sort((a, b) => Number(b.swatch.id === base) - Number(a.swatch.id === base)).flatMap(({ swatch, parts }) => {
      const sheets = nestOf(parts).map((sh) => ({ ...sh, colour: swatch.label }));
      lines.push({ item: `${cfg.laser.thickness} mm ${swatchName('acrylic', swatch)} sheet, ${cfg.laser.sheetW} × ${cfg.laser.sheetH} mm`, qty: sheets.filter((sh) => !sh.flip).length,
        note: swatch.id.startsWith('#') ? `Colour ${swatch.hex}` : undefined });
      return sheets;
    });
    // Sheets head the shopping list.
    bom.unshift(...lines);
    all.forEach((sh, i) => (sh.index = i + 1));
    return all;
  }
  const sheets = laser && !check ? nestByColour() : [];
  const sheetLine = bom.find((b) => b.item.includes(' mm sheet,'));
  if (sheetLine) sheetLine.qty = sheets.filter((sh) => !sh.flip).length;
  const flips = sheets.filter((sh) => sh.flip).length;
  if (flips) {
    const n = flatParts.filter((p) => p.engrave?.some((e) => e?.flip)).length;
    notes.push(`${n} part${n > 1 ? 's are' : ' is'} engraved on both faces. Cut and engrave the cut sheets first; then for each of the ${flips} flip sheet${flips > 1 ? 's' : ''}, cut its red jig outlines from scrap card or MDF, drop the matching parts in face down without moving the jig, and run the engraving.`);
  }
  if (sheets.some((sh) => sh.placements.some((p) => p.art?.images.length))) {
    notes.push('Photos are engraved from the SVG sheets: DXF files have no place for images, so they leave them out.');
  }
  const estimates = laser ? laserEstimates(sheets) : {
    filamentGrams: solidParts.reduce((a, p) => a + p.volume * p.qty, 0) / 1000 * PETG_DENSITY,
    filamentMetres: solidParts.reduce((a, p) => a + p.volume * p.qty, 0) / (Math.PI * 0.875 ** 2) / 1000,
  };
  const tests = check ? { sheet: null, parts: [] } : {
    sheet: laser ? laserTestSheet(cfg) : null,
    parts: !laser || cfg.rail === 'printed' ? printTestParts(s, cfg, !laser) : [],
  };
  if (seamReport.ignored) {
    warnings.push({
      key: 'seams:custom',
      text: `Your seam positions leave a piece longer than the ${laser ? 'sheet' : 'bed'} takes (or none is at least 40 mm from an end), so the seams are placed automatically. Move them closer together or add one.`,
      fix: { label: 'Place seams automatically', patch: { seams: { place: 'auto' } } },
    });
  }
  return { profile, sides, flatParts, sheets, solidParts, tests, estimates, preview, warnings, notes, bom, stats, engrave: { panels: engraver.panels, shapes: engraveShapes } };
}
