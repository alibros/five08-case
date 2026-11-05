import { useMemo } from 'react';
import { computeProfile } from '../geometry/profile';
import { applyShape, SHAPES, type CaseConfig } from '../model/config';
import { bounds, type V2 } from '../geometry/vec';

const pathOf = (pts: V2[]) => `M${pts.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join('L')}Z`;

/**
 * The case shapes as small side-profile pictures of this case's own rows. Picking one changes only
 * the row angles, keeping the width, the rows and an imported rack.
 */
export function PresetCards({ cfg, set }: { cfg: CaseConfig; set: (fn: (c: CaseConfig) => CaseConfig) => void }) {
  // Only what changes the pictures: the rows' formats, gaps and depths, and the case depth.
  const key = JSON.stringify([cfg.rows.map((r) => [r.format, r.gapBefore, r.depth]), cfg.moduleDepth, cfg.bottomClearance, cfg.rail]);
  const thumbs = useMemo(() => SHAPES.map((shape) => {
    const shaped = applyShape({ ...cfg, lid: { ...cfg.lid, enabled: false }, top: 'rows' }, shape);
    const profile = computeProfile(shaped, 3);
    const b = bounds(profile.case.outline);
    const pad = 6;
    return {
      shape,
      angles: shaped.rows.map((r) => r.angle).join(','),
      viewBox: `${b.minX - pad} ${-b.maxY - pad} ${b.w + pad * 2} ${b.h + pad * 2}`,
      outline: pathOf(profile.case.outline),
      faces: profile.rows.map((r) => [r.start, r.end] as const),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [key]);
  const current = cfg.rows.map((r) => r.angle).join(',');
  return (
    <div className="preset-cards">
      {thumbs.map((t) => (
        <button key={t.shape.id} className={`preset ${t.angles === current ? 'on' : ''}`} title={`${t.shape.label}: sets the row angles, keeps the width and rows`}
          onClick={() => set((c) => applyShape(c, t.shape))} aria-pressed={t.angles === current}>
          <svg viewBox={t.viewBox} aria-hidden>
            <path d={t.outline} className="preset-shape" />
            {t.faces.map(([a, b], i) => (
              <line key={i} x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} className="preset-face" />
            ))}
          </svg>
          <span>{t.shape.label}</span>
        </button>
      ))}
    </div>
  );
}
