'use client';
import clsx from 'clsx';
import Link from 'next/link';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Loader2, Lock, X } from 'lucide-react';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { ApiError } from '@/lib/api';

// ── Button ──
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'teal';
export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button {...p} disabled={p.disabled || loading} className={clsx(
      'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap',
      size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
      variant === 'primary' && 'bg-navy text-white hover:bg-navy-600',
      variant === 'teal' && 'bg-teal-600 text-white hover:bg-teal-700',
      variant === 'secondary' && 'border border-slate-300 bg-white text-navy hover:bg-pale',
      variant === 'ghost' && 'text-navy hover:bg-pale',
      variant === 'danger' && 'bg-crit-600 text-white hover:bg-crit-700',
      className)}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ── Form controls ──
const ctl = 'h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600 disabled:bg-slate-100';
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(ctl, p.className)} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={clsx(ctl, 'h-auto py-2', p.className)} />;
export function Select({ options, placeholder, className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <select {...p} className={clsx(ctl, 'pe-7', className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
export function Field({ label, required, error, hint, children, className }: { label: string; required?: boolean; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block min-w-0 text-sm', className)}>
      <span className="mb-1 block font-medium text-slate-700">{label}{required && <span className="ms-0.5 text-crit-600">*</span>}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-xs text-crit-600">{error}</span>}
    </label>
  );
}
export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ── Card / Badge / KPI ──
export function Card({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={clsx('rounded-lg border border-slate-200 bg-white shadow-card', className)}>
      {(title || actions) && <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5"><h2 className="text-sm font-semibold text-navy">{title}</h2><div className="flex flex-wrap gap-2">{actions}</div></header>}
      <div className={clsx(pad && 'p-4')}>{children}</div>
    </section>
  );
}
const TONES: Record<string, string> = {
  ok: 'bg-teal-50 text-teal-700 ring-teal-600/20', warn: 'bg-amber-50 text-amber-700 ring-amber-600/20', crit: 'bg-crit-50 text-crit-700 ring-crit-600/20',
  info: 'bg-navy-50 text-navy-700 ring-navy/20', muted: 'bg-slate-100 text-slate-600 ring-slate-400/20',
};
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  ACTIVE: 'ok', APPROVED: 'ok', VALIDATED: 'ok', VERIFIED: 'ok', QUALIFIED: 'ok', RESOLVED: 'ok', COMPLETED: 'ok', HIRED: 'ok', PUBLISHED: 'ok', DONE: 'ok', APPLIED: 'ok', ISSUED: 'ok', FINAL: 'ok', OK: 'ok', ACCEPTED: 'ok', true: 'ok', CLOSED: 'info',
  PENDING: 'warn', REQUESTED: 'warn', OBSERVED: 'warn', CALCULATED: 'info', SUBMITTED: 'warn', OPEN: 'warn', WARNING: 'warn', IN_PROGRESS: 'warn', RECORDED: 'warn', DRAFT: 'muted', PLANNED: 'info', QUEUED: 'info', RUNNING: 'info', REOPENED: 'warn', UNDER: 'crit', OVER: 'warn', INVESTIGATING: 'warn', MEDIUM: 'warn',
  REJECTED: 'crit', CRITICAL: 'crit', FAILED: 'crit', EXITED: 'muted', CANCELLED: 'muted', ENDED: 'muted', SUPERSEDED: 'muted', TERMINATED: 'crit', SUSPENDED: 'warn', HIGH: 'crit', LOW: 'muted', INFO: 'info', IGNORED: 'muted', false: 'muted',
};
export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <span className={clsx('inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', TONES[tone])}>{children}</span>;
}
export function StatusBadge({ value }: { value?: string | boolean | null }) {
  const { t } = useI18n();
  if (value === null || value === undefined || value === '') return <span className="text-slate-400">—</span>;
  const v = String(value);
  return <Badge tone={STATUS_TONE[v] ?? 'muted'}>{t(`e.${v}`)}</Badge>;
}
export function Kpi({ label, value, hint, tone, href, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'ok' | 'warn' | 'crit'; href?: string; icon?: ReactNode }) {
  const body = (
    <div className={clsx('h-full rounded-lg border bg-white p-3.5 shadow-card transition', href && 'hover:border-teal-600', tone === 'crit' ? 'border-crit-100' : tone === 'warn' ? 'border-amber-100' : 'border-slate-200')}>
      <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium text-slate-500">{label}</p>{icon && <span className="text-slate-400">{icon}</span>}</div>
      <p className={clsx('mt-1 text-2xl font-semibold tabular-nums', tone === 'crit' ? 'text-crit-600' : tone === 'warn' ? 'text-amber-600' : 'text-navy')}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
  return href ? <Link href={href} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-lg">{body}</Link> : body;
}

// ── Page header with breadcrumbs ──
export function PageHeader({ title, subtitle, crumbs, actions }: { title: string; subtitle?: string; crumbs?: { label: string; href?: string }[]; actions?: ReactNode }) {
  const { t, dir } = useI18n();
  const Sep = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <nav aria-label="breadcrumb" className="mb-1 flex items-center gap-1 text-xs text-slate-500">
          <Link href="/dashboard" className="hover:text-navy">{t('shell.home')}</Link>
          {crumbs?.map((c, i) => <span key={i} className="flex items-center gap-1"><Sep className="h-3 w-3" />{c.href ? <Link href={c.href} className="hover:text-navy">{c.label}</Link> : <span>{c.label}</span>}</span>)}
        </nav>
        <h1 className="text-xl font-semibold text-navy">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ── States ──
export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{label ?? t('c.loading')}</div>;
}
export function Empty({ label }: { label?: string }) {
  const { t } = useI18n();
  return <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-slate-500"><Inbox className="h-6 w-6 text-slate-300" />{label ?? t('c.empty')}</div>;
}
export function ErrorState({ error, onRetry }: { error: ApiError | Error | null; onRetry?: () => void }) {
  const { t } = useI18n();
  if (error && (error as ApiError).status === 403) return <Denied />;
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border border-crit-100 bg-crit-50 py-8 text-sm text-crit-700">
      <AlertTriangle className="h-5 w-5" />{t('c.error')}{error?.message ? ` — ${error.message}` : ''}
      {onRetry && <Button size="sm" onClick={onRetry}>{t('c.retry')}</Button>}
    </div>
  );
}
export function Denied() {
  const { t } = useI18n();
  return <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 bg-white py-12 text-sm text-slate-600"><Lock className="h-6 w-6 text-slate-400" />{t('c.permissionDenied')}</div>;
}

// ── Table ──
export interface Col<R> { key: string; label: string; render?: (r: R) => ReactNode; sortable?: boolean; className?: string; align?: 'end' }
export function DataTable<R extends object>({ cols, rows, onRow, sort, onSort, selectable, selected, onSelect, dense }: {
  cols: Col<R>[]; rows: R[]; onRow?: (r: R) => void; sort?: { key: string; dir: 'asc' | 'desc' }; onSort?: (key: string) => void;
  selectable?: boolean; selected?: Set<string>; onSelect?: (s: Set<string>) => void; dense?: boolean;
}) {
  const idOf = (r: R) => (r as { id?: string }).id as string;
  const allSel = selectable && rows.length > 0 && rows.every((r) => selected?.has(idOf(r)));
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="bg-pale/70 text-xs uppercase tracking-wide text-slate-600">
          <tr>
            {selectable && <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="select all" checked={!!allSel} onChange={(e) => onSelect?.(new Set(e.target.checked ? rows.map(idOf) : []))} /></th>}
            {cols.map((c) => (
              <th key={c.key} scope="col" className={clsx('px-3 py-2 text-start font-semibold', c.align === 'end' && 'text-end', c.className)}>
                {c.sortable && onSort ? <button className="inline-flex items-center gap-1 hover:text-navy" onClick={() => onSort(c.key)}>{c.label}{sort?.key === c.key && <span aria-hidden>{sort.dir === 'asc' ? '▲' : '▼'}</span>}</button> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <tr key={idOf(r) ?? i} className={clsx('hover:bg-pale/50', onRow && 'cursor-pointer')} onClick={() => onRow?.(r)} tabIndex={onRow ? 0 : undefined} onKeyDown={(e) => { if (onRow && e.key === 'Enter') onRow(r); }}>
              {selectable && <td className="px-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="select" checked={!!selected?.has(idOf(r))} onChange={(e) => { const s = new Set(selected); if (e.target.checked) s.add(idOf(r)); else s.delete(idOf(r)); onSelect?.(s); }} /></td>}
              {cols.map((c) => <td key={c.key} className={clsx('px-3 text-slate-700', dense ? 'py-1' : 'py-2', c.align === 'end' && 'text-end tabular-nums', c.className)}>{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const { t, fmt, dir } = useI18n();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const P = dir === 'rtl' ? ChevronRight : ChevronLeft, N = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
      <span>{fmt.num(total)} {t('c.results')}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('c.previous')}><P className="h-4 w-4" /></Button>
        <span>{t('c.page')} {page} {t('c.of')} {pages}</span>
        <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('c.next')}><N className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

// ── Drawer / Modal ──
export function Drawer({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass a new onClose each render: keep it in a ref so the effect (and the focus) runs only when the drawer opens.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    document.addEventListener('keydown', h);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', h);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy-900/30" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className={clsx('relative flex h-full w-full flex-col bg-white shadow-xl outline-none', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3"><h2 className="text-base font-semibold text-navy">{title}</h2><button onClick={onClose} aria-label="close" className="rounded p-1 text-slate-500 hover:bg-pale"><X className="h-4 w-4" /></button></header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}
export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy-900/30" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3"><h2 className="text-base font-semibold text-navy">{title}</h2><button onClick={onClose} aria-label="close" className="rounded p-1 text-slate-500 hover:bg-pale"><X className="h-4 w-4" /></button></header>
        <div className="px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

// ── Tabs ──
export function Tabs({ tabs, active, onChange }: { tabs: { key: string; label: string; badge?: number }[]; active: string; onChange: (k: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={active === t.key} onClick={() => onChange(t.key)}
          className={clsx('-mb-px border-b-2 px-3 py-2 text-sm font-medium transition', active === t.key ? 'border-teal-600 text-navy' : 'border-transparent text-slate-500 hover:text-navy')}>
          {t.label}{t.badge !== undefined && <span className="ms-1.5 rounded bg-pale px-1.5 text-xs">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

// ── Toasts ──
interface ToastMsg { id: number; text: string; tone: 'ok' | 'crit' | 'warn' }
const ToastCtx = createContext<{ push: (text: string, tone?: ToastMsg['tone']) => void; error: (e: unknown) => void }>({ push: () => undefined, error: () => undefined });
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const push = useCallback((text: string, tone: ToastMsg['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), tone === 'crit' ? 8000 : 4000);
  }, []);
  const error = useCallback((e: unknown) => {
    const err = e as ApiError;
    const det = Array.isArray(err?.details) ? ' — ' + (err.details as { path?: string; message?: string }[]).map((d) => (d.path ? `${d.path}: ` : '') + (d.message ?? '')).join('; ') : '';
    push(`${err?.code && err.code !== 'HTTP_ERROR' ? `[${err.code}] ` : ''}${err?.message ?? String(e)}${det}`, 'crit');
  }, [push]);
  return (
    <ToastCtx.Provider value={{ push, error }}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 end-4 z-[60] flex w-96 max-w-[90vw] flex-col gap-2">
        {items.map((i) => <div key={i.id} className={clsx('rounded-md px-4 py-2.5 text-sm text-white shadow-lg', i.tone === 'ok' ? 'bg-teal-600' : i.tone === 'warn' ? 'bg-amber-600' : 'bg-crit-600')}>{i.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Small helper for "confirm then run" buttons with loading state. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(key);
    try { const r = await fn(); if (ok) toast.push(ok); return r; } catch (e) { toast.error(e); return undefined; } finally { setBusy(null); }
  }, [toast]);
  return { busy, run };
}
