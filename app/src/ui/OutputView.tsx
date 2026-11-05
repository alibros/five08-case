import { useMemo, useState } from 'react';
import { download, meshToStl } from '../export/files';
import { sheetToDxf, sheetToSvg, type Placement, type Sheet } from '../export/laser';
import { packPlates, plateMesh, type Plate } from '../export/plates';
import type { Design, SolidPart } from '../geometry/build';
import type { CaseConfig } from '../model/config';
import { partLook } from './viewerLook';


const pct = (v: number) => `${Math.round(v * 100)}%`;
const metres = (mm: number) => `${(mm / 1000).toFixed(1)} m`;

export function SheetsView({ cfg, design }: { cfg: CaseConfig; design: Design }) {
  const { sheets, estimates } = design;
  const parts = design.flatParts.reduce((a, p) => a + p.qty, 0);
  const cutSheets = sheets.filter((sh) => !sh.flip).length;
  const flips = sheets.length - cutSheets;
  const engraved = estimates.engraveArea || estimates.scoreLength;
  const use = estimates.sheetUse ?? [];
  const avg = use.length ? use.reduce((a, b) => a + b, 0) / use.length : 0;
  const [hovered, setHovered] = useState<string | null>(null);
  // Each part in its own colour; natural plywood in a few wood shades so neighbours stand apart.
  const fill = (p: Placement, i: number) => {
    const look = partLook(cfg, p.part.paints[p.copy] ?? p.part.paints[0]);
    return look.ownShade ? look.shades[i % look.shades.length] : look.face;
  };
  return (
    <div className="output">
      <div className="output-head">
        <p className="output-sum">
          <b>{parts}</b> parts on <b>{cutSheets}</b> sheet{cutSheets === 1 ? '' : 's'} of {cfg.laser.sheetW} × {cfg.laser.sheetH} mm ·{' '}
          {pct(avg)} of the material used · {metres(estimates.cutLength ?? 0)} of cutting
          {engraved ? <> · {Math.round((estimates.engraveArea ?? 0) / 100)} cm² engraved{estimates.scoreLength ? `, ${metres(estimates.scoreLength)} scored` : ''}</> : null}
          {flips ? <> · <b>{flips}</b> flip sheet{flips > 1 ? 's' : ''} for engraving undersides</> : null}.{' '}
          <span className="muted">Kerf ({cfg.laser.kerf} mm) is already allowed for.</span>
        </p>
      </div>
      <div className="sheets">
        {design.tests.sheet && (
          <SheetCard
            sheet={design.tests.sheet}
            title="Fit test"
            note="Cut this first. The snuggest slot gives your thickness, the snug plug gives your kerf."
            file="fit-test"
            className="fit-test"
            fill={fill}
          />
        )}
        {sheets.map((sh, i) => (
          <SheetCard key={sh.index} sheet={sh} title={`${sh.flip ? 'Flip sheet' : 'Sheet'} ${sh.index}${sh.colour ? ` · ${sh.colour}` : ''}`} use={sh.flip ? undefined : use[i]}
            file={`${sh.flip ? 'flip' : 'sheet'}-${sh.index}${sh.colour ? `-${sh.colour.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}`}
            hovered={hovered} onHover={setHovered} fill={fill} className={sh.flip ? 'flip' : ''}
            note={sh.flip
              ? `Cut the red jig from scrap, drop these parts in face down, then engrave: ${sh.placements.map((p) => p.part.name).join(', ')}`
              : sh.placements.map((p) => p.part.name).join(', ')} />
        ))}
      </div>
    </div>
  );
}

function SheetCard({ sheet, title, note, file, use, className = '', hovered = null, onHover, fill }: {
  sheet: Sheet; title: string; note: string; file: string; use?: number; className?: string;
  /** Colour of each placed part. */
  fill: (p: Placement, i: number) => string;
  /** Name of the part under the pointer, highlighted on every sheet. */
  hovered?: string | null;
  onHover?: (name: string | null) => void;
}) {
  const H = sheet.height;
  // The fit test is tiny: frame just the parts rather than the whole bed.
  const crop = className === 'fit-test';
  const xs = sheet.placements.flatMap((p) => p.contours.flat().map((q) => q[0]));
  const ys = sheet.placements.flatMap((p) => p.contours.flat().map((q) => q[1]));
  const vb = crop
    ? `${Math.min(...xs) - 4} ${H - Math.max(...ys) - 4} ${Math.max(...xs) - Math.min(...xs) + 8} ${Math.max(...ys) - Math.min(...ys) + 8}`
    : `0 0 ${sheet.width} ${sheet.height}`;
  return (
    <figure className={`sheet ${sheet.oversize ? 'oversize' : ''} ${className}`}>
      <svg viewBox={vb}>
        {!crop && <rect x={0} y={0} width={sheet.width} height={sheet.height} className="sheet-bg" />}
        {sheet.placements.map((p, i) => (
          <g key={i}>
            <path
              d={p.contours.map((poly) => `M${poly.map(([x, y]) => `${x.toFixed(2)},${(H - y).toFixed(2)}`).join('L')}Z`).join('')}
              fill={hovered === p.part.name ? '#ffb547' : fill(p, i)}
              fillRule="evenodd"
              className="sheet-part"
              onMouseEnter={() => onHover?.(p.part.name)}
              onMouseLeave={() => onHover?.(null)}
            >
              <title>{p.part.name}</title>
            </path>
            {p.art && <SheetArt art={p.art} H={H} id={`${sheet.index}-${i}`} />}
            {p.lines.length > 0 && (
              <path d={p.lines.map((l) => `M${l.map(([x, y]) => `${x.toFixed(2)},${(H - y).toFixed(2)}`).join('L')}`).join('')} className="sheet-slit" />
            )}
            {p.texts.map((tx, k) => (
              <text
                key={k}
                x={tx.at[0]}
                y={H - tx.at[1]}
                fontSize={tx.size}
                className="sheet-label"
                textAnchor="middle"
                dominantBaseline="central"
                transform={tx.angle ? `rotate(${-tx.angle} ${tx.at[0]} ${H - tx.at[1]})` : undefined}
              >
                {tx.text}
              </text>
            ))}
          </g>
        ))}
      </svg>
      <figcaption>
        <span>
          {title}
          {use !== undefined && <span className="muted"> · {pct(use)} used</span>}
          {sheet.oversize && <strong className="warn-text"> · too big for the bed</strong>}
          <small>{hovered && sheet.placements.some((p) => p.part.name === hovered) ? <b className="hover-name">{hovered}</b> : note}</small>
        </span>
        <span className="dl">
          <button className="chip" onClick={() => download(new Blob([sheetToSvg(sheet)], { type: 'image/svg+xml' }), `${file}.svg`)}>SVG</button>
          <button className="chip" onClick={() => download(new Blob([sheetToDxf(sheet)], { type: 'application/dxf' }), `${file}.dxf`)}>DXF</button>
        </span>
      </figcaption>
    </figure>
  );
}

/** Engraving on a placed part: photos, filled areas and score lines, in the burn colour. */
function SheetArt({ art, H, id }: { art: NonNullable<Placement['art']>; H: number; id: string }) {
  const pt = ([x, y]: [number, number]) => `${x.toFixed(2)},${(H - y).toFixed(2)}`;
  return (
    <g pointerEvents="none">
      {art.images.map((im, k) => {
        const m = [im.m[0], -im.m[1], im.m[2], -im.m[3], im.m[4], H - im.m[5]];
        return (
          <g key={k}>
            <clipPath id={`clip-${id}-${k}`}><path d={im.clip.map((c) => `M${c.map(pt).join('L')}Z`).join('')} clipRule="evenodd" /></clipPath>
            <g clipPath={`url(#clip-${id}-${k})`}>
              <image href={im.href} x={0} y={0} width={1} height={1} preserveAspectRatio="none" transform={`matrix(${m.join(' ')})`}
                style={{ mixBlendMode: 'multiply', filter: im.invert ? 'invert(1)' : undefined }} opacity={0.85} />
            </g>
          </g>
        );
      })}
      {art.fill.length > 0 && <path d={art.fill.map((c) => `M${c.map(pt).join('L')}Z`).join('')} fillRule="evenodd" className="sheet-engrave" />}
      {art.lines.length > 0 && <path d={art.lines.map((c) => `M${c.map(pt).join('L')}`).join('')} className="sheet-score" />}
    </g>
  );
}

function PartsTable({ parts }: { parts: SolidPart[] }) {
  return (
    <table className="parts">
      <thead>
        <tr><th>Part</th><th>Qty</th><th>Size (mm)</th><th>Fits</th><th /></tr>
      </thead>
      <tbody>
        {parts.map((p) => (
          <tr key={p.id}>
            <td>{p.name}</td>
            <td>{p.qty}</td>
            <td>{p.size.map((v) => v.toFixed(0)).join(' × ')}</td>
            <td>{p.fits ? '✓' : <span className="warn-text">no</span>}</td>
            <td>
              <button className="chip" onClick={() => download(new Blob([meshToStl(p.print, p.name)], { type: 'model/stl' }), `${p.id}.stl`)}>STL</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The printed parts laid out on build plates, one card per plate: how many plates the build takes,
 * what goes on each, and an STL of each whole plate.
 */
function Plates({ cfg, parts }: { cfg: CaseConfig; parts: SolidPart[] }) {
  const plates = useMemo(() => packPlates(parts, cfg.print.bedX, cfg.print.bedY), [parts, cfg.print.bedX, cfg.print.bedY]);
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <div className="sheets plates">
      {plates.map((pl) => <PlateCard key={pl.index} cfg={cfg} plate={pl} hovered={hovered} onHover={setHovered} />)}
    </div>
  );
}

function PlateCard({ cfg, plate, hovered, onHover }: { cfg: CaseConfig; plate: Plate; hovered: string | null; onHover: (n: string | null) => void }) {
  const H = plate.height;
  const names = new Map<string, number>();
  for (const it of plate.items) names.set(it.part.name, (names.get(it.part.name) ?? 0) + 1);
  const list = [...names].map(([n, k]) => (k > 1 ? `${n} × ${k}` : n)).join(', ');
  const xs = plate.items.flatMap((it) => it.outline.map((p) => p[0]));
  const ys = plate.items.flatMap((it) => it.outline.map((p) => p[1]));
  // An oversize part shows whole, the plate drawn under it.
  const vb = plate.oversize
    ? `${Math.min(0, ...xs) - 4} ${H - Math.max(H, ...ys) - 4} ${Math.max(plate.width, ...xs) - Math.min(0, ...xs) + 8} ${Math.max(H, ...ys) - Math.min(0, ...ys) + 8}`
    : `0 0 ${plate.width} ${H}`;
  const tallest = Math.max(...plate.items.map((it) => it.part.size[2]));
  return (
    <figure className={`sheet ${plate.oversize ? 'oversize' : ''}`}>
      <svg viewBox={vb}>
        <rect x={0} y={0} width={plate.width} height={plate.height} className="sheet-bg plate-bg" />
        {plate.items.map((it, i) => {
          const look = partLook(cfg, it.part.paint ?? '');
          return (
            <path key={i}
              d={`M${it.outline.map(([x, y]) => `${x.toFixed(2)},${(H - y).toFixed(2)}`).join('L')}Z`}
              fill={hovered === it.part.name ? '#ffb547' : look.shades[i % look.shades.length]}
              className="sheet-part plate-part"
              onMouseEnter={() => onHover(it.part.name)}
              onMouseLeave={() => onHover(null)}
            >
              <title>{it.part.name}</title>
            </path>
          );
        })}
      </svg>
      <figcaption>
        <span>
          Plate {plate.index}
          <span className="muted"> · {plate.items.length} part{plate.items.length === 1 ? '' : 's'} · {tallest.toFixed(0)} mm tall</span>
          {plate.oversize && <strong className="warn-text"> · too big for the bed</strong>}
          <small>{hovered && names.has(hovered) ? <b className="hover-name">{hovered}</b> : list}</small>
        </span>
        <span className="dl">
          <button className="chip" title="Every part on this plate in place, as one STL"
            onClick={() => download(new Blob([meshToStl(plateMesh(plate), `Plate ${plate.index}`)], { type: 'model/stl' }), `plate-${plate.index}.stl`)}>STL</button>
        </span>
      </figcaption>
    </figure>
  );
}

export function PrintPartsView({ cfg, design }: { cfg: CaseConfig; design: Design }) {
  const { estimates, tests } = design;
  const plates = useMemo(() => packPlates(design.solidParts, cfg.print.bedX, cfg.print.bedY).length, [design.solidParts, cfg.print.bedX, cfg.print.bedY]);
  const copies = design.solidParts.reduce((a, p) => a + p.qty, 0);
  return (
    <div className="output">
      <p className="output-sum">
        <b>{copies}</b> parts on <b>{plates}</b> plate{plates === 1 ? '' : 's'} of {cfg.print.bedX} × {cfg.print.bedY} mm ·
        about <b>{Math.round(estimates.filamentGrams ?? 0)} g</b> of filament ({Math.round(estimates.filamentMetres ?? 0)} m of 1.75 mm).
      </p>
      <h3 className="output-h">Build plates <span className="muted">each part already oriented; download a whole plate or the parts one by one</span></h3>
      <Plates cfg={cfg} parts={design.solidParts} />
      <h3 className="output-h">Parts</h3>
      {tests.parts.length > 0 && (
        <>
          <h3 className="output-h">Fit tests <span className="muted">print these first</span></h3>
          <PartsTable parts={tests.parts} />
          <h3 className="output-h">Case</h3>
        </>
      )}
      <PartsTable parts={design.solidParts} />
    </div>
  );
}

export function RailPartsNote({ cfg, design }: { cfg: CaseConfig; design: Design }) {
  const rails = design.solidParts.filter((p) => p.group === 'rail');
  if (!rails.length) return null;
  return (
    <div className="output">
      <h3 className="output-h">Printed rails <span className="muted">STL files, downloaded with the laser files</span></h3>
      <Plates cfg={cfg} parts={rails} />
      <PartsTable parts={[...design.tests.parts, ...rails]} />
    </div>
  );
}
