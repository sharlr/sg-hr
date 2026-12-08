'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { addDaysStr, todayStr, useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, Checkbox, DataTable, Empty, Field, Input, Loading, PageHeader, Pager, Select, StatusBadge, Tabs, useToast } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { Guard } from '@/components/shell';

type F = { asOf: string; from: string; to: string; companyId: string; establishmentId: string; departmentId: string };
function Filters({ f, setF, range }: { f: F; setF: (f: F) => void; range?: boolean }) {
  const { t } = useI18n();
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
    <Field label={t('c.asOf')}><Input type="date" value={f.asOf} onChange={(e) => setF({ ...f, asOf: e.target.value })} /></Field>
    {range && <><Field label={t('c.from')}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label={t('c.to')}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></>}
    <Field label={t('f.companyId')}><RefSelect resource="companies" value={f.companyId} onChange={(v) => setF({ ...f, companyId: v ?? '' })} placeholder={t('c.all')} /></Field>
    <Field label={t('f.establishmentId')}><RefSelect resource="establishments" value={f.establishmentId} onChange={(v) => setF({ ...f, establishmentId: v ?? '' })} placeholder={t('c.all')} /></Field>
    <Field label={t('f.departmentId')}><RefSelect resource="departments" value={f.departmentId} onChange={(v) => setF({ ...f, departmentId: v ?? '' })} placeholder={t('c.all')} /></Field>
  </div>;
}
const clean = (f: Record<string, string>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v));

function Population({ init }: { init: F }) {
  const { t, fmt } = useI18n();
  const [f, setF] = useState<F>(init);
  const [page, setPage] = useState(1);
  const { data, loading } = useFetch<any>('reports/population', { ...clean({ asOf: f.asOf, companyId: f.companyId, establishmentId: f.establishmentId, departmentId: f.departmentId }), page });
  return <div className="space-y-3"><Card><Filters f={f} setF={(x) => { setPage(1); setF(x); }} /></Card>
    <Card pad={false} title={data ? `${fmt.num(data.total)} ${t('nav.employees').toLowerCase()} — ${t('c.asOf')} ${fmt.date(f.asOf)}` : ''}>{loading && !data ? <Loading /> : !data?.data.length ? <Empty /> : <>
      <DataTable dense rows={data.data} cols={[{ key: 'm', label: t('f.matricule'), render: (r: any) => <Link className="font-mono text-teal-700 hover:underline" href={`/hr/employees/${r.id}`}>{r.matricule}</Link> }, { key: 'n', label: t('f.name'), render: (r: any) => `${r.lastName} ${r.firstName}` }, { key: 'c', label: t('f.companyId'), render: (r: any) => r.company.name }, { key: 'e', label: t('f.establishmentId'), render: (r: any) => r.establishment.name }, { key: 'd', label: t('f.departmentId'), render: (r: any) => r.department?.name ?? '—' }, { key: 'p', label: t('f.positionId'), render: (r: any) => r.position?.title ?? '—' }, { key: 'h', label: t('f.hireDate'), render: (r: any) => fmt.date(r.hireDate) }, { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} />
      <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /><p className="px-3 pb-2 text-xs text-slate-500">{t('c.rule')} : <span className="font-mono">{data.rule}</span></p></>}</Card></div>;
}

function Builder() {
  const { t } = useI18n();
  const { can, me } = useSession();
  const toast = useToast();
  const ents = useFetch<Record<string, { key: string; label: string }[]>>('reports/entities');
  const saved = useFetch<any>('r/saved-reports', { pageSize: 100 });
  const [entity, setEntity] = useState('employees');
  const [cols, setCols] = useState<string[]>(['matricule', 'lastName', 'firstName', 'establishment', 'position', 'contractType', 'status']);
  const [f, setF] = useState<F>({ asOf: todayStr(), from: addDaysStr(todayStr(), -30), to: todayStr(), companyId: '', establishmentId: '', departmentId: '' });
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const body = (format: string) => ({ entity, columns: cols, filters: clean(f), format });
  const avail = ents.data?.[entity] ?? [];
  return <div className="space-y-3">
    <Card title={t('p.rep.builder')}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label={t('p.rep.entity')}><Select value={entity} onChange={(e) => { setEntity(e.target.value); setCols((ents.data?.[e.target.value] ?? []).slice(0, 6).map((c) => c.key)); setRes(null); }} options={Object.keys(ents.data ?? {}).map((k) => ({ value: k, label: k }))} /></Field>
        <Field label={t('p.rep.templates')}><Select value="" placeholder="—" onChange={(e) => { const s = saved.data?.data.find((x: any) => x.id === e.target.value); if (s) { setEntity(s.definition.entity); setCols(s.definition.columns); setF({ ...f, ...s.definition.filters }); } }} options={(saved.data?.data ?? []).map((s: any) => ({ value: s.id, label: s.name }))} /></Field>
      </div>
      <p className="mb-1 text-sm font-medium text-slate-700">{t('p.rep.columns')}</p>
      <div className="mb-3 flex flex-wrap gap-3">{avail.map((c) => <Checkbox key={c.key} label={c.label} checked={cols.includes(c.key)} onChange={(v) => setCols(v ? [...cols, c.key] : cols.filter((x) => x !== c.key))} />)}</div>
      <Filters f={f} setF={setF} range={entity !== 'employees'} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" loading={busy} onClick={async () => { setBusy(true); try { setRes(await api.post('reports/extract', body('json'))); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>{t('c.view')}</Button>
        {can('reports.export') && <><Button onClick={() => api.download('reports/extract', body('xlsx')).catch(toast.error)}>Excel</Button><Button onClick={() => api.download('reports/extract', body('pdf')).catch(toast.error)}>PDF</Button></>}
        <Button variant="ghost" onClick={async () => { const name = prompt(t('p.rep.saveTpl')); if (!name) return; try { await api.post('r/saved-reports', { name, definition: { entity, columns: cols, filters: clean(f) }, shared: false }); saved.reload(); toast.push(t('c.saved')); } catch (e) { toast.error(e); } }}>{t('p.rep.saveTpl')}</Button>
      </div>
    </Card>
    {res && <Card pad={false} title={`${res.total} ${t('c.records')}${res.truncated ? ' (1000 affichés — exporter pour tout voir)' : ''}`}>{!res.rows.length ? <Empty /> : <DataTable dense rows={res.rows} cols={res.columns.map((c: any) => ({ key: c.key, label: c.label, render: (r: any) => (r[c.key] === null || r[c.key] === undefined ? '—' : typeof r[c.key] === 'boolean' ? (r[c.key] ? '✓' : '✗') : String(r[c.key])) }))} />}</Card>}
    <p className="text-xs text-slate-500">{me?.user.name}</p>
  </div>;
}

function Consistency() {
  const { t, fmt } = useI18n();
  const [f, setF] = useState<F>({ asOf: todayStr(), from: '', to: '', companyId: '', establishmentId: '', departmentId: '' });
  const [r, setR] = useState<any>(null);
  const run = async () => {
    const q = clean({ asOf: f.asOf, companyId: f.companyId, establishmentId: f.establishmentId, departmentId: f.departmentId });
    const [a, b, c, d] = await Promise.all([api.get('reports/headcount', q), api.get('reports/population', q), api.get('reports/dashboard', q), api.post('reports/extract', { entity: 'employees', columns: ['matricule'], filters: q, format: 'json' })]);
    setR({ headcount: a.headcount, population: b.total, dashboard: c.hr.headcount, extract: d.total });
  };
  useEffect(() => { run(); }, []);
  const vals = r ? Object.values(r) : [];
  const ok = vals.length && vals.every((v) => v === vals[0]);
  return <Card title={t('p.rep.consistency')}>
    <Filters f={f} setF={setF} /><div className="my-3"><Button variant="primary" onClick={run}>{t('c.run')}</Button></div>
    {r && <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Object.entries(r).map(([k, v]) => <div key={k} className="rounded bg-pale p-3"><p className="text-xs text-slate-500">{k}</p><p className="text-xl font-semibold text-navy">{fmt.num(v as number)}</p></div>)}
      <div className="flex items-center">{ok ? <Badge tone="ok">✓ identiques / identical</Badge> : <Badge tone="crit">✗ écart</Badge>}</div></div>}
  </Card>;
}

function Inner() {
  const { t } = useI18n();
  const sp = useSearchParams();
  const [tab, setTab] = useState(sp.get('asOf') ? 'pop' : 'b');
  const init: F = { asOf: sp.get('asOf') || todayStr(), from: '', to: '', companyId: sp.get('companyId') || '', establishmentId: sp.get('establishmentId') || '', departmentId: sp.get('departmentId') || '' };
  return <Guard perm="reports.view">
    <PageHeader title={t('nav.reports')} crumbs={[{ label: t('nav.g.overview') }, { label: t('nav.reports') }]} />
    <Tabs tabs={[{ key: 'b', label: t('p.rep.builder') }, { key: 'pop', label: t('c.drilldown') }, { key: 'c', label: t('p.rep.consistency') }]} active={tab} onChange={setTab} />
    {tab === 'b' && <Builder />}{tab === 'pop' && <Population init={init} />}{tab === 'c' && <Consistency />}
  </Guard>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
