import JSZip from 'jszip';
import type { Design } from '../geometry/build';
import type { MeshData } from '../geometry/manifold';
import type { CaseConfig } from '../model/config';
import { buildSteps } from '../model/guide';
import { RAILS } from '../model/specs';
import { sheetToDxf, sheetToSvg } from './laser';

export function meshToStl(mesh: MeshData, name: string): ArrayBuffer {
  const tris = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + tris * 50);
  const view = new DataView(buf);
  const header = `Eurorack case: ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, tris, true);
  const p = mesh.positions;
  let o = 84;
  for (let t = 0; t < tris; t++) {
    const a = mesh.indices[t * 3] * 3;
    const b = mesh.indices[t * 3 + 1] * 3;
    const c = mesh.indices[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const v of [nx, ny, nz]) { view.setFloat32(o, v, true); o += 4; }
    for (const i of [a, b, c]) {
      view.setFloat32(o, p[i], true);
      view.setFloat32(o + 4, p[i + 1], true);
      view.setFloat32(o + 8, p[i + 2], true);
      o += 12;
    }
    view.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function summary(cfg: CaseConfig, design: Design): string {
  const { stats } = design;
  const rows = cfg.rows.map((r, i) => `  Row ${i + 1}: ${r.format} at ${r.angle}°${r.gapBefore ? ` (${r.gapBefore} mm filler before)` : ''}`);
  const lines = [
    `Eurorack case — ${cfg.hp} HP, ${cfg.rows.length} row${cfg.rows.length > 1 ? 's' : ''}`,
    '',
    ...rows,
    '',
    `Outside: ${stats.width.toFixed(1)} wide × ${stats.depth.toFixed(1)} deep × ${stats.height.toFixed(1)} high (mm)`,
    `Internal width / rail length: ${stats.internalWidth.toFixed(2)} mm`,
    `Module depth: ${cfg.moduleDepth} mm, plus ${cfg.bottomClearance} mm below`,
    `Rails: ${RAILS[cfg.rail].label}`,
    cfg.build === 'laser'
      ? `Build: laser cut, ${cfg.laser.thickness} mm material, kerf ${cfg.laser.kerf} mm, sheet ${cfg.laser.sheetW} × ${cfg.laser.sheetH} mm`
      : `Build: 3D print, ${cfg.print.wall} mm walls, ${cfg.print.side} mm sides, bed ${cfg.print.bedX} × ${cfg.print.bedY} × ${cfg.print.bedZ} mm`,
    '',
    'Notes:',
    ...design.notes.map((n) => `  - ${n}`),
  ];
  lines.push('', 'Shopping list:', ...design.bom.map((b) => `  ${String(b.qty ?? '-').padStart(4)}  ${b.item}${b.note ? ` (${b.note})` : ''}`));
  lines.push('', 'Assembly:', ...buildSteps(cfg, design).map((s, i) => `  ${i + 1}. ${s}`));
  if (design.warnings.length) lines.push('', 'Warnings:', ...design.warnings.map((w) => `  ! ${w.text}${w.fix ? ` (suggested fix: ${w.fix.label})` : ''}`));
  return lines.join('\n') + '\n';
}

export async function exportZip(cfg: CaseConfig, design: Design): Promise<Blob> {
  const zip = new JSZip();
  zip.file('README.txt', summary(cfg, design));
  zip.file('case-config.json', JSON.stringify(cfg, null, 2));
  if (cfg.build === 'laser') {
    const sheets = design.sheets;
    const fileName = (sh: (typeof sheets)[number]) => `${sh.flip ? 'flip' : 'sheet'}-${sh.index}${sh.oversize ? '-oversize' : ''}`;
    const parts = sheets.map((sh) => `  ${fileName(sh)}: ${sh.placements.map((p) => p.part.name).join(', ')}${sh.oversize ? ' (TOO BIG FOR THE BED)' : ''}${sh.flip ? ' (flip sheet: jig + undersides)' : ''}`);
    const key = [
      'Colours (SVG) / layers (DXF), run in this order:',
      '  photos: greyscale images (SVG only), engrave as a raster image',
      '  blue fill / ENGRAVE: fill engrave' + (cfg.laser.labels ? ' (part names are blue text: engrave or skip them)' : ''),
      '  green lines / SCORE: score (a light vector pass)',
      '  red lines / CUT: cut through, holes before outlines',
      '  red lines / JIG on flip sheets: cut from scrap card or MDF as a jig; drop the parts in face down, then engrave',
    ].join('\n');
    zip.file('laser/SHEETS.txt', `Material: ${cfg.laser.thickness} mm. Kerf already compensated (${cfg.laser.kerf} mm).\n${key}\n\n${parts.join('\n')}\n`);
    for (const sh of sheets) {
      const name = fileName(sh);
      zip.file(`laser/svg/${name}.svg`, sheetToSvg(sh));
      zip.file(`laser/dxf/${name}.dxf`, sheetToDxf(sh));
    }
  }
  if (design.tests.sheet) {
    zip.file('laser/fit-test/fit-test.svg', sheetToSvg(design.tests.sheet));
    zip.file('laser/fit-test/fit-test.dxf', sheetToDxf(design.tests.sheet));
  }
  for (const p of design.tests.parts) zip.file(`print/fit-test/${slug(p.name)}.stl`, meshToStl(p.print, p.name));
  for (const p of design.solidParts) {
    const folder = p.group === 'rail' ? 'print/rails' : 'print';
    const qty = p.qty > 1 ? `-x${p.qty}` : '';
    zip.file(`${folder}/${slug(p.name)}${qty}.stl`, meshToStl(p.print, p.name));
  }
  return zip.generateAsync({ type: 'blob' });
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
