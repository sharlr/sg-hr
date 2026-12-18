'use client';
import { Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useFetch } from '@/lib/hooks';
import { Button, Card, Checkbox, Col, DataTable, Denied, Drawer, Empty, ErrorState, Field, Input, Loading, Pager, Select, StatusBadge, Textarea, useToast } from './ui';

export interface FieldDef { name: string; type: string; required?: boolean; options?: string[]; ref?: string; list?: boolean; filter?: boolean; readOnly?: boolean; createOnly?: boolean; default?: unknown; min?: number; max?: number; choiceList?: string }
export interface ResourceMeta { name: string; module: string; title: string[]; can: { view: boolean; create: boolean; update: boolean; delete: boolean; export: boolean }; remove: string | false; fields: FieldDef[] }

let metaCache: Promise<ResourceMeta[]> | null = null;
export function useMeta(name: string) {
  const [meta, setMeta] = useState<ResourceMeta | null | undefined>(undefined);
  useEffect(() => {
    if (!metaCache) metaCache = api.get<ResourceMeta[]>('meta/resources').catch((e) => { metaCache = null; throw e; });
    metaCache.then((all) => setMeta(all.find((m) => m.name === name) ?? null)).catch(() => setMeta(null));
  }, [name]);
  return meta;
}
export const resetMetaCache = () => { metaCache = null; };

/** Async select for references (id + label). */
export function RefSelect({ resource, value, onChange, disabled, placeholder, extra }: { resource: string; value?: string | null; onChange: (v: string | null) => void; disabled?: boolean; placeholder?: string; extra?: Record<string, string> }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<{ id: string; label: string }[]>([]);
  const [label, setLabel] = useState<string>('');
  useEffect(() => {
    const h = setTimeout(() => api.get(`r/${resource}/options`, { q, ...extra }).then(setOpts).catch(() => setOpts([])), 200);
    return () => clearTimeout(h);
  }, [resource, q, JSON.stringify(extra)]);
  useEffect(() => {
    if (value && !opts.some((o) => o.id === value)) api.get(`r/${resource}/options`, { ids: value }).then((r: { id: string; label: string }[]) => setLabel(r[0]?.label ?? '')).catch(() => undefined);
  }, [value, resource, opts]);
  const merged = value && !opts.some((o) => o.id === value) && label ? [{ id: value, label }, ...opts] : opts;
  return (
    <div className="flex w-full min-w-0 gap-1">
      <Input aria-label={t('c.search')} placeholder={'🔍'} title={t('c.search')} value={q} onChange={(e) => setQ(e.target.value)} className="shrink-0 px-2" style={{ width: 44, minWidth: 44 }} disabled={disabled} />
      <Select className="min-w-0 flex-1" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} placeholder={placeholder ?? t('c.select')} options={merged.map((o) => ({ value: o.id, label: o.label }))} />
    </div>
  );
}

let choicesCache: Promise<Record<string, string[]>> | null = null;
/** Drop-down lists (Administration › Listes de choix), loaded once per page load. */
export function useChoices() {
  const [c, setC] = useState<Record<string, string[]>>({});
  useEffect(() => { (choicesCache ??= api.get<Record<string, string[]>>('choices').catch(() => { choicesCache = null; return {}; })).then(setC); }, []);
  return c;
}
const splitChoices = (v: unknown) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** One value (select) or several values (toggle chips) from an editable list; values outside the list are kept and shown. */
export function ChoiceInput({ list, value, onChange, multi, disabled }: { list: string; value: unknown; onChange: (v: string | null) => void; multi?: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  const opts = useChoices()[list] ?? [];
  const cur = splitChoices(value);
  if (!multi) {
    const v = typeof value === 'string' ? value : '';
    return <Select value={v} disabled={disabled} placeholder={t('c.select')} onChange={(e) => onChange(e.target.value || null)} options={[...(v && !opts.includes(v) ? [v] : []), ...opts].map((o) => ({ value: o, label: o }))} />;
  }
  const all = [...opts, ...cur.filter((x) => !opts.includes(x))];
  const toggle = (o: string) => { const next = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o]; onChange(next.length ? next.join(', ') : null); };
  return <div className="flex flex-wrap gap-1.5">{all.map((o) => <button key={o} type="button" disabled={disabled} aria-pressed={cur.includes(o)} onClick={() => toggle(o)} className={`rounded-full border px-2.5 py-1 text-xs ${cur.includes(o) ? 'border-teal-600 bg-teal-50 font-medium text-teal-800' : 'border-slate-200 bg-white text-slate-600 hover:border-teal-600'}`}>{cur.includes(o) ? '✓ ' : ''}{o}</button>)}{!all.length && <span className="text-xs text-slate-400">—</span>}</div>;
}

export function FieldInput({ f, value, onChange, disabled }: { f: FieldDef; value: unknown; onChange: (v: unknown) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const v = value === null || value === undefined ? '' : value;
  switch (f.type) {
    case 'boolean': return <Checkbox label={t(`f.${f.name}`)} checked={!!value} onChange={onChange} disabled={disabled} />;
    case 'enum': return <Select value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} placeholder={t('c.select')} options={(f.options ?? []).map((o) => ({ value: o, label: t(`e.${o}`) }))} />;
    case 'choice': case 'choices': return <ChoiceInput list={f.choiceList!} multi={f.type === 'choices'} value={value} onChange={onChange} disabled={disabled} />;
    case 'ref': return <RefSelect resource={f.ref!} value={(value as string) ?? null} onChange={onChange} disabled={disabled} />;
    case 'text': return <Textarea value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
    case 'json': return <Textarea value={typeof v === 'string' ? v : JSON.stringify(v, null, 2)} disabled={disabled} onChange={(e) => { try { onChange(JSON.parse(e.target.value)); } catch { onChange(e.target.value); } }} className="font-mono text-xs" />;
    case 'strings': return <Input value={Array.isArray(value) ? (value as string[]).join(', ') : String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />;
    case 'ints': return <Input value={Array.isArray(value) ? (value as number[]).join(', ') : String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n)))} />;
    case 'date': return <Input type="date" value={String(v).slice(0, 10)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'datetime': return <Input type="datetime-local" value={v ? new Date(String(v)).toISOString().slice(0, 16) : ''} disabled={disabled} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
    case 'time': return <Input type="time" value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
    case 'color': return <Input type="color" value={String(v || '#21866C')} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="w-16 p-1" />;
    case 'percent': return <div className="flex items-center gap-1"><Input type="number" step="any" min={0} max={100} value={v === '' ? '' : String(Math.round(Number(v) * 1e6) / 1e4)} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value) / 100)} /><span className="text-sm text-slate-500">%</span></div>;
    case 'money': return <div className="flex items-center gap-1"><Input type="number" step="any" min={0} value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} /><span className="text-sm text-slate-500">DJF</span></div>;
    case 'int': case 'decimal': return <Input type="number" step={f.type === 'int' ? 1 : 'any'} min={f.min} max={f.max} value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'email': return <Input type="email" value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
    default: return <Input value={String(v)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function renderCell(f: FieldDef, r: Record<string, unknown>, fmt: ReturnType<typeof useI18n>['fmt'], t: (k: string) => string): ReactNode {
  const v = r[f.name];
  if (f.type === 'ref') return (r._labels as Record<string, string> | undefined)?.[f.name] ?? (v ? String(v).slice(0, 8) : '—');
  if (v === null || v === undefined || v === '') return <span className="text-slate-400">—</span>;
  if (f.type === 'enum') return ['status', 'severity', 'decision'].includes(f.name) ? <StatusBadge value={String(v)} /> : t(`e.${v}`);
  if (f.type === 'boolean') return v ? '✓' : '—';
  if (f.type === 'date') return fmt.date(String(v));
  if (f.type === 'datetime') return fmt.dateTime(String(v));
  if (f.type === 'decimal') return fmt.num(Number(v), 2);
  if (f.type === 'percent') return `${fmt.num(Number(v) * 100, 2)} %`;
  if (f.type === 'money') return `${fmt.num(Number(v), 0)} DJF`;
  if (f.type === 'strings' || f.type === 'ints') return (v as unknown[]).join(', ');
  if (f.type === 'json') return <span className="font-mono text-xs">{JSON.stringify(v).slice(0, 80)}</span>;
  if (f.type === 'color') return <span className="inline-block h-3 w-6 rounded" style={{ background: String(v) }} />;
  const s = String(v);
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
}

/** Full CRUD screen driven by server metadata. */
export function ResourceView({ name, fixed, title, extraActions, onOpen, hideFilters }: { name: string; fixed?: Record<string, string>; title?: string; extraActions?: (r: Record<string, unknown>, reload: () => void) => ReactNode; onOpen?: (r: Record<string, unknown>) => void; hideFilters?: boolean }) {
  const { t, fmt } = useI18n();
  const toast = useToast();
  const meta = useMeta(name);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | undefined>();
  const [edit, setEdit] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const params = useMemo(() => ({ page, pageSize: 25, q, sort: sort?.key, dir: sort?.dir, ...Object.fromEntries(Object.entries({ ...filters, ...fixed }).map(([k, v]) => [`f_${k}`, v])) }), [page, q, sort, filters, fixed]);
  const list = useFetch<{ data: Record<string, unknown>[]; total: number; page: number; pageSize: number }>(meta?.can.view ? `r/${name}` : null, params);

  if (meta === undefined) return <Loading />;
  if (meta === null) return <ErrorState error={new Error(name)} />;
  if (!meta.can.view) return <Denied />;
  const listCols: Col<Record<string, unknown>>[] = meta.fields.filter((f) => f.list && !(fixed && f.name in fixed)).map((f) => ({ key: f.name, label: t(`f.${f.name}`), sortable: f.type !== 'ref' && f.type !== 'json' && f.type !== 'strings', align: ['decimal', 'int', 'percent', 'money'].includes(f.type) ? 'end' : undefined, render: (r) => renderCell(f, r, fmt, t) }));
  const actionsCol: Col<Record<string, unknown>> = {
    key: '_a', label: t('c.actions'), className: 'w-px', render: (r) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {extraActions?.(r, list.reload)}
        {meta.can.update && <Button size="sm" variant="ghost" aria-label={t('c.edit')} onClick={() => { setErrors({}); setEdit({ ...r }); }}><Pencil className="h-3.5 w-3.5" /></Button>}
        {meta.can.delete && (meta.remove !== 'active' || r.active !== false) && <Button size="sm" variant="ghost" aria-label={t('c.delete')} onClick={async () => { if (!confirm(t('c.confirmDelete'))) return; try { await api.del(`r/${name}/${r.id}`); toast.push(t('c.done')); list.reload(); } catch (e) { toast.error(e); } }}><Trash2 className="h-3.5 w-3.5 text-crit-600" /></Button>}
      </div>
    ),
  };
  const isNew = edit && !edit.id;
  const formFields = meta.fields.filter((f) => !(isNew && f.readOnly) && !(fixed && f.name in fixed));
  const save = async () => {
    if (!edit) return;
    setSaving(true);
    setErrors({});
    const body: Record<string, unknown> = {};
    for (const f of formFields) {
      if (f.readOnly || (!isNew && f.createOnly)) continue;
      if (edit[f.name] !== undefined) body[f.name] = edit[f.name];
    }
    if (isNew && fixed) Object.assign(body, fixed);
    try {
      if (isNew) await api.post(`r/${name}`, body); else await api.patch(`r/${name}/${edit.id}`, body);
      toast.push(t('c.saved'));
      setEdit(null);
      list.reload();
    } catch (e) {
      const err = e as { details?: { path: string; message: string }[] };
      if (Array.isArray(err.details)) setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      toast.error(e);
    } finally { setSaving(false); }
  };
  const filterFields = meta.fields.filter((f) => f.filter && !(fixed && f.name in fixed));
  const exportXlsx = async () => {
    const all = await api.get<{ data: Record<string, unknown>[] }>(`r/${name}`, { ...params, page: 1, pageSize: 500 });
    const cols = meta.fields.filter((f) => f.list);
    const csv = [cols.map((f) => t(`f.${f.name}`)).join(';'), ...all.data.map((r) => cols.map((f) => { const v = f.type === 'ref' ? (r._labels as Record<string, string>)?.[f.name] : r[f.name]; return `"${String(v ?? '').replace(/"/g, '""')}"`; }).join(';'))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `${name}.csv`;
    a.click();
  };

  return (
    <Card pad={false} title={title} actions={<>
      {meta.can.export && <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={exportXlsx}>{t('c.export')}</Button>}
      {meta.can.create && <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => { setErrors({}); setEdit(Object.fromEntries(meta.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default]))); }}>{t('c.new')}</Button>}
    </>}>
      {!hideFilters && (
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 px-3 py-2.5">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label={t('c.search')} placeholder={t('c.search')} className="ps-8" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
          </div>
          {filterFields.map((f) => (
            <div key={f.name} className="w-44">
              {f.type === 'ref' ? <RefSelect resource={f.ref!} value={filters[f.name] ?? null} onChange={(v) => { setPage(1); setFilters((x) => ({ ...x, [f.name]: v ?? '' })); }} placeholder={t(`f.${f.name}`)} />
                : f.type === 'enum' ? <Select aria-label={t(`f.${f.name}`)} value={filters[f.name] ?? ''} placeholder={`${t(`f.${f.name}`)} : ${t('c.all')}`} options={(f.options ?? []).map((o) => ({ value: o, label: t(`e.${o}`) }))} onChange={(e) => { setPage(1); setFilters((x) => ({ ...x, [f.name]: e.target.value })); }} />
                : f.type === 'boolean' ? <Select aria-label={t(`f.${f.name}`)} value={filters[f.name] ?? ''} placeholder={`${t(`f.${f.name}`)} : ${t('c.all')}`} options={[{ value: 'true', label: t('c.yes') }, { value: 'false', label: t('c.no') }]} onChange={(e) => { setPage(1); setFilters((x) => ({ ...x, [f.name]: e.target.value })); }} />
                : <Input aria-label={t(`f.${f.name}`)} type={f.type === 'date' ? 'date' : 'text'} placeholder={t(`f.${f.name}`)} value={filters[f.name] ?? ''} onChange={(e) => { setPage(1); setFilters((x) => ({ ...x, [f.name]: e.target.value })); }} />}
            </div>
          ))}
          {(Object.values(filters).some(Boolean) || q) && <Button size="sm" variant="ghost" onClick={() => { setFilters({}); setQ(''); }}>{t('c.reset')}</Button>}
        </div>
      )}
      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : !list.data?.data.length ? <Empty /> : (
        <>
          <DataTable cols={[...listCols, actionsCol]} rows={list.data.data as never} sort={sort} onSort={(k) => setSort((s) => ({ key: k, dir: s?.key === k && s.dir === 'asc' ? 'desc' : 'asc' }))} onRow={onOpen as never} />
          <Pager page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      )}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={isNew ? `${t('c.new')} — ${title ?? ''}` : `${t('c.edit')} — ${title ?? ''}`}
        footer={<><Button onClick={() => setEdit(null)}>{t('c.cancel')}</Button><Button variant="primary" loading={saving} onClick={save}>{t('c.save')}</Button></>}>
        <div className="grid grid-cols-1 gap-3">
          {formFields.map((f) => (
            <Field key={f.name} label={f.type === 'boolean' ? '' : t(`f.${f.name}`)} required={f.required && f.type !== 'boolean'} error={errors[f.name]}>
              <FieldInput f={f} value={edit?.[f.name]} disabled={f.readOnly || (!isNew && f.createOnly)} onChange={(v) => setEdit((x) => ({ ...x!, [f.name]: v }))} />
            </Field>
          ))}
        </div>
      </Drawer>
    </Card>
  );
}
