import type { CSSProperties } from 'react';
import type { Design } from '../geometry/build';
import type { CaseConfig } from '../model/config';
import { partLook } from './viewerLook';
import { wallSection } from '../geometry/profile';
import { add, bounds, frameRect, mul, sub, type V2 } from '../geometry/vec';

const path = (polys: V2[][]) => polys.map((p) => `M${p.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join('L')}Z`).join('');

/** Side view of the case: side panel, walls, rails, module space and dimensions. */
/** Colours of the left side panel (natural plywood keeps the stylesheet's own wood tones). */
function lookVars(cfg: CaseConfig): CSSProperties | undefined {
  const l = partLook(cfg, cfg.build === 'print' ? 'case:body-0' : 'case:side-left');
  if (l.ownShade) return undefined;
  return { '--pf-fill': l.face, '--pf-fill-2': l.shades[1], '--pf-edge': l.line, '--pf-wall': l.edge, '--pf-opacity': Math.max(l.opacity, 0.45) } as CSSProperties;
}

export function ProfileView({ design, cfg }: { design: Design; cfg: CaseConfig }) {
  const { profile, sides } = design;
  const all = [...sides.case.flat(), ...(sides.lid?.flat() ?? [])];
  const b = bounds(all);
  const pad = 40;
  const vb = `${b.minX - pad} ${-b.maxY - pad} ${b.w + pad * 2} ${b.h + pad * 2}`;
  const walls = [...profile.case.walls, ...(profile.lid?.walls ?? [])];
  return (
    <div className="profile" style={lookVars(cfg)}>
      <svg viewBox={vb} preserveAspectRatio="xMidYMid meet">
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="pf-hatch" />
          </pattern>
        </defs>
        <path d={path(sides.case)} className="pf-side" fillRule="evenodd" />
        {sides.lid && <path d={path(sides.lid)} className="pf-side lid" fillRule="evenodd" />}
        {profile.rows.map((r) => (
          <g key={r.index}>
            <path d={path([r.moduleBox])} fill="url(#hatch)" className="pf-module" />
            <path
              d={path([frameRect(r.start, r.dir, r.inward, (r.format.pitch - r.format.panelHeight) / 2, (r.format.pitch + r.format.panelHeight) / 2, -2, 0)])}
              className="pf-plate"
            />
            {r.rails.map((x, k) => <path key={k} d={path([x.section])} className="pf-rail" />)}
            {r.rails.flatMap((x, k) => x.holes.map((h, j) => (
              <circle key={`h${k}-${j}`} cx={h.c[0]} cy={-h.c[1]} r={h.d / 2} className="pf-hole">
                <title>Rail screw Ø{h.d} mm</title>
              </circle>
            )))}
            <text
              x={(r.start[0] + r.end[0]) / 2 + r.inward[0] * 30}
              y={-((r.start[1] + r.end[1]) / 2 + r.inward[1] * 30)}
              className="pf-label"
              textAnchor="middle"
            >
              {r.index + 1}: {r.format.id} · {r.angle}°
            </text>
          </g>
        ))}
        {walls.map((w, i) => <path key={i} d={path([wallSection(w)])} className="pf-wall" />)}
        {profile.rows.map((r) => {
          const a = add(r.start, mul(r.dir, r.format.pitch * 0.86));
          return <DimLine key={`d${r.index}`} a={a} b={add(a, mul(r.inward, r.depth))} label={`${r.depth} deep`} />;
        })}
        {(() => {
          // Space between the deepest module and the floor.
          const lowest = profile.rows.flatMap((r) => r.moduleBox).reduce((p, q) => (q[1] < p[1] ? q : p));
          const gap = lowest[1] - profile.floorY;
          return gap > 4 ? <DimLine a={lowest} b={[lowest[0], profile.floorY]} label={`${gap.toFixed(0)} below`} /> : null;
        })()}
        {profile.power.map((p, i) => <path key={`p${i}`} d={path([p.box])} className={p.kind === 'psu' ? 'pf-psu' : 'pf-bus'} />)}
        <Dim a={[b.minX, b.minY]} b={[b.maxX, b.minY]} offset={-22} label={`${b.w.toFixed(1)} mm`} />
        <Dim a={[b.maxX, b.minY]} b={[b.maxX, b.maxY]} offset={22} label={`${b.h.toFixed(1)} mm`} vertical />
      </svg>
      <div className="pf-legend">
        <span><i className="sw side" />Side panel</span>
        <span><i className="sw wall" />Walls</span>
        <span><i className="sw rail" />Rails</span>
        <span><i className="sw module" />Module space</span>
        {profile.psuBox && <span><i className="sw psu" />PSU</span>}
        {profile.power.some((p) => p.kind === 'bus') && <span><i className="sw bus" />Bus board</span>}
      </div>
    </div>
  );
}

/** A dimension between two points, label along the line and kept upright. */
function DimLine({ a, b, label }: { a: V2; b: V2; label: string }) {
  const d = sub(b, a);
  const len = Math.hypot(d[0], d[1]);
  if (len < 1) return null;
  const n: V2 = [-d[1] / len * 3, d[0] / len * 3];
  const mid = mul(add(a, b), 0.5);
  let angle = (-Math.atan2(d[1], d[0]) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return (
    <g className="pf-dim inner">
      <line x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} />
      <line x1={a[0] - n[0]} y1={-(a[1] - n[1])} x2={a[0] + n[0]} y2={-(a[1] + n[1])} />
      <line x1={b[0] - n[0]} y1={-(b[1] - n[1])} x2={b[0] + n[0]} y2={-(b[1] + n[1])} />
      <text x={mid[0]} y={-mid[1]} dy={-3} textAnchor="middle" transform={`rotate(${angle} ${mid[0]} ${-mid[1]})`}>{label}</text>
    </g>
  );
}

function Dim({ a, b, offset, label, vertical }: { a: V2; b: V2; offset: number; label: string; vertical?: boolean }) {
  const [x1, y1, x2, y2] = vertical ? [a[0] + offset, a[1], b[0] + offset, b[1]] : [a[0], a[1] + offset, b[0], b[1] + offset];
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g className="pf-dim">
      <line x1={x1} y1={-y1} x2={x2} y2={-y2} />
      <line x1={x1 - (vertical ? 4 : 0)} y1={-y1 - (vertical ? 0 : 4)} x2={x1 + (vertical ? 4 : 0)} y2={-y1 + (vertical ? 0 : 4)} />
      <line x1={x2 - (vertical ? 4 : 0)} y1={-y2 - (vertical ? 0 : 4)} x2={x2 + (vertical ? 4 : 0)} y2={-y2 + (vertical ? 0 : 4)} />
      <text x={mx} y={-my} dy={vertical ? 0 : offset < 0 ? 12 : -5} dx={vertical ? 6 : 0} textAnchor={vertical ? 'start' : 'middle'}
        transform={vertical ? `rotate(-90 ${mx} ${-my})` : undefined}>
        {label}
      </text>
    </g>
  );
}
