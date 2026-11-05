// Writes every laser sheet of a preset as SVG (white background, for previewing):
//   npx tsx scripts/sheets.ts <preset-id> <out-dir> ['{"laser":{"joint":"finger"}}']
import { writeFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { setManifold } from '../src/geometry/manifold';
import { buildDesign } from '../src/geometry/build';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, mergeConfig } from '../src/model/config';
import { sheetToSvg } from '../src/export/laser';

setManifold(await Module());
const [id, out, overrides] = process.argv.slice(2);
const base = LAYOUT_PRESETS.find((p) => p.id === id)!.apply(structuredClone(DEFAULT_CONFIG));
const extra = overrides ? JSON.parse(overrides) : {};
const cfg = mergeConfig({ ...base, ...extra, laser: { ...base.laser, ...extra.laser } });
const d = buildDesign(cfg);
for (const w of d.warnings) console.log('!', w.text, w.fix ? `[fix: ${w.fix.label}]` : '');
if (d.tests.sheet) writeFileSync(`${out}/${id}-fit-test.svg`, sheetToSvg(d.tests.sheet).replace('<g id="cut"', '<rect width="100%" height="100%" fill="white"/><g id="cut"'));
for (const s of d.sheets) {
  console.log(s.index, s.placements.map((p) => p.part.name + (p.rotated ? '(r)' : '')).join(', '));
  writeFileSync(`${out}/${id}-${s.index}.svg`, sheetToSvg(s).replace('<g id="cut"', '<rect width="100%" height="100%" fill="white"/><g id="cut"'));
}
