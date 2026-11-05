// The Engrave tab: pick a panel and a face, then lay out text and images on it. Items are
// dragged, resized and turned on the panel drawn to scale; settings for the selected item sit
// beside it. Shapes come from the build (real font outlines), so what you see is what is cut.

import '@fontsource/inter/400.css';
import '@fontsource/inter/700.css';
import '@fontsource/roboto-slab/500.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/stardos-stencil/700.css';
import '@fontsource/orbitron/700.css';
import '@fontsource/dancing-script/700.css';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Design } from '../geometry/build';
import { DEFAULT_FONT, FONTS, fontInfo } from '../geometry/engrave/fonts';
import type { LocalShapes } from '../geometry/engrave/place';
import { bounds, type V2 } from '../geometry/vec';
import { swatchOf } from '../model/colours';
import { newEngraveId, type CaseConfig, type EngraveAsset, type EngraveFace, type EngraveImage, type EngraveItem, type EngraveMode, type EngraveText } from '../model/config';
import { importImage, tracePhoto } from './engraveImport';
import { NumberField, Segmented } from './fields';
import { UiIcon } from './uiIcons';

interface Props {
  cfg: CaseConfig;
  set: (fn: (c: CaseConfig) => CaseConfig) => void;
  design: Design;
  onToast: (text: string) => void;
}

const MODES: { value: EngraveMode; label: string }[] = [
  { value: 'fill', label: 'Fill' },
  { value: 'score', label: 'Score' },
  { value: 'cut', label: 'Cut through' },
];
const MODE_HINT: Record<EngraveMode, string> = {
  fill: 'Burnt into the surface.',
  score: 'Traced as a thin line: fast and crisp. Single-line fonts suit it.',
  cut: 'Cut right out of the panel. Keep clear of edges and joints; the stencil font keeps letter middles in.',
};

/** Drops images no item uses any more. */
function prune(items: EngraveItem[], assets: Record<string, EngraveAsset>): Record<string, EngraveAsset> {
  const used = new Set(items.flatMap((i) => (i.kind === 'image' ? [i.asset, ...(i.trace ? [i.trace.from] : [])] : [])));
  return Object.fromEntries(Object.entries(assets).filter(([id]) => used.has(id)));
}

const pathOf = (polys: V2[][]) => polys.map((c) => `M${c.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('L')}Z`).join('');
const linesOf = (lines: V2[][]) => lines.map((c) => `M${c.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('L')}`).join('');

type Drag = { id: string; kind: 'move' | 'scale' | 'rotate'; start: V2; item: EngraveItem; x: number; y: number; rotation: number; scale: number; snapX: boolean; snapY: boolean };

export function EngraveView({ cfg, set, design, onToast }: Props) {
  const panels = design.engrave.panels;
  const [panelKey, setPanelKey] = useState<string>(() => cfg.engrave.items[0]?.panel ?? 'case:side-right');
  const [face, setFace] = useState<EngraveFace>('outside');
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const panel = panels.find((p) => p.key === panelKey) ?? panels.find((p) => p.key === 'case:side-right') ?? panels[0];

  const items = cfg.engrave.items;
  const here = items.filter((i) => i.panel === panel?.key && i.face === face);
  const otherFace = items.filter((i) => i.panel === panel?.key && i.face !== face);
  const sel = here.find((i) => i.id === selected) ?? null;

  const setItems = (fn: (items: EngraveItem[]) => EngraveItem[]) =>
    set((c) => {
      const next = fn(c.engrave.items);
      return { ...c, engrave: { items: next, assets: prune(next, c.engrave.assets) } };
    });
  const update = (id: string, change: Partial<EngraveItem>) => setItems((list) => list.map((i) => (i.id === id ? ({ ...i, ...change } as EngraveItem) : i)));
  const remove = (id: string) => {
    setItems((list) => list.filter((i) => i.id !== id));
    setSelected(null);
  };

  // Arrow keys nudge, Delete removes (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!sel || (el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName))) return;
      const step = e.shiftKey ? 10 : 1;
      const moves: Record<string, V2> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (moves[e.key]) {
        e.preventDefault();
        update(sel.id, { x: sel.x + moves[e.key][0], y: sel.y + moves[e.key][1] });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove(sel.id);
      } else if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!panel) {
    return <div className="placeholder">Engraving is for laser-cut cases. Switch the build to laser cutting to engrave panels.</div>;
  }

  // The panel as seen from the chosen face: the inside is the outside mirrored.
  const flipX = face === 'inside' ? -1 : 1;
  const outline = panel.outline.map((c) => c.map(([x, y]): V2 => [x * flipX, y]));
  const cutZone = panel.cutZone.map((c) => c.map(([x, y]): V2 => [x * flipX, y]));
  const b = bounds(outline.flat());
  const pad = Math.max(b.w, b.h) * 0.06;
  const viewBox = `${b.minX - pad} ${-b.maxY - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`;
  const unit = Math.max(b.w, b.h) / 600;
  const swatch = swatchOf(cfg, panel.key);
  const acrylic = cfg.laser.material.startsWith('acrylic');
  const burnt = acrylic ? 'rgba(255,255,255,0.88)' : cfg.laser.material.startsWith('mdf') ? '#24170e' : '#3a2213';
  const panelFill = swatch.natural ? (cfg.laser.material.startsWith('mdf') ? '#b08a5e' : '#e2c79c') : swatch.hex;

  const toDesign = (e: { clientX: number; clientY: number }): V2 => {
    const g = groupRef.current;
    const m = g?.getScreenCTM();
    if (!g || !m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  };

  const shown = (i: EngraveItem) => (drag && drag.id === i.id ? { ...i, x: drag.x, y: drag.y, rotation: drag.rotation } : i);
  const scaleOf = (i: EngraveItem) => (drag && drag.id === i.id ? drag.scale : 1);
  const sizeOf = (i: EngraveItem, sh: LocalShapes | undefined): V2 => {
    if (sh) return [sh.w, sh.h];
    if (i.kind === 'text') {
      const lines = i.text.split('\n');
      return [Math.max(...lines.map((l) => l.length)) * i.size * 0.7, i.size * (1 + (lines.length - 1) * i.lineHeight)];
    }
    const a = cfg.engrave.assets[i.asset];
    return [i.width, a ? (i.width * a.h) / a.w : i.width];
  };

  const begin = (e: ReactPointerEvent, i: EngraveItem, kind: Drag['kind']) => {
    e.stopPropagation();
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // Not every pointer can be captured (synthetic ones); dragging still follows the canvas.
    }
    setSelected(i.id);
    setDrag({ id: i.id, kind, start: toDesign(e), item: i, x: i.x, y: i.y, rotation: i.rotation, scale: 1, snapX: false, snapY: false });
  };
  const onMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const p = toDesign(e);
    const it = drag.item;
    if (drag.kind === 'move') {
      let x = it.x + p[0] - drag.start[0];
      let y = it.y + p[1] - drag.start[1];
      // Snap to the panel's centre lines.
      const snap = 3 * unit * 2;
      const snapX = Math.abs(x) < snap;
      const snapY = Math.abs(y) < snap;
      if (snapX) x = 0;
      if (snapY) y = 0;
      setDrag({ ...drag, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, snapX, snapY });
    } else if (drag.kind === 'scale') {
      const d0 = Math.hypot(drag.start[0] - it.x, drag.start[1] - it.y);
      const d1 = Math.hypot(p[0] - it.x, p[1] - it.y);
      setDrag({ ...drag, scale: Math.max(0.05, d0 > 0 ? d1 / d0 : 1) });
    } else {
      const a = (Math.atan2(p[1] - it.y, p[0] - it.x) * 180) / Math.PI - 90;
      const step = e.shiftKey ? 1 : 15;
      setDrag({ ...drag, rotation: ((Math.round(a / step) * step) % 360 + 360) % 360 });
    }
  };
  const end = () => {
    if (!drag) return;
    const it = drag.item;
    if (drag.kind === 'move' && (drag.x !== it.x || drag.y !== it.y)) update(it.id, { x: drag.x, y: drag.y });
    else if (drag.kind === 'rotate' && drag.rotation !== it.rotation) update(it.id, { rotation: drag.rotation });
    else if (drag.kind === 'scale' && Math.abs(drag.scale - 1) > 0.005) {
      update(it.id, it.kind === 'text' ? { size: Math.round(it.size * drag.scale * 10) / 10 } : { width: Math.round(it.width * drag.scale * 10) / 10 });
    }
    setDrag(null);
  };

  const addText = () => {
    const size = Math.round(Math.max(4, Math.min(15, b.h / 8)));
    const item: EngraveText = {
      id: newEngraveId(), kind: 'text', panel: panel.key, face, mode: 'fill', x: 0, y: 0, rotation: 0,
      text: 'Eurorack', font: DEFAULT_FONT, size, align: 'center', letterSpacing: 0, lineHeight: 1.4,
    };
    setItems((list) => [...list, item]);
    setSelected(item.id);
  };
  const addImage = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    try {
      const asset = await importImage(file);
      const assetId = newEngraveId('img');
      const width = Math.round(Math.min(60, b.w * 0.4));
      const item: EngraveImage = { id: newEngraveId(), kind: 'image', panel: panel.key, face, mode: 'fill', x: 0, y: 0, rotation: 0, asset: assetId, width, invert: false };
      set((c) => ({ ...c, engrave: { items: [...c.engrave.items, item], assets: { ...c.engrave.assets, [assetId]: asset } } }));
      setSelected(item.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn't read that file");
    } finally {
      setImporting(false);
    }
  };
  const duplicate = (i: EngraveItem) => {
    const copy = { ...i, id: newEngraveId(), x: i.x + 5, y: i.y - 5 };
    setItems((list) => [...list, copy]);
    setSelected(copy.id);
  };
  const otherSide = panel.key === 'case:side-left' ? 'case:side-right' : panel.key === 'case:side-right' ? 'case:side-left' : null;
  const copyToOtherSide = (i: EngraveItem) => {
    if (!otherSide) return;
    // Mirrored, so it sits at the same place along the case and still reads the right way.
    setItems((list) => [...list, { ...i, id: newEngraveId(), panel: otherSide, x: -i.x, rotation: (360 - i.rotation) % 360 }]);
    onToast(`Copied to the ${otherSide.endsWith('left') ? 'left' : 'right'} side panel`);
  };

  const countOn = (key: string) => items.filter((i) => i.panel === key).length;

  return (
    <div className="engrave">
      <div className="engrave-bar">
        <label className="engrave-panel">
          <span>Panel</span>
          <select value={panel.key} onChange={(e) => { setPanelKey(e.target.value); setSelected(null); }}>
            {panels.map((p) => <option key={p.key} value={p.key}>{p.name}{countOn(p.key) ? ` (${countOn(p.key)})` : ''}</option>)}
          </select>
        </label>
        <Segmented value={face} onChange={(f) => { setFace(f); setSelected(null); }}
          options={[{ value: 'outside', label: `Outside${items.some((i) => i.panel === panel.key && i.face === 'outside') ? ' •' : ''}` }, { value: 'inside', label: `Inside${items.some((i) => i.panel === panel.key && i.face === 'inside') ? ' •' : ''}` }]} />
        <span className="engrave-spacer" />
        <button className="btn" onClick={addText}>Add text</button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={importing}>{importing ? 'Reading…' : 'Add image'}</button>
        <input ref={fileRef} type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,image/webp" hidden onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <div className="engrave-body">
        <div className="engrave-canvas">
          <svg viewBox={viewBox} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end} onPointerDown={() => setSelected(null)}>
            <defs>
              <pattern id="nocut" width={6 * unit} height={6 * unit} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2={6 * unit} stroke="rgba(0,0,0,0.13)" strokeWidth={1.6 * unit} />
              </pattern>
            </defs>
            <g ref={groupRef} transform="scale(1,-1)">
              <path d={pathOf(outline)} fill={panelFill} fillRule="evenodd" stroke="var(--line-strong)" strokeWidth={unit} />
              {/* Where a cut-through may not go: hatched. */}
              <path d={pathOf(outline)} fill="url(#nocut)" fillRule="evenodd" />
              <path d={pathOf(cutZone)} fill={panelFill} fillRule="evenodd" />
              <line x1={b.minX} x2={b.maxX} y1={0} y2={0} className={`engrave-guide ${drag?.snapY ? 'on' : ''}`} strokeWidth={unit} />
              <line y1={b.minY} y2={b.maxY} x1={0} x2={0} className={`engrave-guide ${drag?.snapX ? 'on' : ''}`} strokeWidth={unit} />
              {/* The other face's items, faintly, where they fall through the panel. */}
              {otherFace.map((i) => {
                const sh = design.engrave.shapes[i.id];
                if (!sh) return null;
                return (
                  <g key={i.id} transform={`translate(${-i.x} ${i.y}) scale(-1 1) rotate(${i.rotation})`} opacity={0.14} pointerEvents="none">
                    <path d={pathOf(sh.fill)} fill="#000" />
                    <path d={linesOf(sh.lines)} fill="none" stroke="#000" strokeWidth={0.3} />
                  </g>
                );
              })}
              {here.map((raw) => {
                const i = shown(raw);
                const sh = design.engrave.shapes[i.id];
                const k = scaleOf(i);
                const [w, h] = sizeOf(raw, sh);
                const isSel = i.id === sel?.id;
                const asset = i.kind === 'image' ? cfg.engrave.assets[i.asset] : undefined;
                const ink = i.mode === 'cut' ? 'var(--panel-2)' : burnt;
                return (
                  <g key={i.id} transform={`translate(${i.x} ${i.y}) rotate(${i.rotation}) scale(${k})`} className="engrave-item"
                    onPointerDown={(e) => begin(e, raw, 'move')}>
                    <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="transparent" />
                    {asset?.type === 'raster' ? (
                      <image href={asset.data} x={-w / 2} y={-h / 2} width={w} height={h} transform="scale(1,-1)" preserveAspectRatio="none"
                        style={{ mixBlendMode: acrylic ? 'screen' : 'multiply', filter: raw.kind === 'image' && raw.invert ? 'invert(1)' : undefined }} />
                    ) : sh && (
                      <>
                        {i.mode === 'score'
                          ? <path d={pathOf(sh.fill) + linesOf(sh.lines)} fill="none" stroke={burnt} strokeWidth={0.35 / k} />
                          : <path d={pathOf(sh.fill)} fill={ink} stroke={i.mode === 'cut' ? '#d0402b' : 'none'} strokeWidth={0.4 / k} strokeDasharray={i.mode === 'cut' ? `${1.2 / k} ${0.8 / k}` : undefined} />}
                        {i.mode !== 'score' && <path d={linesOf(sh.lines)} fill="none" stroke={burnt} strokeWidth={0.35 / k} />}
                      </>
                    )}
                    {!sh && !asset && <rect x={-w / 2} y={-h / 2} width={w} height={h} fill="none" stroke={burnt} strokeDasharray="2 2" strokeWidth={unit} />}
                    {isSel && (
                      <g className="engrave-handles">
                        <rect x={-w / 2 - 1.5 * unit} y={-h / 2 - 1.5 * unit} width={w + 3 * unit} height={h + 3 * unit} fill="none" strokeWidth={unit / k} strokeDasharray={`${4 * unit / k} ${3 * unit / k}`} />
                        <line x1={0} y1={h / 2 + 1.5 * unit} x2={0} y2={h / 2 + 14 * unit / k} strokeWidth={unit / k} />
                        <circle cx={0} cy={h / 2 + 14 * unit / k} r={5 * unit / k} className="handle rotate" onPointerDown={(e) => begin(e, raw, 'rotate')} />
                        <rect x={w / 2 + 1.5 * unit - 5 * unit / k} y={-h / 2 - 1.5 * unit - 5 * unit / k} width={10 * unit / k} height={10 * unit / k} className="handle scale" onPointerDown={(e) => begin(e, raw, 'scale')} />
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="engrave-legend">
            <span><i className="swatch fill" style={{ background: burnt }} />Fill</span>
            <span><i className="swatch score" style={{ borderColor: burnt }} />Score</span>
            <span><i className="swatch cut" />Cut through</span>
            <span><i className="swatch nocut" />No cutting through here</span>
            <span className="muted">Seen from the {face} · drag to move, corner to resize, dot to turn (Shift: 1°) · arrows nudge</span>
          </div>
        </div>

        <aside className="engrave-side">
          <div className="engrave-list">
            <h3>On the {face} of the {panel.name.toLowerCase()}</h3>
            {here.length === 0 && <p className="muted">Nothing yet. Add text or an image.</p>}
            {here.map((i) => (
              <button key={i.id} className={`engrave-row ${i.id === sel?.id ? 'on' : ''}`} onClick={() => setSelected(i.id)}>
                <span className="engrave-kind">{i.kind === 'text' ? 'T' : <UiIcon name="image" />}</span>
                <span className="engrave-name">{i.kind === 'text' ? i.text.split('\n')[0] || 'Text' : cfg.engrave.assets[i.asset]?.name ?? 'Image'}</span>
                <em>{MODES.find((m) => m.value === i.mode)!.label}</em>
              </button>
            ))}
            {otherFace.length > 0 && <p className="muted small">{otherFace.length} on the {face === 'outside' ? 'inside' : 'outside'} (shown faintly){otherFace.length && here.length ? ': both faces means a flip sheet.' : '.'}</p>}
          </div>

          {sel && (
            <div className="engrave-settings">
              {sel.kind === 'text' ? (
                <>
                  <label className="field-block">
                    <span className="field-label">Text</span>
                    <textarea rows={Math.min(5, sel.text.split('\n').length + 1)} value={sel.text} onChange={(e) => update(sel.id, { text: e.target.value })} />
                  </label>
                  <div className="field-block">
                    <span className="field-label">Font</span>
                    <div className="font-list" role="listbox">
                      {FONTS.map((f) => (
                        <button key={f.id} role="option" aria-selected={sel.font === f.id} className={sel.font === f.id ? 'on' : ''} onClick={() => update(sel.id, { font: f.id })}>
                          <span className="font-sample" style={f.family ? { fontFamily: `'${f.family}'`, fontWeight: f.weight } : undefined}>{f.family ? 'Ag' : '∿'}</span>
                          <span>{f.label}{f.stencil ? <small> · for cutting</small> : null}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <NumberField label="Letter height" value={sel.size} min={1} max={200} step={0.5} onChange={(size) => update(sel.id, { size })} hint="The height of a capital letter" />
                  <div className="field">
                    <span className="field-label">Align</span>
                    <Segmented value={sel.align} onChange={(align) => update(sel.id, { align })} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
                  </div>
                  <NumberField label="Letter spacing" value={Math.round(sel.letterSpacing * 100)} min={-20} max={100} unit="%" slider onChange={(v) => update(sel.id, { letterSpacing: v / 100 })} />
                  {sel.text.includes('\n') && <NumberField label="Line spacing" value={sel.lineHeight} min={0.8} max={4} step={0.1} unit="×" slider onChange={(lineHeight) => update(sel.id, { lineHeight })} />}
                </>
              ) : (
                <ImageSettings item={sel} cfg={cfg} set={set} update={update} onToast={onToast} />
              )}
              <div className="field-block">
                <span className="field-label">Laser</span>
                <Segmented value={sel.mode} onChange={(mode) => update(sel.id, { mode })} options={MODES} />
                <small className="muted">{MODE_HINT[sel.mode]}{sel.kind === 'text' && fontInfo(sel.font)?.kind === 'line' && sel.mode !== 'score' ? ' Single-line fonts are always scored.' : ''}</small>
              </div>
              <NumberField label="Turn" value={sel.rotation} min={0} max={359} unit="°" onChange={(rotation) => update(sel.id, { rotation: ((rotation % 360) + 360) % 360 })} />
              <div className="engrave-xy">
                <NumberField label="Across" value={sel.x} step={0.5} onChange={(x) => update(sel.id, { x })} hint="From the panel's centre, to the right as you look at this face" />
                <NumberField label="Up" value={sel.y} step={0.5} onChange={(y) => update(sel.id, { y })} hint="From the panel's centre" />
              </div>
              <div className="engrave-actions">
                <button className="btn ghost" onClick={() => update(sel.id, { x: 0 })}>Centre across</button>
                <button className="btn ghost" onClick={() => update(sel.id, { y: 0 })}>Centre up</button>
                <button className="btn ghost" onClick={() => duplicate(sel)}>Duplicate</button>
                {otherSide && <button className="btn ghost" onClick={() => copyToOtherSide(sel)}>Copy to the other side</button>}
                <button className="btn ghost" onClick={() => { update(sel.id, { face: sel.face === 'outside' ? 'inside' : 'outside', x: -sel.x }); setSelected(null); }}>Move to the {sel.face === 'outside' ? 'inside' : 'outside'}</button>
                <button className="btn ghost danger" onClick={() => remove(sel.id)}>Delete</button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ImageSettings({ item, cfg, set, update, onToast }: {
  item: EngraveImage;
  cfg: CaseConfig;
  set: Props['set'];
  update: (id: string, change: Partial<EngraveItem>) => void;
  onToast: (text: string) => void;
}) {
  const asset = cfg.engrave.assets[item.asset];
  const photo = item.trace ? cfg.engrave.assets[item.trace.from] : asset?.type === 'raster' ? asset : undefined;
  const [threshold, setThreshold] = useState(item.trace?.threshold ?? 0.5);
  const [busy, setBusy] = useState(false);
  const traced = !!item.trace;
  const info = useMemo(() => (asset ? `${asset.type === 'raster' ? 'Photo' : 'Vector art'} · ${item.width} × ${((item.width * asset.h) / asset.w).toFixed(1)} mm` : 'Missing image'), [asset, item.width]);

  const trace = async (t: number) => {
    if (!photo || photo.type !== 'raster') return;
    setBusy(true);
    try {
      const out = await tracePhoto(photo, t, item.invert);
      const id = newEngraveId('img');
      const from = item.trace?.from ?? item.asset;
      set((c) => {
        const items = c.engrave.items.map((i) => (i.id === item.id ? { ...item, asset: id, trace: { from, threshold: t } } : i));
        const assets = { ...c.engrave.assets, [id]: out };
        const used = new Set(items.flatMap((i) => (i.kind === 'image' ? [i.asset, ...(i.trace ? [i.trace.from] : [])] : [])));
        return { ...c, engrave: { items, assets: Object.fromEntries(Object.entries(assets).filter(([k]) => used.has(k))) } };
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Tracing failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="muted small">{info}</p>
      <NumberField label="Width" value={item.width} min={2} max={1000} step={0.5} onChange={(width) => update(item.id, { width })} />
      {photo && (
        <div className="field-block">
          <span className="field-label">{traced ? 'Traced outline' : 'Photo'}</span>
          <label className="toggle-inline">
            <input type="checkbox" checked={item.invert} onChange={(e) => { update(item.id, { invert: e.target.checked }); if (traced) void trace(threshold); }} />
            Engrave the light parts instead of the dark
          </label>
          <NumberField label="Threshold" value={Math.round(threshold * 100)} min={5} max={95} unit="%" slider onChange={(v) => setThreshold(v / 100)}
            hint="Darker than this becomes part of the outline" />
          <div className="engrave-actions">
            <button className="btn" disabled={busy} onClick={() => trace(threshold)}>{busy ? 'Tracing…' : traced ? 'Trace again' : 'Trace to outlines'}</button>
            {traced && <button className="btn ghost" onClick={() => update(item.id, { asset: item.trace!.from, trace: undefined })}>Back to the photo</button>}
          </div>
          {!traced && <small className="muted">A photo can only be filled. Trace it to score it or cut it through.</small>}
        </div>
      )}
    </>
  );
}
