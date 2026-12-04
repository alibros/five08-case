import { animated, useSpring, useTransition } from '@react-spring/web';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { download, exportZip } from './export/files';
import { applyPatch, DEFAULT_CONFIG, mergeConfig, type CaseConfig, type Fix } from './model/config';
import { paintPanel } from './model/colours';
import { Controls } from './ui/Controls';
import { GuideView } from './ui/GuideView';
import { UiIcon } from './ui/uiIcons';
import { Collapse, Pop } from './ui/motion';
import { SPRING, useDismiss } from './ui/spring';
import { PrintPartsView, RailPartsNote, SheetsView } from './ui/OutputView';
import { EngraveView } from './ui/EngraveView';
import { ProfileView } from './ui/ProfileView';
import { useDesign } from './useDesign';
import { useHistory } from './useHistory';
import { useTheme } from './useTheme';
import './App.css';

const Viewer3D = lazy(() => import('./ui/Viewer3D'));

const STORAGE_KEY = 'five08-case:config';
/** Where the design was kept before the app joined Five08; read once, then left alone. */
const OLD_STORAGE_KEY = 'eurorack-case-config-v1';

const toBase64Url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

function loadConfig(): CaseConfig {
  const hash = new URLSearchParams(location.hash.slice(1)).get('c');
  if (hash) {
    try {
      const cfg = mergeConfig(JSON.parse(fromBase64Url(hash)));
      history.replaceState(null, '', location.pathname + location.search);
      return cfg;
    } catch {
      // Broken link: fall through to the saved config.
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY);
    if (raw) return mergeConfig(JSON.parse(raw));
  } catch {
    // Storage blocked or bad JSON: start from defaults.
  }
  return DEFAULT_CONFIG;
}

type Tab = '3d' | 'profile' | 'output' | 'engrave' | 'guide';
const ALL_TABS: Tab[] = ['3d', 'profile', 'output', 'engrave', 'guide'];
const TAB_LABELS: Record<Tab, string> = { '3d': '3D view', profile: 'Side profile', output: 'Cut sheets', engrave: 'Engrave', guide: 'Build guide' };
/** Engraving is laser-only for now. */
const tabsFor = (cfg: CaseConfig) => ALL_TABS.filter((t) => t !== 'engrave' || cfg.build === 'laser');

/** Share links leave photos out: they would make the link enormous. */
function shareable(cfg: CaseConfig): { cfg: CaseConfig; dropped: number } {
  const keep = Object.fromEntries(Object.entries(cfg.engrave.assets).filter(([, a]) => a.type !== 'raster'));
  const dropped = Object.keys(cfg.engrave.assets).length - Object.keys(keep).length;
  return { cfg: dropped ? { ...cfg, engrave: { ...cfg.engrave, assets: keep } } : cfg, dropped };
}

export default function App() {
  const hist = useHistory(loadConfig);
  const cfg = hist.value;
  const [chosenTab, setTab] = useState<Tab>('3d');
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  // The colour being painted onto panels in the 3D view, or null.
  const [brush, setBrush] = useState<string | null>(null);
  const startPainting = useCallback((value: string | null) => {
    setBrush(value);
    if (value) setTab('3d');
  }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  const { design, error, busy } = useDesign(cfg);
  const theme = useTheme();
  const tabs = tabsFor(cfg);
  // Leaving laser cutting closes the Engrave tab.
  const tab = tabs.includes(chosenTab) ? chosenTab : '3d';

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // Not critical.
    }
  }, [cfg]);

  // Number keys switch tabs when you're not typing in a field.
  const tabKeys = tabs.join(',');
  useEffect(() => {
    const list = tabKeys.split(',') as Tab[];
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) && (el as HTMLInputElement).type !== 'range')) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < list.length) setTab(list[i]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabKeys]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  // Exports use the design that matches the current settings.
  const current = design && !busy ? design : null;

  const onExport = async () => {
    if (!current) return;
    setExporting(true);
    try {
      const blob = await exportZip(cfg, current);
      const kind = cfg.build === 'laser' ? 'laser' : 'print';
      download(blob, `eurorack-${cfg.hp}hp-${cfg.rows.length}row-${kind}.zip`);
    } finally {
      setExporting(false);
    }
  };

  const onShare = async () => {
    const share = shareable(cfg);
    const url = `${location.origin}${location.pathname}#c=${toBase64Url(JSON.stringify(share.cfg))}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast(share.dropped ? `Link copied (without ${share.dropped} photo${share.dropped > 1 ? 's' : ''}: save the design to keep them)` : 'Link copied');
    } catch {
      window.prompt('Copy this link', url);
    }
  };

  const onFix = (fix: Fix) => {
    hist.set((c) => applyPatch(c, fix.patch));
    setToast(`${fix.label} · ⌘Z to undo`);
  };

  const onOpen = async (file: File | undefined) => {
    if (!file) return;
    try {
      const next = mergeConfig(JSON.parse(await file.text()));
      hist.set(() => next);
      setToast(`Opened ${file.name}`);
    } catch {
      setToast("That file isn't a case config");
    }
  };

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="/" aria-label="Five08 home: all tools">
          <img src={`${import.meta.env.BASE_URL}five08-logo.svg`} width={120} height={40} alt="FIVE08" />
          <span className="brand-name"><span>Eurorack</span><b>Case</b><span>Designer</span></span>
        </a>
        {design && (
          <div className="stats">
            <span className={`led ${busy ? 'busy' : ''}`} role="status" aria-label={busy ? 'Updating' : 'Up to date'} title={busy ? 'Updating…' : 'Up to date'} />
            <span className="stat"><small>Width</small><b>{cfg.hp}</b><em>HP</em></span>
            <span className="stat"><small>Height</small><b>{cfg.rows.reduce((a, r) => a + (r.format === '3U' ? 3 : 1), 0)}</b><em>U</em></span>
            <span className="stat"><small>W × D × H</small><b>{design.stats.width.toFixed(0)}×{design.stats.depth.toFixed(0)}×{design.stats.height.toFixed(0)}</b><em>mm</em></span>
            <span className="stat"><small>Rails</small><b>{design.stats.railLength.toFixed(1)}</b><em>mm</em></span>
          </div>
        )}
        <div className="top-actions">
          <div className="btn-group">
            <button className="btn ghost icon-btn" onClick={hist.undo} disabled={!hist.canUndo} title="Undo (⌘Z)" aria-label="Undo"><UiIcon name="undo" /></button>
            <button className="btn ghost icon-btn" onClick={hist.redo} disabled={!hist.canRedo} title="Redo (⇧⌘Z)" aria-label="Redo"><UiIcon name="redo" /></button>
          </div>
          <button className="btn ghost icon-btn" onClick={theme.cycle} title={`Theme: ${theme.choice} (click to change)`} aria-label={`Theme: ${theme.choice}`}>
            <UiIcon name={theme.choice} />
          </button>
          <FileMenu
            onSave={() => download(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }), `eurorack-${cfg.hp}hp.case.json`)}
            onOpen={() => fileInput.current?.click()}
            onShare={onShare}
            onReset={() => hist.set(() => DEFAULT_CONFIG)}
          />
          <button className="btn primary" disabled={!current || exporting} onClick={onExport}>
            {exporting ? 'Packing…' : cfg.build === 'laser' ? 'Download laser files' : 'Download STL files'}
          </button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { onOpen(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </header>

      <aside className="side">
        <Controls cfg={cfg} set={hist.set} brush={brush} setBrush={startPainting} />
      </aside>

      <main className="main">
        <Tabs tabs={tabs} tab={tab} setTab={setTab} label={(t) => (t === 'output' ? (cfg.build === 'laser' ? 'Cut sheets' : 'Print parts') : TAB_LABELS[t])} />
        <div className="stage" key={tab}>
          {busy && design && <div className="busy-bar" aria-hidden />}
          {!design && !error && <div className="placeholder">Loading geometry engine…</div>}
          {error && <div className="placeholder error">Couldn't build this case: {error}</div>}
          {design && !error && (
            <>
              {tab === '3d' && (
                <Suspense fallback={<div className="placeholder">Loading 3D view…</div>}>
                  <Viewer3D design={design} cfg={cfg} brush={brush} onDonePainting={() => setBrush(null)}
                    onPaint={(paint) => brush && hist.set((c) => paintPanel(c, paint, brush))} />
                </Suspense>
              )}
              {tab === 'profile' && <ProfileView design={design} cfg={cfg} />}
              {tab === 'output' && (design.sheets.length ? (
                <>
                  <SheetsView cfg={cfg} design={design} />
                  <RailPartsNote cfg={cfg} design={design} />
                </>
              ) : <PrintPartsView cfg={cfg} design={design} />)}
              {tab === 'engrave' && <EngraveView cfg={cfg} set={hist.set} design={design} onToast={setToast} />}
              {tab === 'guide' && <GuideView cfg={cfg} design={design} />}
            </>
          )}
        </div>
        {design && (design.warnings.length > 0 || design.notes.length > 0) && (
          <div className="messages">
            {design.warnings.map((w, i) => (
              <div key={`w${i}`} className="msg warn">
                <span>{w.text}</span>
                {w.fix && (
                  <button className="fix-btn" disabled={busy} onClick={() => onFix(w.fix!)} title="Apply this change (undo brings it back)">
                    <UiIcon name="fix" /><span>{w.fix.label}</span>
                  </button>
                )}
              </div>
            ))}
            {design.notes.length > 0 && (
              <button className="notes-toggle" onClick={() => setShowNotes(!showNotes)} aria-expanded={showNotes}>
                <span className={`more-chev ${showNotes ? 'open' : ''}`}><UiIcon name="chevron" /></span> {design.notes.length} note{design.notes.length === 1 ? '' : 's'}
              </button>
            )}
            <Collapse open={showNotes}>
              <div className="notes">{design.notes.map((n, i) => <div key={`n${i}`} className="msg note">{n}</div>)}</div>
            </Collapse>
          </div>
        )}
      </main>
      <Toast text={toast} />
    </div>
  );
}

function FileMenu({ onSave, onOpen, onShare, onReset }: { onSave: () => void; onOpen: () => void; onShare: () => void; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="menu" ref={ref}>
      <button className="btn ghost" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        File <span className={`menu-chev ${open ? 'open' : ''}`}><UiIcon name="chevron" /></span>
      </button>
      <Pop show={open} className="menu-list" role="menu">
        <button role="menuitem" onClick={pick(onSave)}>Save design<small>Download a .case.json file</small></button>
        <button role="menuitem" onClick={pick(onOpen)}>Open design…</button>
        <button role="menuitem" onClick={pick(onShare)}>Copy share link<small>The link holds the whole design</small></button>
        <hr />
        <button role="menuitem" onClick={pick(onReset)}>Start over<small>Undo brings it back</small></button>
      </Pop>
    </div>
  );
}

/** Tab bar with an underline that slides to the selected tab. */
function Tabs({ tabs, tab, setTab, label }: { tabs: Tab[]; tab: Tab; setTab: (t: Tab) => void; label: (t: Tab) => string }) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [bar, api] = useSpring(() => ({ x: 0, width: 0, config: SPRING }));
  const placed = useRef(false);
  const text = tabs.map(label).join('|');
  useLayoutEffect(() => {
    const place = () => {
      const el = refs.current[tab];
      if (!el) return;
      api.start({ x: el.offsetLeft, width: el.offsetWidth, immediate: !placed.current });
      placed.current = true;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [tab, text, api]);
  return (
    <nav className="tabs" role="tablist">
      {tabs.map((t, i) => (
        <button key={t} ref={(el) => { refs.current[t] = el; }} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''}
          onClick={() => setTab(t)} title={`Press ${i + 1}`}>
          <kbd aria-hidden>{i + 1}</kbd>{label(t)}
        </button>
      ))}
      <animated.span className="tab-bar" style={bar} aria-hidden />
    </nav>
  );
}

/** Short confirmation that slides up from the bottom and fades away. */
function Toast({ text }: { text: string | null }) {
  const transitions = useTransition(text, {
    from: { opacity: 0, y: 12 },
    enter: { opacity: 1, y: 0 },
    leave: { opacity: 0, y: 6 },
    config: SPRING,
  });
  return transitions((style, t) => t && <animated.div className="toast" role="status" style={style}>{t}</animated.div>);
}
