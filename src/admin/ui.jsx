import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Inbox } from 'lucide-react';
import Overlay from '../components/ui/Overlay';
import { btnDanger, btnGhost, btnPrimary } from './fmt';

const TONES = {
  green: 'bg-emerald-100 text-emerald-800', gold: 'bg-gold/20 text-gold-ink', red: 'bg-red-100 text-red-800',
  blue: 'bg-sky-100 text-sky-800', gray: 'bg-forest/10 text-forest/75',
};
export function Badge({ tone = 'gray', children }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${TONES[tone]}`}>{children}</span>;
}

export function Panel({ title, action, children, className = '' }) {
  return (
    <section className={`rounded-2xl border border-forest/10 bg-white p-4 shadow-card sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-serif text-lg font-semibold text-forest">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label: name, value, hint, tone }) {
  return (
    <div className="rounded-2xl border border-forest/10 bg-white p-4 shadow-card">
      <p className="text-xs font-bold uppercase tracking-wide text-forest/60">{name}</p>
      <p className={`mt-1 font-serif text-2xl font-semibold ${tone === 'warn' ? 'text-red-700' : 'text-forest'}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-forest/60">{hint}</p>}
    </div>
  );
}

// Shows loading / error / empty states, else children.
export function LoadState({ loading, error, empty, onRetry, children }) {
  if (error) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-8 text-center text-sm text-red-800">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
        <p>{error.message || 'Something went wrong.'}</p>
        {onRetry && <button type="button" onClick={onRetry} className={btnGhost}>Try again</button>}
      </div>
    );
  }
  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-10 text-sm text-forest/60"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading…</div>;
  }
  if (empty) {
    return <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-forest/60"><Inbox className="h-6 w-6" aria-hidden="true" />{empty}</div>;
  }
  return children;
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize));
  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-sm text-forest/70">
      <span>{total || 0} total · page {page} of {pages}</span>
      <div className="flex gap-2">
        <button type="button" className={btnGhost} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className={btnGhost} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

export function Table({ children }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">{children}</table></div>;
}
export const Th = ({ children, className = '' }) => <th className={`whitespace-nowrap border-b border-forest/10 px-3 py-2 text-xs font-bold uppercase tracking-wide text-forest/60 ${className}`}>{children}</th>;
export const Td = ({ children, className = '' }) => <td className={`border-b border-forest/5 px-3 py-2.5 align-top ${className}`}>{children}</td>;

export function Confirm({ title, message, confirmLabel = 'Confirm', danger, busy, disabled, onConfirm, onClose, children }) {
  return (
    <Overlay onClose={onClose} label={title} maxWidth="max-w-md" panelClassName="rounded-2xl p-5">
      <h2 className="font-serif text-xl font-semibold text-forest">{title}</h2>
      {message && <p className="mt-2 text-sm leading-6 text-forest/75">{message}</p>}
      {children}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
        <button type="button" className={danger ? btnDanger : btnPrimary} disabled={busy || disabled} onClick={onConfirm}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{confirmLabel}
        </button>
      </div>
    </Overlay>
  );
}

export function Field({ label: name, children, hint }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-forest/60">{name}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-forest/55">{hint}</span>}
    </label>
  );
}

// Dependency-free SVG bars. `series` = [{ key, label, className }]; `data` rows carry `period`.
export function BarChart({ data, valueKey, format = (v) => v, title }) {
  const max = Math.max(1, ...data.map((d) => Number(d[valueKey]) || 0));
  const w = 100 / Math.max(data.length, 1);
  return (
    <figure>
      <figcaption className="mb-2 text-xs font-bold uppercase tracking-wide text-forest/60">{title}</figcaption>
      <svg viewBox="0 0 100 44" preserveAspectRatio="none" className="h-40 w-full" role="img" aria-label={title}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={40 - 38 * g} y2={40 - 38 * g} stroke="#173d2e" strokeOpacity="0.08" strokeWidth="0.3" />)}
        {data.map((d, i) => {
          const v = Number(d[valueKey]) || 0;
          const h = (v / max) * 38;
          return (
            <rect key={d.period} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={Math.max(h, v ? 0.6 : 0)} rx="0.6" fill="#173d2e">
              <title>{`${d.period}: ${format(v)}`}</title>
            </rect>
          );
        })}
        <line x1="0" x2="100" y1="40" y2="40" stroke="#bf9f62" strokeWidth="0.4" />
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-forest/55"><span>{data[0]?.period}</span><span>max {format(max)}</span><span>{data[data.length - 1]?.period}</span></div>
    </figure>
  );
}
