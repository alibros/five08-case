import { useState, type CSSProperties, type ReactNode } from 'react';
import type { BusKind, BusPlace, CaseConfig, Cutout, CutoutPlace, PsuAlign, RowConfig, SeamPlace, SupplyPlace } from '../model/config';
import { newCutoutId, newRowId } from '../model/config';
import { baseSwatch, colourKind, materialLook, paintLabel, PALETTES, readSwatch, type ColourKind } from '../model/colours';
import {
  BUS_PRESETS, CONNECTORS, DEPTH_PRESETS, HP_PRESETS, LASER_MACHINES, LASER_MATERIALS, MAX_ROW_ANGLE, maxSpan, PRINTERS, PSU_PRESETS, RAILS, ROW_FORMATS,
  TONGUE_MIN_WALL,
  type CutoutType, type RailTypeId, type RowFormatId,
} from '../model/specs';
import { More, NumberField, NumInput, OptionCards, Section, Segmented, SelectField, Toggle } from './fields';
import { MIN_BAR, minBarFor, shapesFor, WINDOW_PANELS, WINDOW_PRESETS, windowSpecs, type WindowPanel, type WindowShape, type WindowSpec } from '../geometry/windows';
import { JointIcons } from './icons';
import { PresetCards } from './PresetCards';
import { applyRack, parseRackPage, rackId, rackPower } from '../model/modulargrid';
import { Collapse } from './motion';
import { UiIcon } from './uiIcons';

const SIDE_JOINT_HINTS: Record<CaseConfig['laser']['joint'], string> = {
  tbolt: 'Tabs pass through slots and M3 bolts pull them tight. Comes apart again.',
  glue: 'Tabs pass through slots and are glued.',
  finger: 'Box joints: edges interlock flush and are glued.',
};

const CORNER_HINTS: Record<CaseConfig['laser']['corners'], string> = {
  butt: 'Walls meet square and the side panels hold them.',
  finger: 'Square wall corners interlock with fingers.',
  hinge: 'Front, floor and back are one panel that bends round rounded corners. Plywood only.',
};

interface Props {
  cfg: CaseConfig;
  set: (fn: (c: CaseConfig) => CaseConfig) => void;
}

const MATERIAL_NAME = { plywood: 'Plywood', mdf: 'MDF', acrylic: 'Acrylic' } as const;

export function Controls({ cfg, set, brush, setBrush }: Props & {
  /** The colour being painted onto panels in the 3D view, or null. */
  brush: string | null;
  setBrush: (value: string | null) => void;
}) {
  const patch = <K extends keyof CaseConfig>(key: K, value: CaseConfig[K]) => set((c) => ({ ...c, [key]: value }));
  const sub = <K extends 'psu' | 'handles' | 'laser' | 'print'>(key: K, value: Partial<CaseConfig[K]>) =>
    set((c) => ({ ...c, [key]: { ...c[key], ...value } }));
  const laser = cfg.build === 'laser';
  const flushFingers = laser && cfg.laser.joint === 'finger';
  const rounded = laser ? cfg.laser.corners === 'hinge' : cfg.print.corners === 'rounded';

  return (
    <div className="controls">
      <Section title="Layout" badge={`${cfg.hp} HP · ${cfg.rows.length} row${cfg.rows.length > 1 ? 's' : ''}`}>
        <RackImport cfg={cfg} set={set} />
        <PresetCards cfg={cfg} set={set} />
        <div className="field stack">
          <span className="field-label">Width (HP)</span>
          <div className="hp-picker">
            {HP_PRESETS.map((hp) => (
              <button key={hp} className={`chip ${cfg.hp === hp ? 'on' : ''}`} onClick={() => patch('hp', hp)}>{hp}</button>
            ))}
            <span className={`num hp-custom ${HP_PRESETS.includes(cfg.hp) ? '' : 'on'}`}>
              <NumInput aria-label="Custom HP" value={cfg.hp} min={4} max={252} integer onChange={(v) => patch('hp', v)} />
              <em>HP</em>
            </span>
          </div>
        </div>
        <Rows cfg={cfg} set={set} />
        <div className="field stack">
          <span className="field-label">Top</span>
          <Segmented
            value={cfg.top}
            options={[{ value: 'rows', label: 'Follows rows' }, { value: 'flat', label: 'Flat' }, { value: 'angle', label: 'Angled' }]}
            onChange={(top) => patch('top', top)}
          />
        </div>
        {cfg.top === 'angle' && (
          <NumberField label="Top angle" value={cfg.topAngle} onChange={(v) => patch('topAngle', v)} min={-30} max={60} unit="°" slider
            hint="Rise towards the back. 0° is flat; negative slopes down to the back" />
        )}
        {cfg.top !== 'rows' && (
          <p className="hint">Shapes the case top behind the last row, somewhere to stand things.</p>
        )}
      </Section>

      <Section title="Depth" defaultOpen={false} badge={`${cfg.moduleDepth} mm modules`}>
        <div className="chips tight">
          {DEPTH_PRESETS.map((d) => (
            <button key={d.label} className={`chip ${cfg.moduleDepth === d.depth ? 'on' : ''}`} onClick={() => patch('moduleDepth', d.depth)}>
              {d.label} · {d.depth}
            </button>
          ))}
        </div>
        <NumberField label="Module depth" value={cfg.moduleDepth} onChange={(v) => patch('moduleDepth', v)} min={20} max={160} slider
          hint="Usable depth behind the panels" />
        <NumberField label="Space below" value={cfg.bottomClearance} onChange={(v) => patch('bottomClearance', v)} min={0} max={120} slider
          hint="Room under the deepest module for cables, and for a bus board or PSU on the floor" />
        <More>
          <NumberField label="Width clearance" value={cfg.widthClearance} onChange={(v) => patch('widthClearance', v)} min={0} max={5} step={0.1}
            hint="Extra internal width beyond HP × 5.08" />
        </More>
      </Section>

      <Section title="Rails" defaultOpen={false} badge={RAIL_BADGE[cfg.rail]}>
        <SelectField
          label="Rails"
          value={cfg.rail}
          options={(Object.keys(RAILS) as RailTypeId[]).map((r) => ({ value: r, label: RAILS[r].label }))}
          onChange={(rail) => set((c) => ({ ...c, rail, railScrewDepth: RAILS[rail].endHoleDepth, railScrewDia: RAILS[rail].endHoleDia }))}
        />
        {cfg.rail === 'printed' && (
          <SelectField
            label="Module fixing"
            value={cfg.printedRailStyle}
            options={[{ value: 'nuts', label: 'Sliding square nuts' }, { value: 'tapped', label: 'Self-tapping holes' }]}
            onChange={(v) => patch('printedRailStyle', v)}
          />
        )}
        <p className="hint">{RAILS[cfg.rail].note}</p>
        {/* Printed rails are drawn here, so their end screws are fixed. */}
        {cfg.rail !== 'printed' && (
          <More label="Rail end screws">
            <div className="grid2">
              <NumberField label="Depth" value={cfg.railScrewDepth} onChange={(v) => patch('railScrewDepth', v)} min={1} max={40} step={0.1}
                hint="Distance from the panel surface to the screw channel in the rail end" />
              <NumberField label="Hole Ø" value={cfg.railScrewDia} onChange={(v) => patch('railScrewDia', v)} min={2} max={8} step={0.1} />
            </div>
          </More>
        )}
      </Section>

      <Section title="Power" defaultOpen={false} badge={[cfg.psu.enabled && 'PSU', cfg.bus.kind !== 'none' && (cfg.bus.kind === 'perRow' && cfg.rows.length > 1 ? `${cfg.rows.length} bus boards` : 'bus board')].filter(Boolean).join(' · ')}>
        <Power cfg={cfg} set={set} />
      </Section>

      <Section title="Connectors & vents" defaultOpen={false} badge={[cfg.cutouts.length && `${cfg.cutouts.length} cut-out${cfg.cutouts.length > 1 ? 's' : ''}`, cfg.vents && 'vents'].filter(Boolean).join(' · ')}>
        <Cutouts cfg={cfg} set={set} />
        <Toggle label="Vent slots in the back wall" checked={cfg.vents} onChange={(v) => patch('vents', v)} />
      </Section>

      <Section title="Handles" defaultOpen={false} badge={HANDLE_BADGE[cfg.handles.style]}>
        <SelectField
          label="Handles"
          value={cfg.handles.style}
          options={[{ value: 'none', label: 'None' }, { value: 'cutout', label: 'Hand-hold cut-outs' }, { value: 'boltOn', label: 'Bolt-on handle holes' }]}
          onChange={(style) => sub('handles', { style })}
        />
        <p className="hint">{HANDLE_HINTS[cfg.handles.style]}</p>
        {cfg.handles.style === 'cutout' && (
          <div className="grid2">
            <NumberField label="W" value={cfg.handles.width} onChange={(width) => sub('handles', { width })} min={20} max={200}
              hint="Length of the slot; 90 mm or more takes four fingers" />
            <NumberField label="H" value={cfg.handles.height} onChange={(height) => sub('handles', { height })} min={10} max={60} />
          </div>
        )}
        {cfg.handles.style === 'boltOn' && (
          <NumberField label="Hole spacing" value={cfg.handles.boltSpacing} onChange={(boltSpacing) => sub('handles', { boltSpacing })} min={30} max={300}
            hint="Centre-to-centre of the handle's two screws, e.g. 96 or 128 for cabinet handles" />
        )}
      </Section>

      <Section title="Side panels" defaultOpen={false} badge={[cfg.lip && `${cfg.lip} mm lip`, !laser && !cfg.sideMargin && 'flush'].filter(Boolean).join(' · ')}>
        <NumberField label="Side lip" value={cfg.lip} onChange={(v) => patch('lip', v)} min={0} max={40} slider hint="How far the side panels stand above the module panels" />
        {flushFingers ? (
          <p className="hint">Flush finger joints keep the side panels level with the walls, so there's no side margin or corner radius.</p>
        ) : (
          <>
            {/* Laser side panels need a margin round the walls' tabs; a printed body is one piece, so it can be flush. */}
            <NumberField label="Side margin" value={cfg.sideMargin} onChange={(v) => patch('sideMargin', v)} min={laser ? 2 : 0} max={30} slider
              hint={laser ? 'Side panel material around the walls' : 'How far the side panels stand out past the walls: 0 is flush'} />
            <NumberField label="Corner radius" value={cfg.cornerRadius} onChange={(v) => patch('cornerRadius', v)} min={0} max={20} slider
              hint={rounded ? 'Rounds the side panel corners that are not bends' : 'Rounds the side panel corners'} />
          </>
        )}
      </Section>
      <Section title="Build" defaultOpen={false} badge={laser ? `${MATERIAL_NAME[materialLook(cfg)]} · ${cfg.laser.thickness} mm` : '3D print'}>
        <Segmented
          value={cfg.build}
          options={[{ value: 'laser', label: 'Laser cut' }, { value: 'print', label: '3D print' }]}
          onChange={(build) => patch('build', build)}
        />
        {laser ? (
          <>
            <SelectField
              label="Machine"
              value={cfg.laser.machine}
              options={LASER_MACHINES.map((m) => ({ value: m.id, label: m.id === 'custom' ? m.label : `${m.label} · ${m.w}×${m.h}` }))}
              onChange={(machine) => {
                const m = LASER_MACHINES.find((x) => x.id === machine)!;
                sub('laser', machine === 'custom' ? { machine } : { machine, sheetW: m.w, sheetH: m.h });
              }}
            />
            <SelectField
              label="Material"
              value={cfg.laser.material}
              options={LASER_MATERIALS.map((m) => ({ value: m.id, label: m.label }))}
              onChange={(material) => {
                const m = LASER_MATERIALS.find((x) => x.id === material)!;
                sub('laser', material === 'custom' ? { material } : { material, thickness: m.thickness, kerf: m.kerf });
              }}
            />
            {cfg.laser.material === 'custom' && (
              <Labelled label="Looks like">
                <Segmented
                  value={cfg.laser.look}
                  options={[{ value: 'plywood', label: 'Plywood' }, { value: 'mdf', label: 'MDF' }, { value: 'acrylic', label: 'Acrylic' }]}
                  onChange={(look) => sub('laser', { look })}
                />
              </Labelled>
            )}
            <OptionCards
              label="Sides to walls"
              value={cfg.laser.joint}
              onChange={(joint) => sub('laser', { joint })}
              options={[
                { value: 'tbolt', label: 'Tabs + bolts', icon: JointIcons.tbolt },
                { value: 'glue', label: 'Tabs + glue', icon: JointIcons.glue },
                { value: 'finger', label: 'Fingers', icon: JointIcons.finger },
              ]}
            />
            <OptionCards
              label="Wall corners"
              value={cfg.laser.corners}
              onChange={(corners) => sub('laser', { corners })}
              options={[
                { value: 'butt', label: 'Butt', icon: JointIcons.butt },
                { value: 'finger', label: 'Fingers', icon: JointIcons.cornerFinger },
                { value: 'hinge', label: 'Living hinge', icon: JointIcons.hinge },
              ]}
            />
            <p className="hint">{SIDE_JOINT_HINTS[cfg.laser.joint]} {CORNER_HINTS[cfg.laser.corners]}</p>
            <Windows cfg={cfg} set={set} />
            <Toggle label="Engrave part names" checked={cfg.laser.labels} onChange={(labels) => sub('laser', { labels })} />
            <More label="Sheet, material and joint sizes">
              <div className="grid2">
                <NumberField label="Sheet W" value={cfg.laser.sheetW} onChange={(sheetW) => sub('laser', { sheetW, machine: 'custom' })} min={50} />
                <NumberField label="Sheet H" value={cfg.laser.sheetH} onChange={(sheetH) => sub('laser', { sheetH, machine: 'custom' })} min={50} />
                <NumberField label="Thickness" value={cfg.laser.thickness} onChange={(thickness) => sub('laser', { thickness })} min={1} max={12} step={0.05}
                  hint="Measure your sheet: 3 mm ply is often 2.9–3.4" />
                <NumberField label="Kerf" value={cfg.laser.kerf} onChange={(kerf) => sub('laser', { kerf })} min={0} max={1} step={0.01}
                  hint="Full width of the cut; half is added to every edge" />
                {cfg.laser.joint !== 'finger' && (
                  <NumberField label="Tab length" value={cfg.laser.tabLength} onChange={(tabLength) => sub('laser', { tabLength })} min={6} max={60} />
                )}
                {(cfg.laser.joint === 'finger' || cfg.laser.corners === 'finger') && (
                  <NumberField label="Finger width" value={cfg.laser.fingerWidth} onChange={(fingerWidth) => sub('laser', { fingerWidth })} min={4} max={40} />
                )}
                {cfg.laser.corners === 'hinge' && (
                  <NumberField label="Bend radius" value={cfg.bendRadius} onChange={(v) => patch('bendRadius', v)} min={5} max={80}
                    hint="Inside radius of the living-hinge corners" />
                )}
                <NumberField label="Spacing" value={cfg.laser.spacing} onChange={(spacing) => sub('laser', { spacing })} min={1} max={20}
                  hint="Gap between parts on the sheet" />
              </div>
            </More>
          </>
        ) : (
          <>
            <SelectField
              label="Printer"
              value={cfg.print.printer}
              options={PRINTERS.map((p) => ({ value: p.id, label: p.id === 'custom' ? p.label : `${p.label} · ${p.x}×${p.y}` }))}
              onChange={(printer) => {
                const p = PRINTERS.find((x) => x.id === printer)!;
                sub('print', printer === 'custom' ? { printer } : { printer, bedX: p.x, bedY: p.y, bedZ: p.z });
              }}
            />
            <OptionCards
              label="Section joints"
              value={cfg.print.joint}
              onChange={(joint) => sub('print', { joint })}
              options={[
                { value: 'flange', label: 'Bolted flanges', icon: JointIcons.flange },
                { value: 'inserts', label: 'Screws + inserts', icon: JointIcons.inserts },
                { value: 'tongue', label: 'Tongue & groove', icon: JointIcons.tongue },
                { value: 'finger', label: 'Fingers', icon: JointIcons.printFinger },
                { value: 'pins', label: 'Dowel pins', icon: JointIcons.pins },
              ]}
            />
            <OptionCards
              label="Wall corners"
              value={cfg.print.corners}
              onChange={(corners) => sub('print', { corners })}
              options={[
                { value: 'square', label: 'Square', icon: JointIcons.square },
                { value: 'rounded', label: 'Rounded', icon: JointIcons.rounded },
              ]}
            />
            <p className="hint">{PRINT_JOINT_HINTS[cfg.print.joint]}</p>
            <Windows cfg={cfg} set={set} />
            <More label="Bed and wall sizes">
              <div className="grid3">
                <NumberField label="X" value={cfg.print.bedX} onChange={(bedX) => sub('print', { bedX, printer: 'custom' })} min={80} />
                <NumberField label="Y" value={cfg.print.bedY} onChange={(bedY) => sub('print', { bedY, printer: 'custom' })} min={80} />
                <NumberField label="Z" value={cfg.print.bedZ} onChange={(bedZ) => sub('print', { bedZ, printer: 'custom' })} min={80} />
              </div>
              <div className="grid2">
                <NumberField label="Walls" value={cfg.print.wall} onChange={(wall) => sub('print', { wall })} min={2} max={10} step={0.2} />
                <NumberField label="Sides" value={cfg.print.side} onChange={(side) => sub('print', { side })} min={2} max={12} step={0.2} />
                {cfg.print.corners === 'rounded' && (
                  <NumberField label="Radius" value={cfg.bendRadius} onChange={(v) => patch('bendRadius', v)} min={5} max={80} />
                )}
              </div>
            </More>
          </>
        )}
        <Seams cfg={cfg} set={set} />
        <Labelled label="Supports inside">
          <Segmented
            value={String(cfg.supports)}
            options={[{ value: 'auto', label: 'Automatic' }, { value: '0', label: 'None' }, { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]}
            onChange={(v) => patch('supports', v === 'auto' ? 'auto' : Number(v))}
          />
        </Labelled>
        <p className="hint">{`Ribs between the side panels, shaped round the modules and power, that stiffen the floor, back and top and hold the rails up. Automatic adds them once a span passes ${maxSpan(cfg)} mm for this ${cfg.build === 'laser' ? `${cfg.laser.thickness} mm sheet` : 'print'}.`}</p>
      </Section>

      <Section title="Colour" defaultOpen={false}
        badge={[baseSwatch(cfg).label, Object.keys(cfg.colour.panels).length && `${Object.keys(cfg.colour.panels).length} painted`].filter(Boolean).join(' · ')}>
        <Colours cfg={cfg} set={set} brush={brush} setBrush={setBrush} />
      </Section>
    </div>
  );
}

const COLOUR_HINTS: Record<ColourKind, string> = {
  wood: 'Stains keep the grain; paint covers the faces and the cut edges.',
  acrylic: 'Each colour is cut from its own sheets: the cut sheets and shopping list split by colour.',
  print: 'The filament estimate on the shopping list splits by colour.',
};

/**
 * The case colour, for the material it's made of, and painting panels one by one in the 3D view.
 * Painting is a mode: while it's on, the swatches pick the brush instead of the case colour.
 */
function Colours({ cfg, set, brush, setBrush }: Props & { brush: string | null; setBrush: (value: string | null) => void }) {
  const kind = colourKind(cfg);
  const palette = PALETTES[kind];
  const painting = brush !== null;
  const base = baseSwatch(cfg);
  const current = painting ? brush : base.id;
  const pick = (value: string) => (painting ? setBrush(value) : set((c) => ({ ...c, colour: { ...c.colour, [kind]: value } })));
  const custom = current?.startsWith('#') ? current : null;
  const shown = readSwatch(kind, current ?? undefined) ?? base;
  // Painted panels whose colour exists for this material (others wait for their material to come back).
  const painted = Object.entries(cfg.colour.panels).filter(([key, v]) => readSwatch(key === 'rails' ? 'print' : kind, v));
  const clear = (key?: string) => set((c) => {
    const panels = { ...c.colour.panels };
    if (key) delete panels[key];
    else for (const [k] of painted) delete panels[k];
    return { ...c, colour: { ...c.colour, panels } };
  });
  return (
    <>
      <Segmented
        value={painting ? 'panels' : 'case'}
        options={[{ value: 'case', label: 'Whole case' }, { value: 'panels', label: 'Panel by panel' }]}
        onChange={(m) => setBrush(m === 'panels' ? (palette.find((s) => s.id !== base.id) ?? base).id : null)}
      />
      <div className="swatches" role="radiogroup" aria-label={painting ? 'Paint with' : 'Case colour'}>
        {palette.map((sw) => (
          <button key={sw.id} role="radio" aria-checked={current === sw.id} title={sw.label}
            className={`swatch ${current === sw.id ? 'on' : ''} ${(sw.opacity ?? 1) < 1 ? 'see' : ''} ${sw.glow ? 'glow' : ''} ${sw.natural ? 'natural' : ''}`}
            style={{ '--sw': sw.hex } as CSSProperties} onClick={() => pick(sw.id)} />
        ))}
        <label className={`swatch custom ${custom ? 'on' : ''}`} title="Your own colour" style={custom ? { '--sw': custom } as CSSProperties : undefined}>
          <input type="color" value={custom ?? base.hex} onChange={(e) => pick(e.target.value)} aria-label="Your own colour" />
        </label>
      </div>
      <p className="swatch-name">{painting ? 'Painting with ' : ''}<b>{shown.label}</b>{shown.id.startsWith('#') ? ` ${shown.hex}` : ''}</p>
      {painting && <p className="hint">Click a panel in the 3D view to paint it. Painting a panel the case colour clears it.</p>}
      {painted.length > 0 && (
        <div className="painted">
          {painted.map(([key, v]) => {
            const sw = readSwatch(key === 'rails' ? 'print' : kind, v)!;
            return (
              <div key={key} className="painted-row">
                <i className="swatch-dot" style={{ background: sw.hex }} />
                <span>{paintLabel(key)}</span>
                <span className="muted">{sw.label}</span>
                <button className="icon" onClick={() => clear(key)} aria-label={`Back to the case colour: ${paintLabel(key)}`} title="Back to the case colour">×</button>
              </div>
            );
          })}
          {painted.length > 1 && <button className="more-toggle" onClick={() => clear()}>Clear all</button>}
        </div>
      )}
      <p className="hint">{COLOUR_HINTS[kind]}</p>
    </>
  );
}

const RAIL_BADGE: Record<RailTypeId, string> = { vector: 'Doepfer / Vector', zrail: 'Z-Rails', printed: 'printed' };

const ACROSS: { value: PsuAlign; label: string }[] = [{ value: 'left', label: 'Left' }, { value: 'centre', label: 'Centre' }, { value: 'right', label: 'Right' }];

const BUS_PLACES: Record<Exclude<BusKind, 'none'>, { value: BusPlace; label: string }[]> = {
  perRow: [{ value: 'behind', label: 'Behind the row' }, { value: 'floor', label: 'On the floor' }],
  one: [{ value: 'floor', label: 'On the floor' }, { value: 'backWall', label: 'On the back wall' }],
};

/** A small label over a control that has none of its own (segmented buttons). */
/**
 * Import a rack from ModularGrid: paste its link (fetched through the local server) or drop the
 * rack page saved from the browser. Sets the width, rows and depths; the modules stay with the design.
 */
function RackImport({ cfg, set }: Props) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: string }>({});
  const [over, setOver] = useState(false);
  const load = (html: string, url: string) => {
    try {
      const rack = parseRackPage(html, url);
      set((c) => applyRack(c, rack));
      setState({ done: `Imported ${rack.name}: ${rack.hp} HP, ${rack.rows.length} row${rack.rows.length > 1 ? 's' : ''}, ${rack.modules.length} modules.` });
      setOpen(false);
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  };
  const fetchRack = async () => {
    const id = rackId(link);
    if (!id) return setState({ error: 'Paste a rack link, like modulargrid.net/e/racks/view/123456.' });
    setState({ busy: true });
    const url = `https://modulargrid.net/e/racks/view/${id}`;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}modulargrid/e/racks/view/${id}`);
      const html = await res.text();
      // Without the local server's proxy this comes back as the app's own page.
      if (!res.ok || !/modulargrid/i.test(html)) throw new Error('offline');
      load(html, url);
    } catch {
      setState({ error: "Couldn't fetch it from here. Open the rack on ModularGrid, save the page (⌘S or Ctrl+S) and drop the file below." });
    }
  };
  const readFile = (file: File | undefined) => file && file.text().then((t) => load(t, ''));
  const rack = cfg.rack;
  const placed = rack?.modules.filter((m) => cfg.rows.some((r) => r.id === m.rowId)) ?? [];
  const deepest = placed.reduce<typeof placed[number] | null>((a, m) => ((m.depth ?? 0) > (a?.depth ?? 0) ? m : a), null);
  const power = rackPower(placed);
  return (
    <div className="rack-import">
      {rack ? (
        <div className="rack-card">
          <div className="rack-top">
            <span className="rack-name">{rack.name}</span>
            {rack.url && <a href={rack.url} target="_blank" rel="noreferrer" className="rack-link">ModularGrid ↗</a>}
            <button className="icon" title="Forget the modules (keeps the layout)" aria-label="Forget the imported modules" onClick={() => set((c) => ({ ...c, rack: null }))}>×</button>
          </div>
          <p className="hint">
            {placed.length} modules{deepest?.depth ? ` · deepest ${deepest.depth} mm (${deepest.name})` : ''} · +12 V {power.plus12} mA · −12 V {power.minus12} mA{power.plus5 ? ` · +5 V ${power.plus5} mA` : ''}
          </p>
        </div>
      ) : null}
      <button className="more-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`more-chev ${open ? 'open' : ''}`}><UiIcon name="chevron" /></span> {rack ? 'Import another rack' : 'Import a rack from ModularGrid'}
      </button>
      <Collapse open={open}>
        <div className={`rack-drop ${over ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); readFile(e.dataTransfer.files[0]); }}>
          <div className="rack-link-row">
            <input className="text-input" placeholder="Rack link" value={link} onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchRack()} aria-label="ModularGrid rack link" />
            <button className="btn" disabled={state.busy} onClick={fetchRack}>{state.busy ? 'Fetching…' : 'Import'}</button>
          </div>
          <p className="hint">
            or drop the rack page saved from your browser here, or{' '}
            <label className="file-pick">choose the file<input type="file" accept=".html,.htm,text/html" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} /></label>.
            The rack must be public. Width, rows and depths come from the rack; undo brings back what you had.
          </p>
        </div>
      </Collapse>
      {state.error && <p className="hint warn-text" role="alert">{state.error}</p>}
      {state.done && !state.error && <p className="hint" role="status">{state.done}</p>}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field stack">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

/** Power supply and bus boards, each with its own kind, size and place. */
function Power({ cfg, set }: Props) {
  const psu = (value: Partial<CaseConfig['psu']>) => set((c) => ({ ...c, psu: { ...c.psu, ...value } }));
  const bus = (value: Partial<CaseConfig['bus']>) => set((c) => ({ ...c, bus: { ...c.bus, ...value } }));
  const busKind = cfg.bus.kind;
  return (
    <>
      <div className="group">
        <div className="group-head">Power supply</div>
        <Toggle label="Inside the case" checked={cfg.psu.enabled} onChange={(enabled) => psu({ enabled })} />
        {!cfg.psu.enabled && <p className="hint">Leave off for an external brick feeding a power module in a row.</p>}
        {cfg.psu.enabled && (
          <div className="indent">
            <SelectField
              label="Type"
              value={cfg.psu.preset}
              options={PSU_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              onChange={(preset) => {
                const p = PSU_PRESETS.find((x) => x.id === preset)!;
                psu(preset === 'custom' ? { preset } : { preset, w: p.w, d: p.d, h: p.h });
              }}
            />
            <div className="grid3">
              <NumberField label="W" value={cfg.psu.w} onChange={(w) => psu({ w, preset: 'custom' })} min={1} />
              <NumberField label="D" value={cfg.psu.d} onChange={(d) => psu({ d, preset: 'custom' })} min={1} />
              <NumberField label="H" value={cfg.psu.h} onChange={(h) => psu({ h, preset: 'custom' })} min={1} />
            </div>
            <Labelled label="Where">
              <Segmented<SupplyPlace>
                value={cfg.psu.place ?? 'floorBack'}
                options={[{ value: 'floorBack', label: 'Floor, back' }, { value: 'floorFront', label: 'Floor, front' }, { value: 'backWall', label: 'Back wall' }]}
                onChange={(place) => psu({ place })}
              />
            </Labelled>
            <Labelled label="Across the case">
              <Segmented<PsuAlign> value={cfg.psu.align ?? 'left'} options={ACROSS} onChange={(align) => psu({ align })} />
            </Labelled>
          </div>
        )}
      </div>
      <div className="group">
        <div className="group-head">Bus boards</div>
        <Segmented<BusKind>
          value={busKind}
          options={[{ value: 'none', label: 'None' }, { value: 'perRow', label: 'One per row' }, { value: 'one', label: 'One shared' }]}
          onChange={(kind) => bus(kind === 'none' || BUS_PLACES[kind].some((p) => p.value === cfg.bus.place) ? { kind } : { kind, place: BUS_PLACES[kind][0].value })}
        />
        {busKind === 'none' && <p className="hint">Flying bus cables, or the headers on the power supply itself.</p>}
        {busKind !== 'none' && (
          <div className="indent">
            <SelectField
              label="Type"
              value={cfg.bus.preset}
              options={BUS_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              onChange={(preset) => {
                const p = BUS_PRESETS.find((x) => x.id === preset)!;
                bus(preset === 'custom' ? { preset } : { preset, w: p.w, d: p.d, h: p.h });
              }}
            />
            <div className="grid3">
              <NumberField label="L" value={cfg.bus.w} onChange={(w) => bus({ w, preset: 'custom' })} min={1} />
              <NumberField label="W" value={cfg.bus.d} onChange={(d) => bus({ d, preset: 'custom' })} min={1} />
              <NumberField label="H" value={cfg.bus.h} onChange={(h) => bus({ h, preset: 'custom' })} min={1} />
            </div>
            <p className="hint">H is the whole stack: board, headers and standoffs.{cfg.bus.place === 'behind' ? ' Behind the row adds it to the case depth.' : ''}</p>
            <Labelled label="Where">
              <Segmented<BusPlace> value={cfg.bus.place} options={BUS_PLACES[busKind]} onChange={(place) => bus({ place })} />
            </Labelled>
            <Labelled label="Across the case">
              <Segmented<PsuAlign> value={cfg.bus.align} options={ACROSS} onChange={(align) => bus({ align })} />
            </Labelled>
          </div>
        )}
      </div>
    </>
  );
}

const PRINT_JOINT_HINTS: Record<CaseConfig['print']['joint'], string> = {
  flange: 'Comes apart. Sections bolt together through lugs inside the walls with M3 bolts and nuts.',
  inserts: 'Comes apart, easiest to put together. Screws go into brass heat-set inserts melted into lugs inside the walls: no nuts to hold, and the threads stand up to taking it apart again and again.',
  tongue: `Glued, clean outside. A tongue round the walls slots into a groove in the next section: the most glue area and the stiffest seam. Needs ${TONGUE_MIN_WALL} mm walls.`,
  finger: 'Glued, clean outside. Fingers in the walls interlock with notches in the next section, so the seam lines itself up and resists twisting. Any wall thickness.',
  pins: 'Glued, clean outside, simplest to print. Filament pins in holes round the walls line the sections up; the glued seam faces hold them. Weakest of the glued joints.',
};

const HANDLE_BADGE: Record<CaseConfig['handles']['style'], string> = { none: '', cutout: 'hand-holds', boltOn: 'bolt-on' };

const HANDLE_HINTS: Record<CaseConfig['handles']['style'], string> = {
  none: 'Something to carry the case by: a slot cut through each side panel, or holes for a bought handle.',
  cutout: 'A rounded slot cut through each side panel to lift the case by. It goes as high on the panel as it can, clear of the rails, joints, modules and power; if it doesn\'t fit, a warning offers a smaller one.',
  boltOn: 'Two holes through each side panel for a bought handle (a cabinet or case handle), screwed on from outside with M4 screws. Handles go on the shopping list.',
};

const SEAM_OPTIONS: { value: SeamPlace; label: string }[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'both', label: 'Both ends (symmetric)' },
  { value: 'even', label: 'Evenly spaced' },
  { value: 'left', label: 'Left end' },
  { value: 'right', label: 'Right end' },
  { value: 'custom', label: 'Where I put them' },
];

/**
 * Where seams go across the width when a wall (laser) or the body (print) is longer than the sheet
 * or bed: a choice of placements, or the user's own positions from the left inside face.
 */
const SHAPE_LABELS: Record<WindowShape, string> = { none: 'None', diamond: 'Diamonds', slot: 'Slots', hex: 'Honeycomb', circle: 'Circles' };

/**
 * Windows through the panels, laser cut or printed (each keeps its own): a preset, or each panel's
 * own shape, size and bar. Upright printed panels (floor, back, front, top) only offer shapes
 * that print without support; laser panels are flat sheets, so any shape.
 */
function Windows({ cfg, set }: { cfg: CaseConfig; set: (fn: (c: CaseConfig) => CaseConfig) => void }) {
  const specs = windowSpecs(cfg);
  const laser = cfg.build === 'laser';
  const setSpecs = (next: Partial<Record<WindowPanel, WindowSpec>>) =>
    set((c) => (c.build === 'laser' ? { ...c, laser: { ...c.laser, windows: next } } : { ...c, print: { ...c.print, windows: next } }));
  const same = (a: Partial<Record<WindowPanel, WindowSpec>>, b: Partial<Record<WindowPanel, WindowSpec>>) => JSON.stringify(a) === JSON.stringify(b);
  const preset = WINDOW_PRESETS.find((x) => same(x.specs, specs));
  const count = Object.keys(specs).length;
  return (
    <div className="windows">
      <div className="field-label">Windows</div>
      <div className="chip-row">
        {WINDOW_PRESETS.map((x) => (
          <button key={x.id} className={`chip ${preset?.id === x.id ? 'on' : ''}`} title={laser ? x.laserHint : x.hint} onClick={() => setSpecs(x.specs)}>{x.label}</button>
        ))}
        {!preset && <span className="chip on" aria-disabled>Custom</span>}
      </div>
      <p className="hint">
        {preset ? `${laser ? preset.laserHint : preset.hint}.` : `${count} panel${count === 1 ? '' : 's'} windowed.`}{' '}
        {laser
          ? 'Windows keep a solid border and bars, and stay clear of seams, dovetails, tabs, slots, hinges, rail holes and fixings. More, smaller windows mean more cutting.'
          : 'Windows keep a solid border and bars, stay clear of seams, rails and fixings, and upright panels only get shapes that print without support. Bigger windows print faster; small ones save more plastic.'}
      </p>
      <More label="Each panel">
        {WINDOW_PANELS.map((pnl) => {
          const spec = specs[pnl.id];
          const shapes = shapesFor(cfg.build, pnl.id);
          const change = (patch: Partial<WindowSpec>) => {
            const base: WindowSpec = spec ?? { shape: pnl.side || laser ? 'hex' : 'diamond', size: pnl.side ? 26 : 40, bar: 6 };
            const next = { ...base, ...patch };
            const all = { ...specs };
            if (next.shape === 'none') delete all[pnl.id];
            else all[pnl.id] = next;
            setSpecs(all);
          };
          return (
            <div key={pnl.id} className="window-panel">
              <SelectField label={pnl.label} value={spec?.shape ?? 'none'} options={shapes.map((v) => ({ value: v, label: SHAPE_LABELS[v] }))} onChange={(shape) => change({ shape })} />
              {spec && (
                <div className="grid2">
                  <NumberField label="Size" value={spec.size} min={8} max={80} onChange={(size) => change({ size })} hint={spec.shape === 'slot' ? 'Slot width (they are three times as long)' : 'Across each window'} />
                  <NumberField label="Bars" value={spec.bar} min={MIN_BAR} max={20} onChange={(bar) => change({ bar })} hint={`Solid plastic between windows; at least ${minBarFor(spec)} mm for windows this size`} />
                </div>
              )}
            </div>
          );
        })}
      </More>
    </div>
  );
}

function Seams({ cfg, set }: { cfg: CaseConfig; set: (fn: (c: CaseConfig) => CaseConfig) => void }) {
  const W = cfg.hp * 5.08 + cfg.widthClearance;
  const seams = (change: Partial<CaseConfig['seams']>) => set((c) => ({ ...c, seams: { ...c.seams, ...change } }));
  const at = cfg.seams.at;
  const setAt = (list: number[]) => seams({ at: list });
  return (
    <>
      <SelectField label="Seams" value={cfg.seams.place} options={SEAM_OPTIONS}
        onChange={(place) => seams(place === 'custom' && !at.length ? { place, at: [Math.round(W / 2)] } : { place })} />
      <p className="hint">
        {cfg.build === 'laser'
          ? 'Where walls longer than the sheet are cut across the width and joined with dovetails. Automatic puts the seam near one end, where a wall carries least load.'
          : 'Where the body is cut into sections across the width. Automatic spaces them evenly.'}
      </p>
      {cfg.seams.place === 'custom' && (
        <div className="seam-list">
          {at.map((x, i) => (
            <div key={i} className="seam-row">
              <NumberField label={`Seam ${i + 1}`} value={x} min={40} max={Math.floor(W - 40)} unit="mm"
                onChange={(v) => setAt(at.map((y, k) => (k === i ? v : y)))} />
              <button className="chip" onClick={() => setAt(at.filter((_, k) => k !== i))} aria-label={`Remove seam ${i + 1}`}>×</button>
            </div>
          ))}
          <button className="chip" onClick={() => setAt([...at, Math.round(Math.min(W - 40, (at.length ? Math.max(...at) : 0) + W / (at.length + 2)))])}>
            + Add a seam
          </button>
          <p className="hint">{`From the left inside face (the case is ${W.toFixed(0)} mm inside). Mirror them about ${(W / 2).toFixed(0)} mm for a symmetric case.`}</p>
        </div>
      )}
    </>
  );
}

/** Row cards: format and angle up front, depth and gap behind a toggle. */
const PLACES: { value: CutoutPlace; label: string }[] = [
  { value: 'back', label: 'Back' }, { value: 'left', label: 'Left side' }, { value: 'right', label: 'Right side' },
];

/** Power inlet, switch, connectors and cable slots, each on the back wall or a side panel. */
function Cutouts({ cfg, set }: Props) {
  const setCut = (id: string, value: Partial<Cutout>) =>
    set((c) => ({ ...c, cutouts: c.cutouts.map((x) => (x.id === id ? { ...x, ...value } : x)) }));
  const add = (type: CutoutType) =>
    set((c) => {
      // New back-wall cut-outs go to the right of the last one.
      const back = c.cutouts.filter((x) => x.place === 'back');
      const x = back.length ? Math.max(...back.map((b) => b.x)) + 45 : 30;
      const spec = CONNECTORS[type];
      return { ...c, cutouts: [...c.cutouts, { id: newCutoutId(), type, place: 'back', x, w: spec.w, h: spec.h }] };
    });
  const types = Object.keys(CONNECTORS) as CutoutType[];

  return (
    <div className="rows">
      {cfg.cutouts.map((cut) => {
        const spec = CONNECTORS[cut.type];
        const fields = (cut.place === 'back' ? 1 : 0) + (spec.sized ? (spec.shape === 'round' ? 1 : 2) : 0);
        return (
          <div className="row-card" key={cut.id}>
            <div className="row-top">
              <select className="cut-type" aria-label="Cut-out type" value={cut.type}
                onChange={(e) => {
                  const type = e.target.value as CutoutType;
                  setCut(cut.id, { type, w: CONNECTORS[type].w, h: CONNECTORS[type].h });
                }}>
                {types.map((t) => <option key={t} value={t}>{CONNECTORS[t].label}</option>)}
              </select>
              <span className="row-actions">
                <button className="icon" onClick={() => set((c) => ({ ...c, cutouts: c.cutouts.filter((x) => x.id !== cut.id) }))} title="Remove cut-out">×</button>
              </span>
            </div>
            <Segmented value={cut.place} options={PLACES} onChange={(place) => setCut(cut.id, { place })} />
            {fields > 0 && (
              <div className={fields === 3 ? 'grid3' : 'grid2'}>
                {cut.place === 'back' && (
                  <NumberField label="From left" value={cut.x} onChange={(x) => setCut(cut.id, { x })} min={0}
                    hint="Centre, from the left side as you face the front" />
                )}
                {spec.sized && spec.shape === 'round' && <NumberField label="Ø" value={cut.w} onChange={(w) => setCut(cut.id, { w, h: w })} min={2} max={60} step={0.5} />}
                {spec.sized && spec.shape !== 'round' && (
                  <>
                    <NumberField label="W" value={cut.w} onChange={(w) => setCut(cut.id, { w })} min={3} max={200} />
                    <NumberField label="H" value={cut.h} onChange={(h) => setCut(cut.id, { h })} min={3} max={100} />
                  </>
                )}
              </div>
            )}
            {cut.place !== 'back' && <p className="hint">Placed low towards the back, clear of joints and rails.</p>}
            {spec.note && <p className="hint">{spec.note}</p>}
          </div>
        );
      })}
      <div className="chips">
        <button className="chip add" onClick={() => add('iec')}>+ Power inlet</button>
        <button className="chip add" onClick={() => add('switch')}>+ Switch</button>
        <button className="chip add" onClick={() => add('midi')}>+ Connector</button>
        <button className="chip add" onClick={() => add('slot')}>+ Cable slot</button>
      </div>
    </div>
  );
}

function Rows({ cfg, set }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const setRow = (id: string, value: Partial<RowConfig>) =>
    set((c) => ({ ...c, rows: c.rows.map((r) => (r.id === id ? { ...r, ...value } : r)) }));
  const moveRow = (i: number, d: -1 | 1) =>
    set((c) => {
      const rows = [...c.rows];
      [rows[i], rows[i + d]] = [rows[i + d], rows[i]];
      return { ...c, rows };
    });
  const addRow = (format: RowFormatId) =>
    set((c) => {
      const prev = c.rows[c.rows.length - 1];
      return { ...c, rows: [...c.rows, { id: newRowId(), format, angle: prev ? prev.angle : 10, gapBefore: 0 }] };
    });

  return (
    <div className="rows">
      <div className="rows-head">
        <span>Rows, front to back</span>
        <span className="muted">{cfg.rows.reduce((a, r) => a + (r.format === '3U' ? 3 : 1), 0)}U total</span>
      </div>
      {cfg.rows.map((r, i) => {
        const open = expanded === r.id;
        const extras = [r.depth !== undefined && `${r.depth} mm deep`, r.gapBefore > 0 && `${r.gapBefore} mm gap`].filter(Boolean).join(' · ');
        return (
          <div className="row-card" key={r.id}>
            <div className="row-top">
              <span className="row-num">{i + 1}</span>
              <Segmented
                value={r.format}
                options={(Object.keys(ROW_FORMATS) as RowFormatId[]).map((f) => ({ value: f, label: f }))}
                onChange={(format) => setRow(r.id, { format })}
              />
              {extras && !open && <span className="row-extras">{extras}</span>}
              <span className="row-actions">
                <button className={`icon ${open ? 'on' : ''}`} onClick={() => setExpanded(open ? null : r.id)} title="Depth and gap for this row" aria-expanded={open}>⋯</button>
                <button className="icon" disabled={i === 0} onClick={() => moveRow(i, -1)} title="Move towards the front">↑</button>
                <button className="icon" disabled={i === cfg.rows.length - 1} onClick={() => moveRow(i, 1)} title="Move towards the back">↓</button>
                <button className="icon" disabled={cfg.rows.length === 1} onClick={() => set((c) => ({ ...c, rows: c.rows.filter((x) => x.id !== r.id) }))} title="Remove row">×</button>
              </span>
            </div>
            <NumberField label="Angle" value={r.angle} onChange={(angle) => setRow(r.id, { angle })} min={0} max={MAX_ROW_ANGLE} unit="°" slider
              hint={r.angle > 90 ? 'Past 90° the top of the row leans towards you, for a row above eye level' : undefined} />
            {open && (
              <>
                <div className="row-depth">
                  <NumberField label="Depth" value={r.depth ?? cfg.moduleDepth} onChange={(depth) => setRow(r.id, { depth })} min={20} max={160} slider
                    hint="Module depth for this row only" />
                  {r.depth !== undefined && (
                    <button className="icon" title="Use the case-wide depth" onClick={() => setRow(r.id, { depth: undefined })}>↺</button>
                  )}
                </div>
                {i > 0 && (
                  <NumberField label="Gap before" value={r.gapBefore} onChange={(gapBefore) => setRow(r.id, { gapBefore })} min={0} max={200} slider
                    hint="Covered filler strip between this row and the previous one" />
                )}
              </>
            )}
          </div>
        );
      })}
      <div className="chips">
        <button className="chip add" onClick={() => addRow('3U')}>+ 3U row</button>
        <button className="chip add" onClick={() => addRow('1U')}>+ 1U row</button>
      </div>
    </div>
  );
}
