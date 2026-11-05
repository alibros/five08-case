// Importing a rack from ModularGrid. A rack page embeds its data as JSON in a script tag
// (data-mg-json="rtd"): the rack's width and rows, and each module with its width, depth, current
// draw and place. There is no public API, so this reads that page, which can change without notice.
import { newRowId, type CaseConfig, type RackModule, type RowConfig } from './config';

export interface ImportedRack {
  name: string;
  url: string;
  hp: number;
  /** Rows top to bottom, as ModularGrid lists them. */
  rows: ('3U' | '1U')[];
  /** Modules with `row` as ModularGrid numbers it (0 = top) and `col` from 0 at the left. */
  modules: (Omit<RackModule, 'rowId'> & { row: number })[];
}

/** A rack's id from a link like https://modulargrid.net/e/racks/view/1529178 (or the bare number). */
export function rackId(text: string): string | null {
  const m = /racks\/view\/(\d+)/.exec(text) ?? /^\s*(\d{3,})\s*$/.exec(text);
  return m ? m[1] : null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Reads a rack page's HTML (fetched or saved from the browser). Throws with a reason people can act on. */
export function parseRackPage(html: string, url = ''): ImportedRack {
  const m = /<script[^>]*data-mg-json=["']rtd["'][^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) {
    throw new Error(/Private rack/i.test(html)
      ? 'That rack is private. Make it public on ModularGrid (rack settings), then try again.'
      : "That isn't a ModularGrid rack page, or ModularGrid has changed how it stores racks.");
  }
  let data: { rack?: { Rack?: Record<string, unknown>; Module?: Record<string, unknown>[] } };
  try {
    data = JSON.parse(m[1]);
  } catch {
    throw new Error("Couldn't read the rack data in that page.");
  }
  const rack = data.rack?.Rack;
  if (!rack) throw new Error("Couldn't find the rack in that page.");
  if (rack.format && rack.format !== 'e') throw new Error('That rack is not Eurorack.');
  const count = Math.max(1, Math.round(num(rack.rows)));
  const oneU = new Set(((rack.rows1u as unknown[]) ?? []).map((r) => Math.round(num(r))));
  const modules = (data.rack?.Module ?? []).flatMap((mod) => {
    const at = mod.ModulesRack as Record<string, unknown> | undefined;
    // Modules parked outside the rack aren't part of it.
    if (!at || at.is_inbounds === false) return [];
    const vendor = mod.Vendor as { name?: string } | undefined;
    const depth = num(mod.depth);
    return [{
      id: String(mod.id ?? ''),
      name: String(mod.name ?? 'Module'),
      maker: String(vendor?.name ?? ''),
      hp: Math.max(1, Math.round(num(mod.te))),
      depth: depth > 0 ? depth : null,
      row: Math.round(num(at.row)) - 1,
      col: Math.max(0, Math.round(num(at.col)) - 1),
      plus12: num(mod.current_plus),
      minus12: num(mod.current_min),
      plus5: num(mod.current5v),
    }];
  }).filter((mod) => mod.row >= 0 && mod.row < count);
  return {
    name: String(rack.name ?? '') || 'ModularGrid rack',
    url,
    hp: Math.max(4, Math.round(num(rack.te))),
    rows: Array.from({ length: count }, (_, i) => (oneU.has(i + 1) ? '1U' : '3U')),
    modules,
  };
}

/** Room behind a module for its power cable's plug and bend. */
export const CABLE_ROOM = 5;

/** Depth a row needs for its modules: the deepest plus cable room, up to the next 5 mm. */
export const depthFor = (deepest: number) => Math.ceil((deepest + CABLE_ROOM) / 5) * 5;

/**
 * Sets the case up for an imported rack: its width, its rows front to back (ModularGrid lists them
 * top first, which is the back of a stepped case) keeping the angles there are, and each row deep
 * enough for its deepest module. The modules are kept, tied to their rows, for the depth checks
 * and the 3D view.
 */
export function applyRack(cfg: CaseConfig, rack: ImportedRack): CaseConfig {
  const n = rack.rows.length;
  const rows: RowConfig[] = [];
  for (let k = 0; k < n; k++) {
    const prev = cfg.rows[k] ?? null;
    const angle = prev ? prev.angle : Math.min(75, (rows[k - 1]?.angle ?? -10) + 20);
    rows.push({ id: newRowId(), format: rack.rows[n - 1 - k], angle, gapBefore: prev?.gapBefore ?? 0 });
  }
  const modules: RackModule[] = rack.modules.map(({ row, ...mod }) => ({ ...mod, rowId: rows[n - 1 - row].id }));
  const deepest = rows.map((r) => Math.max(0, ...modules.filter((m) => m.rowId === r.id).map((m) => m.depth ?? 0)));
  const overall = Math.max(...deepest);
  const moduleDepth = overall > 0 ? Math.max(20, depthFor(overall)) : cfg.moduleDepth;
  // Rows that need clearly less than the deepest get their own depth, so the case can step in.
  rows.forEach((r, k) => {
    const need = deepest[k] > 0 ? depthFor(deepest[k]) : 0;
    if (need && need <= moduleDepth - 10) r.depth = Math.max(20, need);
  });
  return { ...cfg, hp: rack.hp, rows, moduleDepth, rack: { name: rack.name, url: rack.url, modules } };
}

/** Total current draw of the modules, in mA. */
export function rackPower(modules: RackModule[]) {
  return modules.reduce((a, m) => ({ plus12: a.plus12 + m.plus12, minus12: a.minus12 + m.minus12, plus5: a.plus5 + m.plus5 }), { plus12: 0, minus12: 0, plus5: 0 });
}
