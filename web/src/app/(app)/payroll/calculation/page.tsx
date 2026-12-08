'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Play } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Empty, Kpi, Loading, PageHeader, StatusBadge, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const s = useFetch<any>(pc.id ? `payroll/periods/${pc.id}/summary` : null);
  const blocked = useFetch<any[]>(pc.id ? `payroll/periods/${pc.id}/anomalies` : null, { type: 'NO_VALID_CONTRACT' });
  const [run, setRun] = useState<any>(null);
  useEffect(() => {
    if (!run || ['DONE', 'FAILED'].includes(run.status)) return;
    const h = setInterval(async () => { const r = await api.get(`payroll/runs/${run.id}`); setRun(r); if (['DONE', 'FAILED'].includes(r.status)) { s.reload(); blocked.reload(); pc.periods.reload(); r.status === 'DONE' ? toast.push(t('c.done')) : toast.push(r.error, 'crit'); } }, 1500);
    return () => clearInterval(h);
  }, [run]);
  const editable = pc.period && !['CLOSED', 'APPROVED'].includes(pc.period.status);
  const totals = s.data?.totals;
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.payrollCalc')} subtitle={t('p.pay.placeholder')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.payrollCalc') }]} actions={<>
        <PeriodPicker ctl={pc} />
        {can('payroll.create') && editable && <Button variant="primary" icon={<Play className="h-4 w-4" />} loading={run && !['DONE', 'FAILED'].includes(run.status)} onClick={async () => { try { const r = await api.post(`payroll/periods/${pc.id}/calculate`); setRun({ id: r.runId, status: 'QUEUED', progress: 0 }); } catch (e) { toast.error(e); } }}>{t('c.calculate')}</Button>}
        {can('payroll.export') && <Button onClick={() => api.download(`payroll/periods/${pc.id}/journal.xlsx`)}>{t('p.pay.journal')}</Button>}
      </>} />
      {run && !['DONE', 'FAILED'].includes(run.status) && <Card className="mb-3"><p className="mb-1 text-sm">{t(`e.${run.status}`)} — {run.progress ?? 0}%</p><div className="h-2 rounded bg-pale"><div className="h-2 rounded bg-teal-600 transition-all" style={{ width: `${run.progress ?? 0}%` }} /></div><p className="mt-1 text-xs text-slate-500">Traitement en arrière-plan (file BullMQ) — l&apos;interface reste utilisable.</p></Card>}
      {!s.data ? <Loading /> : <>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
          <Kpi label={t('nav.payslips')} value={fmt.num(s.data.payslipCount)} href="/payroll/payslips" />
          <Kpi label={t('p.pay.blocked')} value={fmt.num(blocked.data?.filter((a) => a.status === 'OPEN' || a.status === 'IN_PROGRESS').length ?? 0)} tone={blocked.data?.some((a) => a.status === 'OPEN') ? 'crit' : undefined} href="/payroll/anomalies" />
          {totals && <><Kpi label={t('f.gross')} value={fmt.money(totals.gross)} /><Kpi label={t('f.employeeContrib')} value={fmt.money(totals.employeeContrib)} /><Kpi label={t('f.incomeTax')} value={fmt.money(totals.incomeTax)} /><Kpi label={t('f.net')} value={fmt.money(totals.net)} /></>}
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title={t('p.pay.blocked')} pad={false}>{!blocked.data?.length ? <Empty /> : <DataTable dense rows={blocked.data} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => r.employee ? <Link className="text-teal-700 hover:underline" href={`/hr/employees/${r.employee.id}`}>{r.employee.matricule} {r.employee.lastName}</Link> : '—' }, { key: 'message', label: t('f.message'), render: (r: any) => <span className="text-xs">{r.message}</span> }, { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} />}</Card>
          <Card title="Exécutions / Runs" pad={false}>{!s.data.runs.length ? <Empty /> : <DataTable dense rows={s.data.runs} cols={[{ key: 'startedAt', label: t('f.startedAt'), render: (r: any) => fmt.dateTime(r.startedAt) }, { key: 'startedBy', label: t('f.by') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'stats', label: '', render: (r: any) => r.stats ? <span className="text-xs">{r.stats.payslips} bulletins · {r.stats.blocked} bloqués · {r.stats.anomalies} anomalies</span> : r.error }]} />}</Card>
          <Card title={t('nav.payrollVariables')} pad={false}>{!s.data.variables.length ? <Empty /> : <DataTable dense rows={s.data.variables} cols={[{ key: 'source', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: '_count', label: t('c.count'), align: 'end' }]} />}</Card>
          <Card title={t('nav.payrollAnomalies')} pad={false}>{!s.data.anomalies.length ? <Empty /> : <DataTable dense rows={s.data.anomalies} cols={[{ key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'severity', label: t('f.severity'), render: (r: any) => <StatusBadge value={r.severity} /> }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: '_count', label: t('c.count'), align: 'end' }]} />}</Card>
        </div>
      </>}
    </Guard>
  );
}
