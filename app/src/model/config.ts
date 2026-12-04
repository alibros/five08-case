import type { CutoutType, MaterialLook, PrintedRailStyle, RailTypeId, RowFormatId } from './specs';
import { LASER_MACHINES } from './specs';
import type { V2 } from '../geometry/vec';
import type { WindowPanel, WindowSpec } from '../geometry/windows';

export interface RowConfig {
  id: string;
  format: RowFormatId;
  /** Tilt of the panel face: 0 = flat on the desk, 90 = vertical facing you. */
  angle: number;
  /** Covered strip (filler panel) between the previous row and this one. */
  gapBefore: number;
  /** Module depth for this row only; falls back to the case-wide depth. */
  depth?: number;
}

/** A module from an imported ModularGrid rack, on one of the case's rows. */
export interface RackModule {
  id: string;
  name: string;
  maker: string;
  hp: number;
  /** Behind the panel, in mm; null when ModularGrid doesn't know. */
  depth: number | null;
  /** The row it's on (follows the row when rows are reordered). */
  rowId: string;
  /** HP from the left end of the row. */
  col: number;
  /** Current draw in mA. */
  plus12: number;
  minus12: number;
  plus5: number;
}

export type BuildMethod = 'laser' | 'print';
/**
 * Where seams go across the width when a wall (laser) or the body (3D print) is longer than the
 * sheet or bed: automatically (laser walls near one end, where they carry least load; prints
 * evenly), near the left or right end, near both ends (symmetric), evenly, or at set positions.
 */
export type SeamPlace = 'auto' | 'left' | 'right' | 'both' | 'even' | 'custom';
/** Side panel ↔ wall joints for laser builds. */
export type JointStyle = 'tbolt' | 'glue' | 'finger';
/** Wall ↔ wall corners for laser builds. */
export type CornerStyle = 'butt' | 'finger' | 'hinge';
/** How 3D-printed body sections join across the width. */
/**
 * How printed body sections join across the width: bolts and nuts through internal flanges, screws
 * into heat-set inserts in those flanges (both come apart again), or glued: a tongue and groove
 * round the walls, interlocking fingers in the walls, or dowel pins.
 */
export type PrintJoint = 'flange' | 'inserts' | 'tongue' | 'finger' | 'pins';
export type HandleStyle = 'none' | 'cutout' | 'boltOn';
export type HandlePlacement = 'case' | 'lid';
export type CutoutPlace = 'back' | 'left' | 'right';
/** Where a power part sits across the width. */
export type PsuAlign = 'left' | 'centre' | 'right';
/** Power supply: lying on the floor at the back or front, or standing against the back wall. */
export type SupplyPlace = 'floorBack' | 'floorFront' | 'backWall';
/** Bus boards: none (flying bus cables), one behind or under each row, or one for the case. */
export type BusKind = 'none' | 'perRow' | 'one';
/** Behind each row (parallel to its panels, past the module depth), on the floor, or on the back wall. */
export type BusPlace = 'behind' | 'floor' | 'backWall';

/** A hole for a panel connector, switch or cable. */
export interface Cutout {
  id: string;
  type: CutoutType;
  /** Back wall, or the left or right side panel (seen from the front). */
  place: CutoutPlace;
  /** On the back wall: centre from the left end, seen from behind. Side panels place it themselves. */
  x: number;
  /** Size, for types the user can size (w is the diameter of a round hole). */
  w: number;
  h: number;
}
export type TopStyle = 'rows' | 'flat' | 'angle';

export interface CaseConfig {
  hp: number;
  rows: RowConfig[];
  /** Usable space behind the panels, measured from the panel surface. */
  moduleDepth: number;
  /** Extra space under the deepest module (bus boards, cables, PSU). */
  bottomClearance: number;
  /** Internal width beyond HP × 5.08 so modules slide in easily. */
  widthClearance: number;
  /** How far the side panels stand proud of the panel surface. */
  lip: number;
  /** Inner radius of rounded wall corners (living hinges, rounded prints). */
  bendRadius: number;
  /** Side panel material beyond the walls. */
  sideMargin: number;
  cornerRadius: number;

  rail: RailTypeId;
  printedRailStyle: PrintedRailStyle;
  /** Where the side-panel screw enters the rail end (measure your rails). */
  railScrewDepth: number;
  railScrewDia: number;

  /** Space for a power supply inside the case: w across the case, d front to back, h tall. */
  psu: { enabled: boolean; preset: string; w: number; d: number; h: number; align?: PsuAlign; place?: SupplyPlace };
  /** Space for bus boards: w across the case, d the board's width, h the stack height. */
  bus: { kind: BusKind; preset: string; w: number; d: number; h: number; place: BusPlace; align: PsuAlign };
  /** Power inlet, switch, connectors and cable slots. */
  cutouts: Cutout[];
  /**
   * Colours, each a swatch id or '#rrggbb': the whole case per kind of material (wood finish,
   * acrylic colour, filament colour), and any panels painted their own colour. Acrylic and
   * filament colours split the cut sheets and the shopping list.
   */
  colour: { wood: string; acrylic: string; print: string; panels: Record<string, string> };
  /** A rack imported from ModularGrid: its modules are checked for depth and drawn in the 3D view. */
  rack: { name: string; url: string; modules: RackModule[] } | null;
  /** Text and images engraved, scored or cut through on the panels (laser builds). */
  engrave: { items: EngraveItem[]; assets: Record<string, EngraveAsset> };
  /** Ventilation slots in the back wall. */
  vents: boolean;
  handles: { style: HandleStyle; placement: HandlePlacement; width: number; height: number; boltSpacing: number };
  lid: {
    enabled: boolean;
    clearance: number;
    show: 'closed' | 'open' | 'hidden';
  };
  /**
   * The top of the closed case (the lid's, or with no lid the case behind the last row):
   * hug the rows, or a flat or fixed-angle top you can put things on.
   */
  top: TopStyle;
  /** Rise towards the back for an angled top, in degrees. */
  topAngle: number;

  build: BuildMethod;
  /** Seams across the width; `at` are the custom positions, mm from the left inside face. */
  seams: { place: SeamPlace; at: number[] };
  /**
   * Ribs between the side panels that stiffen a wide case and hold its rails up: as many as the
   * span needs ('auto'), or a set number.
   */
  supports: 'auto' | number;
  laser: {
    machine: string;
    sheetW: number;
    sheetH: number;
    material: string;
    thickness: number;
    kerf: number;
    joint: JointStyle;
    corners: CornerStyle;
    /** Finger width for finger joints. */
    fingerWidth: number;
    tabLength: number;
    spacing: number;
    /** Engrave part names (blue fill in SVG, ENGRAVE layer in DXF). */
    labels: boolean;
    /** Windows cut through the panels, each its own shape, size and bar width (see geometry/windows). */
    windows?: Partial<Record<WindowPanel, WindowSpec>>;
    /** What a custom material looks like in the preview (listed materials know their own). */
    look: MaterialLook;
  };
  print: {
    printer: string;
    bedX: number;
    bedY: number;
    bedZ: number;
    wall: number;
    side: number;
    joint: PrintJoint;
    corners: 'square' | 'rounded';
    /**
     * Windows through the panels, each its own shape, size and bar width (see geometry/windows).
     * Older designs have `true` for big diamonds in the floor and back.
     */
    windows?: boolean | Partial<Record<WindowPanel, WindowSpec>>;
  };
}

/** Which face of a panel an engraving goes on. */
export type EngraveFace = 'outside' | 'inside';
/** Filled (burnt into the surface), scored (a thin traced line), or cut right through. */
export type EngraveMode = 'fill' | 'score' | 'cut';

interface EngraveItemBase {
  id: string;
  /** The panel, by its colour-paint key (`case:side-left`, `case:Back wall`, …). */
  panel: string;
  face: EngraveFace;
  mode: EngraveMode;
  /** Millimetres from the panel's centre, as seen looking at this face (x right, y up). */
  x: number;
  y: number;
  /** Degrees, counter-clockwise as seen looking at the face. */
  rotation: number;
}

export interface EngraveText extends EngraveItemBase {
  kind: 'text';
  text: string;
  font: string;
  /** Capital-letter height, mm. */
  size: number;
  align: 'left' | 'center' | 'right';
  /** Extra space between letters, as a fraction of the size. */
  letterSpacing: number;
  /** Line pitch, as a multiple of the size. */
  lineHeight: number;
}

export interface EngraveImage extends EngraveItemBase {
  kind: 'image';
  asset: string;
  /** Width on the panel, mm (the height follows the image). */
  width: number;
  /** Photos: engrave the light parts instead of the dark ones. */
  invert: boolean;
  /** Set when this is an outline traced from a photo: the photo and the threshold, to trace again. */
  trace?: { from: string; threshold: number };
}

export type EngraveItem = EngraveText | EngraveImage;

/**
 * An image used by engravings. Vector art is stored as outlines (y up, centred on its middle,
 * in its own units; `w` × `h` is its size): filled shapes and open lines. Photos are a greyscale
 * data URL, `w` × `h` pixels.
 */
export type EngraveAsset =
  | { type: 'vector'; name: string; w: number; h: number; fill: V2[][]; lines: V2[][] }
  | { type: 'raster'; name: string; w: number; h: number; data: string };

let engraveCounter = 0;
export const newEngraveId = (prefix = 'eng') => `${prefix}-${++engraveCounter}-${Math.random().toString(36).slice(2, 6)}`;

let rowCounter = 0;
let cutoutCounter = 0;
export const newCutoutId = () => `cut-${++cutoutCounter}-${Math.random().toString(36).slice(2, 6)}`;
export const newRowId = () => `row-${++rowCounter}-${Math.random().toString(36).slice(2, 6)}`;

const row = (format: RowFormatId, angle: number, gapBefore = 0): RowConfig => ({
  id: newRowId(),
  format,
  angle,
  gapBefore,
});

export const DEFAULT_CONFIG: CaseConfig = {
  hp: 84,
  rows: [row('3U', 10), row('3U', 40)],
  moduleDepth: 50,
  bottomClearance: 12,
  widthClearance: 1,
  lip: 6,
  bendRadius: 20,
  sideMargin: 8,
  cornerRadius: 4,
  rail: 'vector',
  printedRailStyle: 'nuts',
  railScrewDepth: 12,
  railScrewDia: 5.3,
  psu: { enabled: false, preset: 'meanwell', w: 125, d: 50, h: 32, align: 'left', place: 'floorBack' },
  bus: { kind: 'none', preset: 'doepfer-bus', w: 391, d: 42, h: 30, place: 'floor', align: 'centre' },
  cutouts: [{ id: 'cut-dc', type: 'dc', place: 'back', x: 30, w: 8, h: 8 }],
  colour: { wood: 'natural', acrylic: 'black', print: 'grey', panels: {} },
  rack: null,
  engrave: { items: [], assets: {} },
  vents: false,
  handles: { style: 'none', placement: 'case', width: 90, height: 28, boltSpacing: 96 },
  lid: { enabled: false, clearance: 55, show: 'closed' },
  top: 'rows',
  topAngle: 10,
  build: 'laser',
  laser: {
    machine: 'glowforge',
    sheetW: 495,
    sheetH: 279,
    material: 'ply3',
    thickness: 3,
    kerf: 0.2,
    joint: 'tbolt',
    corners: 'butt',
    fingerWidth: 12,
    tabLength: 20,
    spacing: 4,
    labels: true,
    look: 'plywood',
  },
  print: { printer: 'bambu256', bedX: 256, bedY: 256, bedZ: 256, wall: 4, side: 5, joint: 'flange', corners: 'square' },
  seams: { place: 'auto', at: [] },
  supports: 'auto',
};

export interface Preset {
  id: string;
  label: string;
  /** Two-or-three word name for the preset cards. */
  short: string;
  apply: (c: CaseConfig) => CaseConfig;
}

/**
 * Case shapes: the angles a case's rows take, whatever its width and rows. Applying one changes
 * only the angles, so an imported rack (its width, rows, depths and modules) stays as it is.
 */
export interface Shape {
  id: string;
  label: string;
  /** Angle of each of n rows, front (bottom) row first. */
  angles: (n: number) => number[];
}

/** Evenly from a to b over n rows (a alone for one row). */
const spread = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => (n === 1 ? a : a + ((b - a) * i) / (n - 1)));

export const SHAPES: Shape[] = [
  { id: 'flat', label: 'Flat', angles: (n) => spread(n, 0, 0) },
  { id: 'angled', label: 'Angled', angles: (n) => spread(n, 15, 15) },
  { id: 'stepped', label: 'Stepped', angles: (n) => Array.from({ length: n }, (_, i) => Math.min(90, 10 + 30 * i)) },
  // Bending more with each row, as if the faces followed an arc.
  { id: 'curved', label: 'Curved', angles: (n) => (n === 1 ? [25] : Array.from({ length: n }, (_, i) => Math.round(8 + 72 * (i / (n - 1)) ** 1.4))) },
  { id: 'tiered', label: 'Tiered', angles: (n) => Array.from({ length: n }, (_, i) => (i === 0 ? 5 : 55)) },
  { id: 'upright', label: 'Upright', angles: (n) => spread(n, 78, 78) },
  // Leaning forward at the top, for a case that stands above eye level.
  { id: 'overhang', label: 'Overhang', angles: (n) => (n === 1 ? [100] : Array.from({ length: n }, (_, i) => (i === n - 1 ? 100 : 80))) },
];

/** The config with its rows set to a shape's angles; everything else, row ids included, kept. */
export function applyShape(cfg: CaseConfig, shape: Shape): CaseConfig {
  const angles = shape.angles(cfg.rows.length);
  return { ...cfg, rows: cfg.rows.map((r, i) => ({ ...r, angle: angles[i] })) };
}

/** Example cases: whole layouts the tests, the smoke script and the docs build. */
export const LAYOUT_PRESETS: Preset[] = [
  {
    id: 'skiff3u',
    label: '3U skiff (flat)',
    short: '3U skiff',
    apply: (c) => ({ ...c, hp: 84, rows: [row('3U', 0)], moduleDepth: 40 }),
  },
  {
    id: 'desk3u',
    label: '3U desktop (angled)',
    short: '3U desktop',
    apply: (c) => ({ ...c, hp: 84, rows: [row('3U', 15)] }),
  },
  {
    id: 'intellijel4u',
    label: '4U (3U + 1U)',
    short: '4U',
    apply: (c) => ({ ...c, hp: 104, rows: [row('3U', 10), row('1U', 10)] }),
  },
  {
    id: 'stepped6u',
    label: '6U stepped',
    short: '6U stepped',
    apply: (c) => ({ ...c, hp: 104, rows: [row('3U', 10), row('3U', 40)] }),
  },
  {
    id: 'stepped9u',
    label: '9U: flat base, angled top',
    short: '9U tiered',
    apply: (c) => ({ ...c, hp: 104, rows: [row('3U', 5), row('3U', 35), row('3U', 60)] }),
  },
  {
    id: 'vertical6u',
    label: '6U upright (2 rows)',
    short: '6U upright',
    apply: (c) => ({ ...c, hp: 84, rows: [row('3U', 75), row('3U', 75)] }),
  },
];

/** A partial change to a config: settings groups merge, lists (rows, cut-outs) are replaced whole. */
export type ConfigPatch = {
  [K in keyof CaseConfig]?: CaseConfig[K] extends readonly unknown[] ? CaseConfig[K]
    : CaseConfig[K] extends object ? Partial<CaseConfig[K]> : CaseConfig[K];
};

/** A one-click fix for a warning: what it does, and the settings change that does it. */
export interface Fix {
  label: string;
  patch: ConfigPatch;
}

export function applyPatch(cfg: CaseConfig, patch: ConfigPatch): CaseConfig {
  const out = { ...cfg } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object' ? { ...cur, ...v } : v;
  }
  return out as unknown as CaseConfig;
}

/** Fills in anything missing from a saved or shared config (older versions, hand edits). */
export function mergeConfig(raw: unknown): CaseConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CONFIG } as Record<string, unknown>;
  for (const [k, def] of Object.entries(DEFAULT_CONFIG)) {
    const v = src[k];
    if (v === undefined) continue;
    if (def && typeof def === 'object' && !Array.isArray(def)) out[k] = { ...def, ...(v as object) };
    else out[k] = v;
  }
  const cfg = out as unknown as CaseConfig;
  // The top used to be a lid setting.
  const lid = src.lid as { top?: TopStyle; topAngle?: number } | undefined;
  if (src.top === undefined && lid?.top) cfg.top = lid.top;
  if (src.topAngle === undefined && typeof lid?.topAngle === 'number') cfg.topAngle = lid.topAngle;
  delete (cfg.lid as { top?: unknown }).top;
  delete (cfg.lid as { topAngle?: unknown }).topAngle;
  // Bus boards used to be a kind of PSU space.
  const psu = src.psu as { enabled?: boolean; preset?: string; w?: number; d?: number; h?: number } | undefined;
  if (src.bus === undefined && psu && (psu.preset === 'doepfer-bus' || psu.preset === 'konstant-bus')) {
    cfg.bus = { ...DEFAULT_CONFIG.bus, kind: psu.enabled ? 'one' : 'none', preset: psu.preset, w: psu.w ?? 391, d: psu.d ?? 42, h: Math.max(psu.h ?? 20, 20) + 10, place: 'floor' };
    cfg.psu = { ...DEFAULT_CONFIG.psu, enabled: false };
  }
  // The power inlet used to be the only cut-out.
  const inlet = src.inlet as { type?: string; diameter?: number; w?: number; h?: number; fromLeft?: number } | undefined;
  if (src.cutouts === undefined && inlet) {
    const x = inlet.fromLeft ?? 30;
    cfg.cutouts = inlet.type === 'round' ? [{ id: newCutoutId(), type: 'dc', place: 'back', x, w: inlet.diameter ?? 8, h: inlet.diameter ?? 8 }]
      : inlet.type === 'rect' ? [{ id: newCutoutId(), type: 'rect', place: 'back', x, w: inlet.w ?? 28, h: inlet.h ?? 20 }]
      : [];
  }
  delete (cfg as unknown as { inlet?: unknown }).inlet;
  // Acrylic colour used to be a laser setting.
  const acrylic = (src.laser as { acrylic?: string } | undefined)?.acrylic;
  if (acrylic && (src.colour as { acrylic?: string } | undefined)?.acrylic === undefined) cfg.colour = { ...cfg.colour, acrylic };
  delete (cfg.laser as { acrylic?: unknown }).acrylic;
  cfg.colour = { ...cfg.colour, panels: { ...cfg.colour.panels } };
  // A machine no longer listed (the small engravers were taken out) keeps its sheet size as a custom one.
  if (!Array.isArray(cfg.engrave?.items)) cfg.engrave = { items: [], assets: {} };
  cfg.engrave = { items: cfg.engrave.items, assets: cfg.engrave.assets && typeof cfg.engrave.assets === 'object' ? cfg.engrave.assets : {} };
  if (!LASER_MACHINES.some((m) => m.id === cfg.laser.machine)) cfg.laser = { ...cfg.laser, machine: 'custom' };
  if (!Array.isArray(cfg.cutouts)) cfg.cutouts = DEFAULT_CONFIG.cutouts;
  cfg.cutouts = cfg.cutouts.map((c) => ({ ...c, id: c.id ?? newCutoutId() }));
  if (cfg.rack && !Array.isArray(cfg.rack.modules)) cfg.rack = null;
  if (!Array.isArray(cfg.rows) || cfg.rows.length === 0) cfg.rows = DEFAULT_CONFIG.rows;
  cfg.rows = cfg.rows.map((r) => ({ ...r, id: r.id ?? newRowId() }));
  // The lid is switched off for now (the geometry is still there): designs saved with one open
  // without it, and handles that were on the lid move to the case.
  cfg.lid = { ...cfg.lid, enabled: false };
  if (cfg.handles.placement === 'lid') cfg.handles = { ...cfg.handles, placement: 'case' };
  return cfg;
}
