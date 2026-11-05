// Colours and finishes: what the case is made to look like, per kind of material. A colour is a
// swatch id from the palette for the current material, or a custom '#rrggbb'.
import { LASER_MATERIALS, type MaterialLook } from './specs';
import type { CaseConfig } from './config';

/** Which palette applies: wood finishes (plywood, MDF), acrylic sheet colours or filament colours. */
export type ColourKind = 'wood' | 'acrylic' | 'print';

export interface Swatch {
  id: string;
  label: string;
  hex: string;
  /** Wood: keep the material's own colour and grain. */
  natural?: boolean;
  /** Wood: a stain keeps the grain and the scorched edges; paint covers both. */
  finish?: 'stain' | 'paint';
  /** Acrylic: below 1 for see-through sheet. */
  opacity?: number;
  /** Acrylic: frosted (matt) rather than gloss. */
  frosted?: boolean;
  /** Acrylic: fluorescent sheet, whose cut edges glow. */
  glow?: boolean;
}

export const WOOD_FINISHES: Swatch[] = [
  { id: 'natural', label: 'Natural', hex: '#d9b58f', natural: true },
  { id: 'oak', label: 'Oak stain', hex: '#b98a55', finish: 'stain' },
  { id: 'walnut', label: 'Walnut stain', hex: '#7a5234', finish: 'stain' },
  { id: 'ebony', label: 'Ebony stain', hex: '#3b2a20', finish: 'stain' },
  { id: 'black', label: 'Black paint', hex: '#1e1d1c', finish: 'paint' },
  { id: 'white', label: 'White paint', hex: '#eeece6', finish: 'paint' },
  { id: 'grey', label: 'Grey paint', hex: '#7d8085', finish: 'paint' },
  { id: 'red', label: 'Red paint', hex: '#b8322b', finish: 'paint' },
  { id: 'blue', label: 'Blue paint', hex: '#2c5a9e', finish: 'paint' },
  { id: 'green', label: 'Green paint', hex: '#3f7a52', finish: 'paint' },
];

// Common cast-acrylic colours; the see-through ones are tinted towards their colour.
export const ACRYLIC_COLOURS: Swatch[] = [
  { id: 'black', label: 'Black', hex: '#0f0f12' },
  { id: 'white', label: 'White', hex: '#f3f2ee' },
  { id: 'clear', label: 'Clear', hex: '#eaf6f5', opacity: 0.2 },
  { id: 'frosted', label: 'Frosted', hex: '#eef2f2', opacity: 0.6, frosted: true },
  { id: 'smoke', label: 'Smoke', hex: '#33323a', opacity: 0.62 },
  { id: 'red', label: 'Red', hex: '#c11f2a' },
  { id: 'orange', label: 'Orange', hex: '#ec6417' },
  { id: 'yellow', label: 'Yellow', hex: '#f3c21a' },
  { id: 'green', label: 'Green', hex: '#1d8f47' },
  { id: 'blue', label: 'Blue', hex: '#1b5cc2' },
  { id: 'purple', label: 'Purple', hex: '#5f35a8' },
  { id: 'fluoro-orange', label: 'Fluorescent orange', hex: '#ff6a1f', opacity: 0.78, glow: true },
  { id: 'fluoro-green', label: 'Fluorescent green', hex: '#a6e82a', opacity: 0.78, glow: true },
  { id: 'fluoro-pink', label: 'Fluorescent pink', hex: '#ff3d97', opacity: 0.78, glow: true },
];

export const FILAMENT_COLOURS: Swatch[] = [
  { id: 'grey', label: 'Grey', hex: '#9a9da2' },
  { id: 'black', label: 'Black', hex: '#1d1d20' },
  { id: 'white', label: 'White', hex: '#f0efea' },
  { id: 'silver', label: 'Silver', hex: '#c3c6cb' },
  { id: 'red', label: 'Red', hex: '#c4262e' },
  { id: 'orange', label: 'Orange', hex: '#ef7a1f' },
  { id: 'yellow', label: 'Yellow', hex: '#f4c400' },
  { id: 'green', label: 'Green', hex: '#2f9e4f' },
  { id: 'blue', label: 'Blue', hex: '#2163c4' },
  { id: 'purple', label: 'Purple', hex: '#6b3fb3' },
];

export const PALETTES: Record<ColourKind, Swatch[]> = { wood: WOOD_FINISHES, acrylic: ACRYLIC_COLOURS, print: FILAMENT_COLOURS };

/** The sheet material's look: listed materials know their own, a custom one uses the setting. */
export function materialLook(cfg: CaseConfig): MaterialLook {
  const m = LASER_MATERIALS.find((x) => x.id === cfg.laser.material);
  return !m || m.id === 'custom' ? cfg.laser.look : m.look;
}

export function colourKind(cfg: CaseConfig): ColourKind {
  if (cfg.build === 'print') return 'print';
  return materialLook(cfg) === 'acrylic' ? 'acrylic' : 'wood';
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A swatch id or custom hex, read against a palette (null if it isn't valid there). */
export function readSwatch(kind: ColourKind, value: string | undefined): Swatch | null {
  if (!value) return null;
  if (HEX.test(value)) {
    return { id: value.toLowerCase(), label: 'Custom colour', hex: value.toLowerCase(), finish: kind === 'wood' ? 'paint' : undefined };
  }
  return PALETTES[kind].find((s) => s.id === value) ?? null;
}

/** The whole-case colour for the current material. */
export function baseSwatch(cfg: CaseConfig): Swatch {
  const kind = colourKind(cfg);
  return readSwatch(kind, cfg.colour[kind]) ?? PALETTES[kind][0];
}

/**
 * The colour of one panel: its own if it has been painted (and the colour exists for this
 * material, so a painted "red" carries from acrylic to print), otherwise the case colour.
 */
export function swatchOf(cfg: CaseConfig, paint: string | undefined): Swatch {
  // Printed rails are filament whatever the case is made of.
  const kind = paint === RAILS_PAINT ? 'print' : colourKind(cfg);
  const own = paint ? readSwatch(kind, cfg.colour.panels[paint]) : null;
  return own ?? readSwatch(kind, cfg.colour[kind]) ?? PALETTES[kind][0];
}

/** Paint name for the printed rails. */
export const RAILS_PAINT = 'rails';

/** What a swatch is called on the shopping list, e.g. "clear acrylic" or "black filament". */
export function swatchName(kind: ColourKind, s: Swatch): string {
  const name = s.label.toLowerCase();
  return kind === 'acrylic' ? `${name} acrylic` : kind === 'print' ? `${name} filament` : name;
}

/** Paints one panel; painting it the case colour clears it. */
export function paintPanel(cfg: CaseConfig, paint: string, value: string): CaseConfig {
  const panels = { ...cfg.colour.panels };
  if (value === cfg.colour[paint === RAILS_PAINT ? 'print' : colourKind(cfg)]) delete panels[paint];
  else panels[paint] = value;
  return { ...cfg, colour: { ...cfg.colour, panels } };
}

/** A panel name for people: "Left side panel", "Lid front wall", "Case body 3". */
export function paintLabel(paint: string): string {
  if (paint === RAILS_PAINT) return 'Rails';
  const [group, part] = paint.split(':');
  const lid = group === 'lid';
  const body = /^body-(\d+)$/.exec(part);
  const name = part === 'side-left' ? 'Left side panel' : part === 'side-right' ? 'Right side panel'
    : body ? `${lid ? 'Lid' : 'Case'} body ${Number(body[1]) + 1}` : part;
  return lid && !body ? `Lid ${name.charAt(0).toLowerCase()}${name.slice(1)}` : name;
}
