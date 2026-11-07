// Reference numbers used by the geometry. Sources are listed in docs/research.md.
import type { V2 } from '../geometry/vec';

/** Horizontal pitch: 1 HP = 0.2 in. */
export const HP_MM = 5.08;

/** Eurorack modules put their first mounting hole 7.5 mm from the panel's left edge. */
export const MODULE_HOLE_X = 7.5;

export type RowFormatId = '3U' | '1U';

export interface RowFormat {
  id: RowFormatId;
  label: string;
  /** Space one row takes along the case face (rail outer edge to rail outer edge). */
  pitch: number;
  /** Front panel height of a module in this format. */
  panelHeight: number;
  /** Vertical distance between the top and bottom mounting hole centres. */
  holeSpacing: number;
}

export const ROW_FORMATS: Record<RowFormatId, RowFormat> = {
  '3U': { id: '3U', label: '3U Eurorack', pitch: 133.35, panelHeight: 128.5, holeSpacing: 122.5 },
  '1U': { id: '1U', label: '1U Intellijel', pitch: 44.45, panelHeight: 39.65, holeSpacing: 33.65 },
};

/** Distance from a row boundary to the rail's mounting-hole line. */
export const holeOffset = (f: RowFormat) => (f.pitch - f.holeSpacing) / 2;

export const HP_PRESETS = [42, 62, 84, 104, 126, 168];

export type RailTypeId = 'vector' | 'zrail' | 'printed';

export interface RailSpec {
  id: RailTypeId;
  label: string;
  /** Size along the case face; the rail is centred on the mounting-hole line. */
  width: number;
  /** Size into the case, below the panel surface. */
  height: number;
  /** Screw through the side panel into the rail end: depth below the face and hole diameter. */
  endHoleDepth: number;
  endHoleDia: number;
  screw: string;
  note: string;
}

export const RAILS: Record<RailTypeId, RailSpec> = {
  vector: {
    id: 'vector',
    label: 'Doepfer / Vector-style rails',
    width: 10,
    height: 24,
    endHoleDepth: 12,
    endHoleDia: 5.3,
    screw: 'M5 self-tapping screw into the rail end channel',
    note: 'No published cross-section. 10 × 24 mm is a safe envelope; measure your rail and set the end-screw depth.',
  },
  zrail: {
    id: 'zrail',
    label: 'Tiptop Z-Rails',
    width: 10,
    height: 23.8,
    endHoleDepth: 12,
    endHoleDia: 4.3,
    screw: 'M4 screw into the tapped rail end',
    note: 'Section 10 × 23.8 mm. Check the end-channel depth on your rails before cutting.',
  },
  printed: {
    id: 'printed',
    label: '3D-printed rails',
    width: 10,
    // 20 deep: a 12 mm bar sags about 4 mm over 84 HP under a row of modules; this is about 5× stiffer.
    height: 20,
    endHoleDepth: 11,
    endHoleDia: 3.4,
    screw: 'M3 screw into a heat-set insert in the rail end',
    note: 'Print in PETG or ASA. Long rails are split to fit the bed (diagonally where that saves a joint), joined with glued scarf joints, and a support goes under each joint.',
  },
};

export type PrintedRailStyle = 'nuts' | 'tapped';

/** M3 hardware used by printed rails and T-slot joints. */
export const M3 = {
  clearance: 3.4,
  tapHole: 2.6,
  insertHole: 4.0,
  insertDepth: 6,
  squareNut: 5.9, // DIN 562 thin square nut 5.5 + clearance
  squareNutThick: 2.1,
  hexNutWidth: 5.7,
  hexNutThick: 2.6,
  slotWidth: 3.3,
};

const STOCK_SCREWS = [6, 8, 10, 12, 16, 20, 25, 30];

/** The screw through a side panel `ts` thick into a rail end, e.g. "M5 × 16 mm". */
/**
 * The rails as built. Printed rails are as deep as their span needs: 20 mm from 84 HP up (the
 * depth that keeps an 84 HP rail from sagging under a row of modules), shallower for shorter
 * cases, since sag grows with the span to the fourth power and falls with the depth cubed, so
 * a shorter rail can be shallower and just as stiff. Never under 14 mm, which leaves room round the
 * end inserts (15 mm with the nut channel, which sits deeper). The end inserts sit just below the
 * middle of the depth.
 */
export function railSpec(cfg: { rail: RailTypeId; hp: number; printedRailStyle: PrintedRailStyle }) {
  const rail = RAILS[cfg.rail];
  if (cfg.rail !== 'printed') return rail;
  const min = cfg.printedRailStyle === 'nuts' ? 15 : 14;
  const height = Math.ceil(Math.max(min, Math.min(rail.height, rail.height * (cfg.hp / 84) ** (4 / 3))) - 1e-6);
  const endHoleDepth = height >= rail.height ? rail.endHoleDepth : Math.round((height / 2 + (cfg.printedRailStyle === 'nuts' ? 2 : 0.5)) * 2) / 2;
  return { ...rail, height, endHoleDepth };
}

export function railEndScrew(rail: RailTypeId, ts: number): string {
  if (rail === 'printed') {
    // Long enough to grip the insert, short enough to stop before the bottom of its pocket.
    const l = STOCK_SCREWS.filter((x) => x <= ts + M3.insertDepth - 0.5).pop() ?? 6;
    return `M3 × ${l} mm`;
  }
  // About 10 mm of an M5 self-tapper in the rail channel, or 8 mm of M4 in a Z-Rail's tapped end.
  const [size, grip] = rail === 'zrail' ? ['M4', 8] : ['M5', 10];
  return `${size} × ${STOCK_SCREWS.find((x) => x >= ts + grip) ?? 30} mm`;
}

/**
 * Stock rails are sold at HP × 5.08 give or take half a millimetre (426.4 to 427 for 84 HP),
 * so with this much width clearance they fit uncut.
 */
export const stockRailsFit = (widthClearance: number) => widthClearance >= 0.5 && widthClearance <= 1.5;

/** Filament offcuts make good alignment pins. */
export const PIN = { hole: 2.0, depth: 8 };

/** Printed finger joints: finger length along the wall, how far they reach past the seam, and the fit gap. */
export const FINGER = { width: 16, depth: 8, gap: 0.15 };

/** Printed tongue-and-groove: how far the tongue sits in from each wall face (keeps the groove lips printable). */
export const tongueInset = (wall: number) => Math.max(1.05, wall * 0.3);
/** Tongue height above the seam; the lower section grows by this much. */
export const TONGUE = 6;
/** Thinner walls leave a tongue under three extrusion widths (about 1.35 mm), too weak to glue. */
export const TONGUE_MIN_WALL = 3.6;

export interface Machine {
  id: string;
  label: string;
  w: number;
  h: number;
}

export const LASER_MACHINES: Machine[] = [
  { id: 'glowforge', label: 'Glowforge Basic / Plus / Pro', w: 495, h: 279 },
  { id: 'glowforge-aura', label: 'Glowforge Aura', w: 292, h: 292 },
  { id: 'xtool-m1', label: 'xTool M1', w: 385, h: 300 },
  { id: 'xtool-m1u', label: 'xTool M1 Ultra', w: 300, h: 300 },
  { id: 'xtool-m2', label: 'xTool M2', w: 426, h: 320 },
  { id: 'xtool-s1', label: 'xTool S1', w: 498, h: 319 },
  { id: 'xtool-p2', label: 'xTool P2 / P2S', w: 600, h: 305 },
  { id: 'xtool-p3', label: 'xTool P3', w: 914, h: 457 },
  { id: 'bambu-r1', label: 'Bambu Lab R1', w: 600, h: 300 },
  { id: 'bambu-h2-10w', label: 'Bambu H2D / H2C laser, 10 W', w: 310, h: 270 },
  { id: 'bambu-h2-40w', label: 'Bambu H2D / H2C laser, 40 W', w: 310, h: 250 },
  { id: 'bambu-h2s-10w', label: 'Bambu H2S laser, 10 W', w: 310, h: 260 },
  { id: 'epilog-fusion-pro-48', label: 'Epilog Fusion Pro 48', w: 1219, h: 914 },
  { id: 'epilog-fusion-pro-36', label: 'Epilog Fusion Pro 36', w: 914, h: 610 },
  { id: 'epilog-fusion-pro-24', label: 'Epilog Fusion Pro 24', w: 610, h: 610 },
  { id: 'epilog-fusion-pro-32', label: 'Epilog Fusion Pro 32 (legacy)', w: 812, h: 508 },
  { id: 'epilog-fusion-edge-36', label: 'Epilog Fusion Edge / Maker 36', w: 914, h: 610 },
  { id: 'epilog-fusion-edge-24', label: 'Epilog Fusion Edge / Maker 24', w: 610, h: 610 },
  { id: 'epilog-fusion-edge-12', label: 'Epilog Fusion Edge / Maker 12', w: 610, h: 305 },
  { id: 'epilog-helix-24', label: 'Epilog Helix 24', w: 610, h: 457 },
  { id: 'epilog-zing-24', label: 'Epilog Zing 24 / Mini 24', w: 610, h: 305 },
  { id: 'epilog-zing-16', label: 'Epilog Zing 16', w: 406, h: 305 },
  { id: 'k40', label: 'K40 (stock)', w: 300, h: 200 },
  { id: 'omtech-50', label: 'OMTech 50W', w: 500, h: 300 },
  { id: 'omtech-60', label: 'OMTech 60W', w: 600, h: 400 },
  { id: 'ponoko-p3', label: 'Ponoko P3 sheet', w: 790, h: 384 },
  { id: 'custom', label: 'Custom…', w: 600, h: 400 },
];

/**
 * Margin between parts and the edge of the cut area. The machine sizes above are cut
 * areas, so parts can go almost to the edge; the gap between parts is a separate setting.
 */
export const SHEET_EDGE = 1;

/** What a sheet material looks like, for the preview. */
export type MaterialLook = 'plywood' | 'mdf' | 'acrylic';

export interface Material {
  id: string;
  label: string;
  thickness: number;
  kerf: number;
  look: MaterialLook;
}

export const LASER_MATERIALS: Material[] = [
  { id: 'ply3', label: 'Birch plywood 3 mm', thickness: 3.0, kerf: 0.2, look: 'plywood' },
  { id: 'ply6', label: 'Birch plywood 6 mm', thickness: 6.0, kerf: 0.25, look: 'plywood' },
  { id: 'mdf3', label: 'MDF 3 mm', thickness: 3.0, kerf: 0.16, look: 'mdf' },
  { id: 'mdf6', label: 'MDF 6 mm', thickness: 6.0, kerf: 0.2, look: 'mdf' },
  { id: 'acrylic3', label: 'Cast acrylic 3 mm', thickness: 3.0, kerf: 0.18, look: 'acrylic' },
  { id: 'acrylic5', label: 'Cast acrylic 5 mm', thickness: 5.0, kerf: 0.21, look: 'acrylic' },
  { id: 'custom', label: 'Custom…', thickness: 4.0, kerf: 0.2, look: 'plywood' },
];

export interface Printer {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
}

export const PRINTERS: Printer[] = [
  { id: 'a1mini', label: 'Bambu A1 mini', x: 180, y: 180, z: 180 },
  { id: 'bambu256', label: 'Bambu A1 / P1S / X1C', x: 256, y: 256, z: 256 },
  { id: 'h2d', label: 'Bambu H2D', x: 325, y: 320, z: 325 },
  { id: 'h2s', label: 'Bambu H2S', x: 340, y: 320, z: 340 },
  { id: 'h2c', label: 'Bambu H2C', x: 325, y: 320, z: 320 },
  { id: 'mini', label: 'Prusa MINI+', x: 180, y: 180, z: 180 },
  { id: 'mk4', label: 'Prusa MK4 / MK4S', x: 250, y: 210, z: 220 },
  { id: 'coreone', label: 'Prusa Core One', x: 250, y: 220, z: 270 },
  { id: 'coreonel', label: 'Prusa Core One L', x: 300, y: 300, z: 330 },
  { id: 'prusaxl', label: 'Prusa XL', x: 360, y: 360, z: 360 },
  { id: 'ender3v3', label: 'Creality Ender-3 V3', x: 220, y: 220, z: 250 },
  { id: 'k1', label: 'Creality K1', x: 220, y: 220, z: 250 },
  { id: 'k1max', label: 'Creality K1 Max', x: 300, y: 300, z: 300 },
  { id: 'voron300', label: 'Voron 2.4 (300)', x: 300, y: 300, z: 300 },
  { id: 'voron350', label: 'Voron 2.4 (350)', x: 350, y: 350, z: 350 },
  { id: 'custom', label: 'Custom…', x: 250, y: 250, z: 250 },
];

export type CutoutType = 'dc' | 'iec' | 'iecSwitch' | 'switch' | 'midi' | 'dsize' | 'jack35' | 'jack635' | 'slot' | 'round' | 'rect';

export interface Connector {
  label: string;
  shape: 'round' | 'rect' | 'slot';
  /** Cut-out size; for round holes w is the diameter. */
  w: number;
  h: number;
  /** The user sets the size (otherwise it's fixed by the part). */
  sized?: boolean;
  /** Fixing-screw holes, centre offsets from the cut-out centre (Ø3.2). */
  screws?: V2[];
  /** Shopping-list line. */
  bom: string;
  note?: string;
}

/**
 * Typical panel cut-outs. Makers differ by a few tenths, so check your part's drawing.
 * Sources: docs/research.md (panel connectors).
 */
export const CONNECTORS: Record<CutoutType, Connector> = {
  dc: { label: 'DC power jack', shape: 'round', w: 8, h: 8, sized: true, bom: 'Panel-mount DC power jack' },
  iec: {
    label: 'IEC mains inlet (C14)', shape: 'rect', w: 27.4, h: 19.8, screws: [[-20, 0], [20, 0]], bom: 'IEC C14 inlet, screw mount (40 mm centres)',
    note: 'Snap-in inlets only clip into panels about 1 mm thick: use a screw-mount one.',
  },
  iecSwitch: {
    label: 'IEC inlet + fuse + switch', shape: 'rect', w: 47.2, h: 28.3, bom: 'IEC C14 inlet with fuse and switch',
    note: 'Most of these snap into 1–1.2 mm panels only: check yours mounts on this wall, or glue it in.',
  },
  switch: { label: 'Rocker switch', shape: 'rect', w: 19, h: 13, bom: 'Rocker switch, 19 × 13 mm cut-out (KCD1 size)' },
  midi: { label: 'MIDI (5-pin DIN)', shape: 'round', w: 16, h: 16, screws: [[-11, 0], [11, 0]], bom: '5-pin DIN socket, panel mount (22 mm screw centres)' },
  dsize: {
    label: 'D-size (USB, XLR, Ethernet)', shape: 'round', w: 24, h: 24, bom: 'D-size panel connector (Neutrik or similar)',
    note: 'Mark and drill its two M3 holes from the connector itself.',
  },
  jack35: { label: '3.5 mm jack', shape: 'round', w: 6, h: 6, bom: '3.5 mm panel jack (Thonkiconn style)' },
  jack635: { label: '6.35 mm (1/4") jack', shape: 'round', w: 9.5, h: 9.5, bom: '6.35 mm panel jack' },
  slot: { label: 'Cable slot', shape: 'slot', w: 40, h: 12, sized: true, bom: '' },
  round: { label: 'Round hole', shape: 'round', w: 10, h: 10, sized: true, bom: '' },
  rect: { label: 'Rectangular cut-out', shape: 'rect', w: 28, h: 20, sized: true, bom: '' },
};

/** A connector's name mid-sentence ("rocker switch", but "IEC mains inlet"). */
export const connectorName = (type: CutoutType) => CONNECTORS[type].label.replace(/^[A-Z][a-z]/, (m) => m.toLowerCase());

/** Fixing-screw holes for panel connectors. */
export const CONNECTOR_SCREW = 3.2;

export interface PsuPreset {
  id: string;
  label: string;
  w: number; // along the case width
  d: number; // front-to-back
  h: number;
}

/** Power supplies that go inside the case (see docs/research.md). */
export const PSU_PRESETS: PsuPreset[] = [
  { id: 'meanwell', label: 'Mean Well GST60A12 brick', w: 125, d: 50, h: 32 },
  { id: 'rt65b', label: 'Mean Well RT-65B (mains, enclosed)', w: 129, d: 98, h: 38 },
  { id: 'tps80', label: 'Intellijel TPS80W board', w: 340, d: 80, h: 20 },
  { id: 'custom', label: 'Custom', w: 100, d: 60, h: 30 },
];

/**
 * Bus boards. w runs across the case, d is the board's width and h the whole stack: board,
 * headers and about 10 mm of standoffs. Leave room above the headers for the ribbon bend.
 */
export const BUS_PRESETS: PsuPreset[] = [
  { id: 'doepfer-bus', label: 'Doepfer A-100 Bus V6', w: 391, d: 42, h: 30 },
  { id: 'konstant-bus', label: 'Konstant Lab bus board', w: 390, d: 31, h: 28 },
  { id: 'custom', label: 'Custom', w: 200, d: 40, h: 25 },
];

/**
 * Steepest a row can be, in degrees: past 90 its top leans towards you, for a row above eye level.
 */
export const MAX_ROW_ANGLE = 110;

/** Usable depth presets (from commercial cases). */
export const DEPTH_PRESETS = [
  { label: 'Skiff', depth: 40 },
  { label: 'Standard', depth: 60 },
  { label: 'Deep', depth: 100 },
];

/**
 * Longest span, mm, a case's walls should cross without a support between the side panels: thin
 * laser sheet flexes over much more than this, thicker sheet and printed walls go further.
 */
export function maxSpan(cfg: { build: 'laser' | 'print'; laser: { thickness: number } }): number {
  if (cfg.build === 'print') return 450;
  const t = cfg.laser.thickness;
  return t < 4.5 ? 430 : t < 7 ? 600 : 800;
}
