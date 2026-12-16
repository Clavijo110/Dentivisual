import { useId, useState, type ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

export function IconBtn(props: {
  icon: LucideIcon;
  label: string;
  kbd?: string;
  tip?: 'right' | 'bottom' | 'left' | 'top';
  active?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  onClick?: () => void;
  className?: string;
  size?: number;
  testId?: string;
}) {
  const { icon: Icon, label, kbd, tip = 'bottom', active, disabled, pressed, onClick, className = '', size = 18, testId } = props;
  return (
    <button
      type="button"
      className={`ibtn ${active ? 'is-active' : ''} ${className}`}
      aria-label={label}
      aria-pressed={pressed ?? (active !== undefined ? active : undefined)}
      data-tip={kbd ? `${label}  ${kbd}` : label}
      data-tip-pos={tip}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={size} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  const { label, value, min, max, step = 0.01, onChange, format, disabled, testId } = props;
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format ? format(value) : value.toFixed(2)}</output>
      </div>
      <input
        id={id}
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        data-testid={testId}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
  icon?: LucideIcon;
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  columns?: number;
  caption?: string;
  testId?: string;
}) {
  const { label, value, options, onChange, columns, caption, testId } = props;
  return (
    <div className="field">
      {caption && <span className="field-label" aria-hidden="true">{caption}</span>}
    <div
      className="seg"
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, 1fr)`, gridAutoFlow: 'row' } : undefined}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          className={`seg-opt ${value === o.value ? 'is-on' : ''}`}
          title={o.hint}
          data-value={o.value}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon size={14} strokeWidth={1.7} aria-hidden="true" />}
          {o.label}
        </button>
      ))}
    </div>
    </div>
  );
}

export function Switch(props: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean; testId?: string }) {
  const id = useId();
  return (
    <div className="switch-row">
      <label htmlFor={id}>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={props.checked}
        disabled={props.disabled}
        data-testid={props.testId}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </div>
  );
}

export function Select<T extends string>(props: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  testId?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {props.label}
      </label>
      <select id={id} className="select" value={props.value} data-testid={props.testId} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Section(props: { title: string; children: ReactNode; defaultOpen?: boolean; aside?: ReactNode }) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const id = useId();
  return (
    <section className="sect">
      <header>
        <button type="button" className="sect-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <ChevronRight size={14} className={open ? 'rot' : ''} aria-hidden="true" />
          {props.title}
        </button>
        {props.aside}
      </header>
      {open && <div id={id} className="sect-body">{props.children}</div>}
    </section>
  );
}

export function Button(props: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  icon?: LucideIcon;
  disabled?: boolean;
  testId?: string;
  title?: string;
  small?: boolean;
}) {
  const { children, onClick, variant = 'ghost', icon: Icon, disabled, testId, title, small } = props;
  return (
    <button type="button" className={`btn btn-${variant} ${small ? 'btn-sm' : ''}`} onClick={onClick} disabled={disabled} data-testid={testId} title={title}>
      {Icon && <Icon size={15} strokeWidth={1.7} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('es');
}

export function fmtCompact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '')} k`;
  return String(Math.round(n));
}

export function fmtBytes(b: number): string {
  if (b >= 1048576) return `${(b / 1048576).toFixed(b >= 1e8 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}
