import { useState, type CSSProperties, type ReactNode } from 'react';
import { UiIcon } from './uiIcons';
import { Collapse } from './motion';

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  slider?: boolean;
  hint?: string;
}

export function NumberField({ label, value, onChange, min, max, step = 1, unit = 'mm', slider, hint }: NumberFieldProps) {
  return (
    <label className="field" title={hint}>
      <span className={`field-label ${hint ? 'has-hint' : ''}`}>{label}</span>
      <span className="field-input">
        {slider && min !== undefined && max !== undefined && (
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-label={label}
            style={{ '--pct': `${((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100}%` } as CSSProperties}
            onChange={(e) => onChange(Number(e.target.value))}
          />
        )}
        <span className="num">
          <NumInput value={value} onChange={onChange} min={min} max={max} step={step} />
          {unit && <em>{unit}</em>}
        </span>
      </span>
    </label>
  );
}

/**
 * A number box that lets you type freely: values inside the range apply as you
 * type, anything else waits until you press Enter or leave the box, then clamps.
 */
export function NumInput({ value, onChange, min, max, step = 1, integer, ...rest }: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const lo = min ?? -Infinity;
  const hi = max ?? Infinity;
  const parse = (text: string) => {
    const v = Number(text);
    if (text.trim() === '' || !Number.isFinite(v)) return null;
    return integer ? Math.round(v) : v;
  };
  const commit = () => {
    if (draft === null) return;
    const v = parse(draft);
    if (v !== null) onChange(Math.min(hi, Math.max(lo, v)));
    setDraft(null);
  };
  return (
    <input
      {...rest}
      type="number"
      inputMode="decimal"
      value={draft ?? (Number.isFinite(value) ? Math.round(value * 1000) / 1000 : '')}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = parse(e.target.value);
        if (v !== null && v >= lo && v <= hi) onChange(v);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}

export function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Section({ title, children, defaultOpen = true, badge }: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** Short summary shown while collapsed, e.g. "lid · handles". */
  badge?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`section ${open ? 'open' : ''}`}>
      <button className="section-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{title}</span>
        {!open && badge && <span className="section-badge">{badge}</span>}
        <span className="chev"><UiIcon name="chevron" /></span>
      </button>
      <Collapse open={open}><div className="section-body">{children}</div></Collapse>
    </section>
  );
}

/** "More options" disclosure for settings most people never need to touch. */
export function More({ children, label = 'More options' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`more ${open ? 'open' : ''}`}>
      <button className="more-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="more-chev"><UiIcon name="chevron" /></span> {label}
      </button>
      <Collapse open={open}><div className="more-body">{children}</div></Collapse>
    </div>
  );
}

export interface CardOption<T extends string> {
  value: T;
  label: string;
  icon: ReactNode;
  title?: string;
}

/** A row of small picture cards; reads faster than a dropdown for visual choices. */
export function OptionCards<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: CardOption<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="cards-field">
      <span className="field-label">{label}</span>
      <div className="cards" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        {options.map((o) => (
          <button key={o.value} role="radio" aria-checked={value === o.value} title={o.title}
            className={`card ${value === o.value ? 'on' : ''}`} onClick={() => onChange(o.value)}>
            <svg viewBox="0 0 40 28" aria-hidden>{o.icon}</svg>
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
