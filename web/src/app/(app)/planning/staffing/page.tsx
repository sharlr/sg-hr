'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useFetch, todayStr, addDaysStr } from '@/lib/hooks';
import { Card, DataTable, Empty, ErrorState, Field, Input, Kpi, Loading, Select, StatusBadge } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { TabbedResources } from '@/components/tabbed';

function Coverage() {
  const { t, fmt } = useI18n();
  const [f, setF] = useState({ from: todayStr(), to: addDaysStr(todayStr(), 6), siteId: '', clientId: '' });
  const [only, setOnly] = useState('UNDER');
  const { data, loading, error, reload } = useFetch<any>('planning/coverage', f);
  const rows = (data?.rows ?? []).filter((r: any) => !only || r.status === only);
  return (
    <div className="space-y-4">
      <Card><div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Field label={t('c.from')}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label={t('c.to')}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label={t('f.clientId')}><RefSelect resource="clients" value={f.clientId} onChange={(v) => setF({ ...f, clientId: v ?? '' })} placeholder={t('c.all')} /></Field>
        <Field label={t('f.siteId')}><RefSelect resource="sites" value={f.siteId} onChange={(v) => setF({ ...f, siteId: v ?? '' })} placeholder={t('c.all')} /></Field>
        <Field label={t('f.status')}><Select value={only} onChange={(e) => setOnly(e.target.value)} placeholder={t('c.all')} options={['UNDER', 'OVER', 'OK'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
      </div></Card>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Kpi label={t('p.plan.required')} value={fmt.num(data.summary.required)} /><Kpi label={t('e.PLANNED')} value={fmt.num(data.summary.planned)} />
          <Kpi label="Créneaux / Slots" value={fmt.num(data.summary.slots)} /><Kpi label={t('e.UNDER')} value={fmt.num(data.summary.under)} tone={data.summary.under ? 'crit' : undefined} /><Kpi label={t('e.OVER')} value={fmt.num(data.summary.over)} tone={data.summary.over ? 'warn' : undefined} />
        </div>
        <Card title={t('p.plan.coverage')} pad={false}>{!rows.length ? <Empty /> : <DataTable dense rows={rows.slice(0, 500)} cols={[
          { key: 'date', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 'c', label: t('f.clientId'), render: (r: any) => r.post.site.client.name }, { key: 's', label: t('f.siteId'), render: (r: any) => r.post.site.code },
          { key: 'p', label: t('f.postId'), render: (r: any) => `${r.post.code} — ${r.post.name}` }, { key: 'slot', label: 'Créneau / Slot' }, { key: 'required', label: t('p.plan.required'), align: 'end' }, { key: 'planned', label: t('e.PLANNED'), align: 'end' },
          { key: 'gap', label: t('p.plan.gap'), align: 'end', render: (r: any) => <span className={r.gap < 0 ? 'font-semibold text-crit-600' : r.gap > 0 ? 'text-amber-700' : ''}>{r.gap > 0 ? '+' : ''}{r.gap}</span> }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
        ]} />}</Card>
      </>}
    </div>
  );
}
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="planning.view" titleKey="nav.staffing" groupKey="nav.g.ops" tabs={[
    { key: 'cov', label: t('p.plan.coverage'), content: <Coverage /> }, { key: 'req', label: t('nav.staffing'), resource: 'staffing-requirements' },
    { key: 'tpl', label: 'Vacations types / Shift templates', resource: 'shift-templates' }, { key: 'cyc', label: t('f.cycleId'), resource: 'rotation-cycles' },
    { key: 'teams', label: 'Équipes / Teams', resource: 'teams' }, { key: 'rules', label: 'Règles légales / Rules', resource: 'work-time-rules' }, { key: 'hol', label: 'Jours fériés / Holidays', resource: 'public-holidays' },
  ]} />;
}
