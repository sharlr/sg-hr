'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useFetch } from '@/lib/hooks';
import { Badge, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Pager, Tabs } from '@/components/ui';
import { ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const [tab, setTab] = useState('a');
  const [q, setQ] = useState({ q: '', entity: '', action: '', from: '', to: '', page: 1 });
  const { data, loading, error, reload } = useFetch<any>(tab === 'a' ? 'admin/audit' : null, q);
  const [sel, setSel] = useState<any>(null);
  return (
    <Guard perm="audit.view">
      <PageHeader title={t('nav.audit')} subtitle="Journal immuable (append-only) — toute modification, validation, import, suppression/désactivation et accès sensible est tracé." crumbs={[{ label: t('nav.g.platform') }, { label: t('nav.audit') }]} />
      <Tabs tabs={[{ key: 'a', label: t('nav.audit') }, { key: 'l', label: 'Connexions / Sign-ins' }]} active={tab} onChange={setTab} />
      {tab === 'l' ? <ResourceView name="login-events" title="Connexions / Sign-ins" /> : <>
        <Card className="mb-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Field label={t('c.search')}><Input value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value, page: 1 })} /></Field>
          <Field label={t('f.entity')}><Input value={q.entity} placeholder="employee, payrollPeriod…" onChange={(e) => setQ({ ...q, entity: e.target.value, page: 1 })} /></Field>
          <Field label={t('f.action')}><Input value={q.action} placeholder="UPDATE, CLOSE, REOPEN…" onChange={(e) => setQ({ ...q, action: e.target.value.toUpperCase(), page: 1 })} /></Field>
          <Field label={t('c.from')}><Input type="date" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value, page: 1 })} /></Field>
          <Field label={t('c.to')}><Input type="date" value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value, page: 1 })} /></Field>
        </div></Card>
        <Card pad={false}>{loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? <Empty /> : <>
          <DataTable dense rows={data.data} onRow={setSel} cols={[{ key: 'at', label: t('f.at'), render: (r: any) => fmt.dateTime(r.at) }, { key: 'userName', label: t('f.userName') }, { key: 'action', label: t('f.action'), render: (r: any) => <Badge tone={/DENIED|REOPEN|DELETE/.test(r.action) ? 'crit' : /UPDATE|CORRECT/.test(r.action) ? 'warn' : 'info'}>{r.action}</Badge> }, { key: 'entity', label: t('f.entity') }, { key: 'entityId', label: t('f.entityId'), render: (r: any) => <span className="font-mono text-[11px]">{String(r.entityId ?? '').slice(0, 36)}</span> }, { key: 'reason', label: t('c.reason') }, { key: 'ip', label: 'IP' }]} />
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setQ({ ...q, page: p })} />
        </>}</Card>
      </>}
      <Drawer wide open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.action} — ${sel.entity}` : ''}>
        {sel && <div className="space-y-3 text-sm"><p>{fmt.dateTime(sel.at)} · {sel.userName} · {sel.ip}</p>{sel.reason && <p>{t('c.reason')}: {sel.reason}</p>}
          <div className="grid gap-3 md:grid-cols-2"><div><p className="mb-1 text-xs font-semibold">{t('f.oldValues')}</p><pre className="whitespace-pre-wrap rounded bg-crit-50 p-2 text-xs">{JSON.stringify(sel.oldValues, null, 2)}</pre></div><div><p className="mb-1 text-xs font-semibold">{t('f.newValues')}</p><pre className="whitespace-pre-wrap rounded bg-teal-50 p-2 text-xs">{JSON.stringify(sel.newValues, null, 2)}</pre></div></div></div>}
      </Drawer>
    </Guard>
  );
}
