'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { addDaysStr, todayStr, useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Empty, ErrorState, Field, Input, Kpi, Loading, PageHeader, Pager, Select, StatusBadge, useToast } from '@/components/ui';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ from: addDaysStr(todayStr(), -30), to: todayStr(), status: '', page: 1 });
  const { data, loading, error, reload } = useFetch<any>('overtime', f);
  const [busy, setBusy] = useState(false);
  const sum = (k: string) => (data?.sums ?? []).reduce((s: number, x: any) => s + (x._sum[k] ?? 0), 0);
  return (
    <Guard perm="overtime.view">
      <PageHeader title={t('nav.overtime')} crumbs={[{ label: t('nav.g.control') }, { label: t('nav.overtime') }]} actions={(can('overtime.create') || can('overtime.validate')) && <Button variant="primary" loading={busy} onClick={async () => { setBusy(true); try { const r = await api.post('attendance/overtime/calculate', { from: f.from, to: f.to }); toast.push(`${t('c.done')} — ${r.upserted}`); reload(); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>{t('c.calculate')} ({fmt.date(f.from)} → {fmt.date(f.to)})</Button>} />
      <p className="mb-3 rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.ot.rule')}</p>
      <Card className="mb-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label={t('c.from')}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, page: 1 })} /></Field>
        <Field label={t('c.to')}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value, page: 1 })} /></Field>
        <Field label={t('f.status')}><Select value={f.status} placeholder={t('c.all')} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} options={['CALCULATED', 'SUBMITTED', 'VALIDATED', 'REJECTED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
      </div></Card>
      {data && <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Excédent (h)" value={fmt.num(sum('excessMinutes') / 60, 1)} /><Kpi label={`${t('e.VALIDATED')} (h)`} value={fmt.num(sum('validatedMinutes') / 60, 1)} />
        <Kpi label={t('p.ot.t1')} value={fmt.num(sum('tier1Minutes') / 60, 1)} /><Kpi label={t('p.ot.t2')} value={fmt.num(sum('tier2Minutes') / 60, 1)} /><Kpi label={`${t('p.ot.holiday')} (h)`} value={fmt.num(sum('holidayMinutes') / 60, 1)} />
      </div>}
      <Card pad={false}>{loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? <Empty /> : <>
        <DataTable rows={data.data} cols={[
          { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName}` }, { key: 'd', label: t('p.ot.week'), render: (r: any) => fmt.date(r.date) },
          { key: 'p', label: t('p.att.planned'), align: 'end', render: (r: any) => `${fmt.num(r.plannedMinutes / 60, 1)} h` }, { key: 'a', label: t('p.att.actual'), align: 'end', render: (r: any) => `${fmt.num(r.actualMinutes / 60, 1)} h` },
          { key: 'x', label: 'Excédent', align: 'end', render: (r: any) => `${fmt.num(r.excessMinutes / 60, 2)} h` }, { key: 'h', label: t('p.ot.holiday'), align: 'end', render: (r: any) => r.holidayMinutes ? `${fmt.num(r.holidayMinutes / 60, 2)} h` : '—' }, { key: 'b', label: '+25 % / +50 %', render: (r: any) => r.tier1Minutes || r.tier2Minutes ? `${fmt.num(r.tier1Minutes / 60, 2)} h / ${fmt.num(r.tier2Minutes / 60, 2)} h` : '—' },
          { key: 'r', label: t('e.REPLACEMENT'), render: (r: any) => (r.fromReplacement ? '✓' : '—') }, { key: 'tr', label: 'Traitement', render: (r: any) => t(`e.${r.treatment}`) },
          { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
          { key: 'act', label: '', render: (r: any) => r.status === 'CALCULATED' && (can('overtime.create') || can('overtime.validate')) ? <Button size="sm" variant="ghost" onClick={() => api.post(`overtime/${r.id}/submit`).then(reload).catch(toast.error)}>{t('c.submit')}</Button> : null },
        ]} />
        <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setF({ ...f, page: p })} />
      </>}</Card>
    </Guard>
  );
}
