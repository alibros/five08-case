// Shared result types for the part builder.
import type { CrossSection } from 'manifold-3d';
import type { Sheet } from '../export/laser';
import type { Fix } from '../model/config';
import type { MeshData } from './manifold';
import type { ExplodeMove } from './explode';
import type { CaseProfile, StripItem, WallPiece } from './profile';
import type { CompiledPanel, FaceArtFlat, LocalShapes } from './engrave/place';
import type { V2 } from './vec';

export type PartGroup = 'case' | 'lid' | 'rail' | 'test';

/** Something wrong with the design, with a one-click fix when there is one that's known to work. */
export interface Warning {
  /** Names the problem, e.g. `handle:case`, so a fix can be checked by rebuilding and looking for it. */
  key: string;
  text: string;
  fix?: Fix;
}

export interface FlatPart {
  id: string;
  name: string;
  group: PartGroup;
  qty: number;
  thickness: number;
  contours: V2[][];
  width: number;
  height: number;
  /** Where an engraved name fits inside the part (flat coordinates, text centre). */
  label: { at: V2; size: number } | null;
  /** Open cut lines, not kerf-compensated (living-hinge slits). */
  lines: V2[][];
  /** Extra engraved text (flat coordinates, text centre). */
  texts: { at: V2; size: number; text: string }[];
  /** Panel name of each copy, for its colour (left and right side panels can differ). */
  paints: string[];
  /** Engraving on each copy (left and right side panels can differ), when there is any. */
  engrave?: (PartEngrave | null)[];
}

/** How a part copy is engraved: which side goes up on the sheet, and what goes on each face. */
export interface PartEngrave {
  /** Lay it mirrored (its other face up), so the face carrying the engraving is on top. */
  mirror: boolean;
  /** Engraving on the face that is up (flat coordinates, before mirroring). */
  top: FaceArtFlat | null;
  /** Engraving on the face underneath: a flip sheet does it after the part is cut. */
  flip: FaceArtFlat | null;
}

/** A panel people can engrave, for the Engrave tab: drawn as seen from outside, mm from its centre. */
export interface EngravePanelInfo {
  key: string;
  name: string;
  /** The panel's outline with its holes. */
  outline: V2[][];
  /** Where a cut-through may go. */
  cutZone: V2[][];
  thickness: number;
}

export interface SolidPart {
  id: string;
  name: string;
  group: PartGroup;
  qty: number;
  /** Mesh already rotated into its print orientation, sitting on z = 0. */
  print: MeshData;
  size: [number, number, number];
  fits: boolean;
  /** Solid volume in mm³ (for filament estimates). */
  volume: number;
  /** Outline on the bed (convex hull of the print mesh, in its print position). */
  footprint: V2[];
  /** Degrees the part was turned about the vertical to lie on the bed (e.g. corner to corner). */
  turn: number;
  /** A straight bar (a rail segment): its length and width, so plates can lay several side by side at any angle. */
  bar?: { length: number; width: number };
  /** Panel name, for its filament colour. */
  paint?: string;
}

export interface PreviewItem {
  id: string;
  /** Shown when hovering the part in the 3D view. */
  name: string;
  mesh: MeshData;
  /** Column-major 4×4 matrix into profile space. */
  matrix: number[];
  /** How the part moves in the exploded view. */
  explode: ExplodeMove[];
  color: string;
  opacity: number;
  group: 'case' | 'lid' | 'rail' | 'module' | 'psu' | 'engrave';
  /** Draw edges (for panels). */
  edges: boolean;
  /** How bought parts are finished (otherwise read from the colour). */
  finish?: 'metal' | 'anodised' | 'plastic';
  /** Names the panel for colouring (e.g. `case:side-left`); parts without one keep `color`. */
  paint?: string;
  /** Flat sheet parts: thickness, along the mesh's local z (its cut edges are the faces across it). */
  sheet?: number;
  /** An engraved photo: drawn on the quad from `corners[0]` along `corners[1]` (u) and `corners[2]` (v), in the mesh's local space; `clip` is the panel outline there. */
  image?: { href: string; invert: boolean; corners: [number, number, number][]; clip: V2[][]; z: number };
}

export interface BomLine {
  item: string;
  qty: number | null;
  note?: string;
}

/** Running count of hardware while parts are generated. */
export interface Tally {
  tbolts: number;
  /** Flange joints: bolts and nuts, or screws into heat-set inserts. */
  flangeBolts: number;
  flangeInserts: number;
  pins: number;
}

export interface Design {
  profile: CaseProfile;
  /** Side panels in profile coordinates, with every hole and slot. */
  sides: { case: V2[][]; lid: V2[][] | null };
  flatParts: FlatPart[];
  /** Laser parts packed onto sheets (empty when 3D printing). */
  sheets: Sheet[];
  solidParts: SolidPart[];
  preview: PreviewItem[];
  warnings: Warning[];
  notes: string[];
  /** Calibration pieces: a laser coupon sheet and/or printed fit tests. */
  tests: { sheet: Sheet | null; parts: SolidPart[] };
  /** Rough material numbers for the current build. */
  estimates: Estimates;
  /** Hardware and consumables to buy. */
  bom: BomLine[];
  /** For the Engrave tab: the panels, and each item's shapes (mm, centred, unrotated). */
  engrave: { panels: EngravePanelInfo[]; shapes: Record<string, LocalShapes> };
  stats: { width: number; depth: number; height: number; internalWidth: number; railLength: number };
}

export interface StripFlat {
  name: string;
  flat: CrossSection;
  /** Living-hinge slits (flat coordinates). */
  lines: V2[][];
  /** Where each wall and bend sits along the panel. */
  segments: { item: StripItem; y0: number; y1: number }[];
  pieces: { cs: CrossSection; lines: V2[][] }[];
}

export interface ShellParts {
  /** The side panel as drawn in the profile view (with every side cut-out). */
  side: CrossSection;
  /**
   * The side panels to make: one shape for both, or a left and a right one when cut-outs
   * differ, each cut into sheet-sized pieces (laser only).
   */
  panels: { which: 'both' | 'left' | 'right'; cs: CrossSection; pieces: CrossSection[] }[];
  /** Side outline without holes, used for the print body. */
  wallFlats: { wall: WallPiece; flat: CrossSection; name: string }[];
  /** Panels as cut: single walls, or walls joined by living hinges. */
  strips: StripFlat[];
  /** Where the handle (if any) ended up. */
  handle: CrossSection[];
  /** Engraving laid onto the side panels and walls (laser case only). */
  engrave: { sides: Partial<Record<'left' | 'right', CompiledPanel>>; walls: Map<WallPiece, CompiledPanel> };
}

export interface Estimates {
  /** Laser: total length of cut lines in mm. */
  cutLength?: number;
  /** Laser: share of each sheet's area used by parts (0–1). */
  sheetUse?: number[];
  /** Laser: area filled by engraving, mm², and length of score lines, mm. */
  engraveArea?: number;
  scoreLength?: number;
  /** Print: filament for every part at its quantity, in grams (PETG) and metres (1.75 mm). */
  filamentGrams?: number;
  filamentMetres?: number;
}
