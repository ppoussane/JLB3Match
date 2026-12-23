import { type ButtonHTMLAttributes, type ChangeEvent, type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, errorMessage } from '../api';
import { num } from '../lib/format';
import { Link } from '../router';

// ---------------------------------------------------------------- toasts

type ToastKind = 'ok' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}
let toastSeq = 0;
const toastSubs = new Set<(t: ToastItem[]) => void>();
let toasts: ToastItem[] = [];

export function toast(text: string, kind: ToastKind = 'ok'): void {
  const item = { id: ++toastSeq, kind, text };
  toasts = [...toasts.slice(-3), item];
  for (const s of toastSubs) s(toasts);
  setTimeout(
    () => {
      toasts = toasts.filter((t) => t.id !== item.id);
      for (const s of toastSubs) s(toasts);
    },
    kind === 'error' ? 7000 : 3500,
  );
}

export const toastError = (e: unknown): void => toast(errorMessage(e), 'error');

export function Toasts() {
  const [items, setItems] = useState<ToastItem[]>(toasts);
  useEffect(() => {
    toastSubs.add(setItems);
    return () => {
      toastSubs.delete(setItems);
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- confirm dialog

interface ConfirmOpts {
  title: string;
  message?: ReactNode;
  confirm?: string;
  danger?: boolean;
}
let openConfirm: ((o: ConfirmOpts, done: (ok: boolean) => void) => void) | null = null;

/** Asks a yes/no question in a modal. */
export function confirmDialog(o: ConfirmOpts): Promise<boolean> {
  return new Promise((resolve) => {
    if (openConfirm) openConfirm(o, resolve);
    else resolve(window.confirm(o.title));
  });
}

export function ConfirmHost() {
  const [state, setState] = useState<{ o: ConfirmOpts; done: (ok: boolean) => void } | null>(null);
  useEffect(() => {
    openConfirm = (o, done) => setState({ o, done });
    return () => {
      openConfirm = null;
    };
  }, []);
  if (!state) return null;
  const close = (ok: boolean): void => {
    state.done(ok);
    setState(null);
  };
  return (
    <Modal title={state.o.title} onClose={() => close(false)} small>
      {state.o.message && <div className="confirm-message">{state.o.message}</div>}
      <div className="modal-actions">
        <Button onClick={() => close(false)}>Cancel</Button>
        <Button kind={state.o.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
          {state.o.confirm ?? 'OK'}
        </Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- basics

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  kind = 'secondary',
  small,
  busy,
  children,
  ...rest
}: { kind?: ButtonKind; small?: boolean; busy?: boolean; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={`btn btn-${kind}${small ? ' btn-small' : ''} ${rest.className ?? ''}`}>
      {busy && <span className="spinner spinner-inline" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, ...rest }: { label: string; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return (
    <button type="button" {...rest} className={`icon-btn ${rest.className ?? ''}`} title={label} aria-label={label}>
      {children}
    </button>
  );
}

/** Over the whole page, and outside of what opened it: a dialog opened from a table isn't styled like its cells. */
export function Modal({ title, onClose, children, small, wide }: { title: string; onClose: () => void; children: ReactNode; small?: boolean; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${small ? ' modal-small' : ''}${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            ✕
          </IconButton>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, hint, children, error }: { label: ReactNode; hint?: ReactNode; children: ReactNode; error?: string | null }) {
  return (
    <label className={`field${error ? ' field-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-hint error-text">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  ...rest
}: { value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max' | 'step'>) {
  // Keep what is typed (even '' or '-') until it is a number.
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(String(value));
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      {...rest}
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.valueAsNumber;
        if (Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

export function ColorInput({ value, onChange, swatches }: { value: string; onChange: (c: string) => void; swatches?: readonly string[] }) {
  return (
    <div className="color-input">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
      <input
        type="text"
        className="color-text"
        value={value}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim();
          onChange(v.startsWith('#') ? v.toLowerCase() : `#${v.toLowerCase()}`);
        }}
      />
      {swatches && (
        <div className="swatches">
          {swatches.map((s) => (
            <button key={s} type="button" className={`swatch${s.toLowerCase() === value.toLowerCase() ? ' active' : ''}`} style={{ background: s }} title={s} onClick={() => onChange(s)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** An uploaded image: preview, upload/replace and remove. */
export function ImageField({ value, onChange, label = 'image', square }: { value: string | null | undefined; onChange: (url: string | null) => void; label?: string; square?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const pick = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      onChange(await api.upload(file));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="image-field">
      <div className={`image-preview${square ? ' square' : ''}`}>{value ? <img src={value} alt="" /> : <span className="muted">No {label}</span>}</div>
      <div className="image-actions">
        <input ref={ref} id={id} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
        <Button small busy={busy} onClick={() => ref.current?.click()}>
          {value ? 'Replace' : 'Upload'}
        </Button>
        {value && (
          <Button small kind="ghost" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
        <span className="field-hint">PNG, JPEG or WebP, up to 5 MB</span>
      </div>
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="error-box">
      <span>{error}</span>
      {onRetry && (
        <Button small onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function StatusPill({ status }: { status: 'draft' | 'published' }) {
  return <span className={`pill pill-${status}`}>{status === 'published' ? 'Published' : 'Draft'}</span>;
}

export function PageHeader({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <div className="page-header">
      <div className="page-title">
        {back}
        <h1>{title}</h1>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A headline number; with `to`, a link to the page that has more. */
export function Stat({ label, value, hint, to }: { label: string; value: string; hint?: string; to?: string }) {
  const inside = (
    <>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </>
  );
  return to === undefined ? (
    <div className="stat">{inside}</div>
  ) : (
    <Link to={to} className="stat">
      {inside}
    </Link>
  );
}

/** A few choices in a row, one of them on. */
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="tab" aria-selected={value === v} className={`tab${value === v ? ' active' : ''}`} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A choice of a few in a list's toolbar. */
export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <select className="pick" aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Steps through a long list, `size` at a time (nothing when it fits on one page). */
export function Pager({ from, size, total, onChange }: { from: number; size: number; total: number; onChange: (from: number) => void }) {
  if (total <= size && from === 0) return null;
  return (
    <div className="pager">
      <Button small disabled={from === 0} onClick={() => onChange(Math.max(0, from - size))}>
        ← Back
      </Button>
      <span className="muted">
        {num(Math.min(from + 1, total))}–{num(Math.min(from + size, total))} of {num(total)}
      </span>
      <Button small disabled={from + size >= total} onClick={() => onChange(from + size)}>
        More →
      </Button>
    </div>
  );
}

/** Up/down buttons for reorderable lists. */
export function MoveButtons({ index, count, onMove, disabled }: { index: number; count: number; onMove: (from: number, to: number) => void; disabled?: boolean }) {
  return (
    <span className="move-buttons">
      <IconButton label="Move up" disabled={disabled || index === 0} onClick={() => onMove(index, index - 1)}>
        ↑
      </IconButton>
      <IconButton label="Move down" disabled={disabled || index === count - 1} onClick={() => onMove(index, index + 1)}>
        ↓
      </IconButton>
    </span>
  );
}

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
