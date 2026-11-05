// Builds a few configurations in Node and prints part counts, warnings and timings.
import Module from 'manifold-3d';
import { setManifold } from '../src/geometry/manifold';
import { buildDesign } from '../src/geometry/build';
import { DEFAULT_CONFIG, LAYOUT_PRESETS, type CaseConfig } from '../src/model/config';

const m = await Module();
setManifold(m);

const variants: [string, CaseConfig][] = LAYOUT_PRESETS.map((p) => [p.id, p.apply(structuredClone(DEFAULT_CONFIG))]);
variants.push(['lid+handles', { ...variants[3][1], lid: { ...DEFAULT_CONFIG.lid, enabled: true }, handles: { ...DEFAULT_CONFIG.handles, style: 'cutout', placement: 'lid' } }]);
variants.push(['vents', { ...variants[3][1], vents: true }]);
variants.push(['psu', { ...variants[3][1], psu: { enabled: true, preset: 'meanwell', w: 125, d: 50, h: 32 } }]);
for (const [name, c] of [...variants]) variants.push([`${name}/print`, { ...c, build: 'print', rail: 'printed' }]);

for (const [name, cfg] of variants) {
  const t0 = performance.now();
  const d = buildDesign(cfg);
  const t1 = performance.now();
  let extra = '';
  if (cfg.build === 'laser') {
    const sheets = d.sheets;
    extra = `sheets=${sheets.length} (${sheets.filter((s) => s.oversize).length} oversize)`;
  } else {
    extra = d.solidParts.map((p) => `${p.name}[${p.size.map((v) => v.toFixed(0)).join('x')}${p.fits ? '' : ' !'}]`).join(', ');
  }
  console.log(`${name.padEnd(22)} ${(t1 - t0).toFixed(0).padStart(5)}ms  ${d.stats.width.toFixed(0)}x${d.stats.depth.toFixed(0)}x${d.stats.height.toFixed(0)}  flat=${d.flatParts.length} solid=${d.solidParts.length} ${extra}`);
  for (const w of d.warnings) console.log('    !', w.text, w.fix ? `[fix: ${w.fix.label}]` : '');
}
