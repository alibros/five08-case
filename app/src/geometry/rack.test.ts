import Module from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPatch, DEFAULT_CONFIG, mergeConfig } from '../model/config';
import { applyRack, depthFor, parseRackPage, rackId } from '../model/modulargrid';
import { buildDesign } from './build';
import { setManifold } from './manifold';

beforeAll(async () => {
  setManifold(await Module());
});

/** A rack page shaped like ModularGrid's: the rack data sits in a JSON script tag. */
function page(rack: Record<string, unknown>, modules: Record<string, unknown>[]) {
  const rtd = { rack: { Rack: { id: '1', name: 'Test rack', format: 'e', rows1u: [], ...rack }, Module: modules } };
  return `<!DOCTYPE html><html><head><title>Test rack · Eurorack on ModularGrid</title></head><body>
    <script type="application/json" data-mg-json="rtd">${JSON.stringify(rtd)}</script></body></html>`;
}
const mod = (id: string, name: string, te: number, depth: number | null, row: number, col: number, extra: Record<string, unknown> = {}) => ({
  id, name, te: String(te), depth: depth === null ? null : String(depth), current_plus: '50', current_min: '20', current5v: '0',
  Vendor: { name: 'Maker' }, ModulesRack: { row: String(row), col: String(col), is_inbounds: true }, ...extra,
});

// Top row 1U, then two 3U rows; the deepest module (60 mm) is in the bottom row.
const html = page({ rows: '3', te: '104', rows1u: ['1'] }, [
  mod('10', 'Tile', 4, 30, 1, 1),
  mod('11', 'Oscillator', 12, 25, 2, 1),
  mod('12', 'Filter', 8, null, 2, 13),
  mod('13', 'Deep one', 20, 60, 3, 5),
  mod('14', 'Parked', 6, 20, 3, 1, { ModulesRack: { row: '3', col: '200', is_inbounds: false } }),
]);

describe('ModularGrid import', () => {
  it('finds the rack id in a link or on its own', () => {
    expect(rackId('https://www.modulargrid.net/e/racks/view/1529178')).toBe('1529178');
    expect(rackId(' 1529178 ')).toBe('1529178');
    expect(rackId('https://modulargrid.net/e/modules/view/123')).toBeNull();
  });

  it('reads the width, the rows top to bottom and the modules in the rack', () => {
    const rack = parseRackPage(html, 'https://modulargrid.net/e/racks/view/1');
    expect(rack.hp).toBe(104);
    expect(rack.rows).toEqual(['1U', '3U', '3U']);
    expect(rack.modules.map((m) => m.name)).toEqual(['Tile', 'Oscillator', 'Filter', 'Deep one']);
    expect(rack.modules[2].depth).toBeNull();
    expect(rack.modules[3]).toMatchObject({ row: 2, col: 4, hp: 20, depth: 60, maker: 'Maker', plus12: 50 });
  });

  it('explains what to do with a private rack or the wrong page', () => {
    expect(() => parseRackPage('<title>Private rack on ModularGrid</title>')).toThrow(/private/);
    expect(() => parseRackPage('<html>hello</html>')).toThrow(/isn't a ModularGrid rack page/);
    expect(() => parseRackPage(page({ rows: '1', te: '84', format: 'b' }, []))).toThrow(/not Eurorack/);
  });

  it('sets up the case front to back, deep enough for each row', () => {
    const cfg = applyRack(DEFAULT_CONFIG, parseRackPage(html));
    expect(cfg.hp).toBe(104);
    // ModularGrid's top row is the back of the case.
    expect(cfg.rows.map((r) => r.format)).toEqual(['3U', '3U', '1U']);
    expect(cfg.moduleDepth).toBe(depthFor(60));
    // Rows that need clearly less get their own depth so the case can step in.
    expect(cfg.rows[0].depth).toBeUndefined();
    expect(cfg.rows[1].depth).toBe(depthFor(25));
    expect(cfg.rows[2].depth).toBe(depthFor(30));
    // Existing angles are kept; the extra row continues the steps.
    expect(cfg.rows.slice(0, 2).map((r) => r.angle)).toEqual(DEFAULT_CONFIG.rows.map((r) => r.angle));
    expect(cfg.rows[2].angle).toBeGreaterThan(cfg.rows[1].angle);
    const deep = cfg.rack!.modules.find((m) => m.name === 'Deep one')!;
    expect(deep.rowId).toBe(cfg.rows[0].id);
    // It survives a save and load.
    expect(mergeConfig(JSON.parse(JSON.stringify(cfg))).rack?.modules).toHaveLength(4);
  });

  it('builds cleanly once imported, and draws each module with its depth', () => {
    const cfg = applyRack(DEFAULT_CONFIG, parseRackPage(html));
    const d = buildDesign(cfg);
    expect(d.warnings.filter((w) => w.key.startsWith('rack:'))).toEqual([]);
    const bodies = d.preview.filter((p) => p.id.startsWith('modbody-'));
    expect(bodies.map((b) => b.name).sort()).toEqual(['Maker Deep one · 20 HP · 60 mm deep', 'Maker Oscillator · 12 HP · 25 mm deep', 'Maker Tile · 4 HP · 30 mm deep']);
    expect(d.notes.some((n) => /4 modules drawing \+12 V 200 mA, −12 V 80 mA/.test(n))).toBe(true);
  });

  it('warns about a module deeper than its row, with a fix that clears it', () => {
    const cfg = { ...applyRack(DEFAULT_CONFIG, parseRackPage(html)), moduleDepth: 40 };
    const w = buildDesign(cfg).warnings.find((x) => x.key.startsWith('rack:depth'))!;
    expect(w.text).toMatch(/Maker Deep one in row 1 is deeper than the row allows: it is 60 mm deep/);
    expect(w.fix?.label).toBe(`Make row 1 ${depthFor(60)} mm deep`);
    expect(buildDesign(applyPatch(cfg, w.fix!.patch)).warnings.some((x) => x.key.startsWith('rack:depth'))).toBe(false);
  });

  it('warns when the case gets narrower than the modules, and notes modules left without a row', () => {
    const cfg = applyRack(DEFAULT_CONFIG, parseRackPage(html));
    const narrow = buildDesign({ ...cfg, hp: 20 });
    const w = narrow.warnings.find((x) => x.key === 'rack:width')!;
    expect(w.fix?.label).toBe('Widen the case to 24 HP');
    const fewer = buildDesign({ ...cfg, rows: cfg.rows.slice(0, 2) });
    expect(fewer.notes.some((n) => /1 imported module was on a row that has since been removed/.test(n))).toBe(true);
  });
});
