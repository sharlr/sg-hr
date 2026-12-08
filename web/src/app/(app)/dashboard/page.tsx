'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useCompany } from '@/lib/theme';
import { Button } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useFetch, todayStr, monthStart } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Card, ErrorState, Field, Input, Kpi, Loading, PageHeader } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { Donut, HBars, Lines, VBars } from '@/components/charts';
import { Guard } from '@/components/shell';

export default function Dashboard() {
  const { t, fmt } = useI18n();
  const { can, me } = useSession();
  const { companyId } = useCompany();
  const router = useRouter();
  const [f, setF] = useState({ asOf: todayStr(), from: monthStart(todayStr()), to: todayStr(), companyId: '', establishmentId: '' });
  useEffect(() => { setF((x) => ({ ...x, companyId, establishmentId: '' })); }, [companyId]);
  const { data, loading, error, reload } = useFetch<any>('reports/dashboard', f);
  const hour = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Djibouti', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
  const greet = t(hour < 12 ? 'greet.morning' : hour < 18 ? 'greet.afternoon' : 'greet.evening');
  const today = todayStr();
  const preset = (k: 'm' | 'lm' | 'y') => {
    const y = +today.slice(0, 4), m = +today.slice(5, 7);
    if (k === 'm') setF({ ...f, from: monthStart(today), to: today, asOf: today });
    if (k === 'lm') { const s = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); const e = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10); setF({ ...f, from: s, to: e, asOf: e }); }
    if (k === 'y') setF({ ...f, from: `${y}-01-01`, to: today, asOf: today });
  };
  const drill = (extra: Record<string, string> = {}) => router.push(`/reports?${new URLSearchParams({ asOf: f.asOf, companyId: f.companyId, establishmentId: f.establishmentId, ...extra }).toString()}`);
  return (
    <Guard perm="dashboard.view">
      <div className="mb-5 border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-bold text-navy">{greet} <span className="text-teal-700">{me?.user.name}</span> !</h1>
        <h2 className="mt-3 text-xl font-semibold text-navy">{t('greet.overview')}</h2>
        <p className="text-sm text-slate-500">{t('greet.snapshot', { from: fmt.date(f.from), to: fmt.date(f.to) })} · {t('p.dashboard.sub')}</p>
      </div>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Field label={t('c.asOf')}><Input type="date" value={f.asOf} onChange={(e) => setF({ ...f, asOf: e.target.value })} /></Field>
          <Field label={t('c.from')}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label={t('c.to')}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label={t('f.companyId')}><RefSelect resource="companies" value={f.companyId} onChange={(v) => setF({ ...f, companyId: v ?? '', establishmentId: '' })} placeholder={t('c.all')} /></Field>
          <Field label={t('f.establishmentId')}><RefSelect resource="establishments" value={f.establishmentId} onChange={(v) => setF({ ...f, establishmentId: v ?? '' })} placeholder={t('c.all')} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => preset('m')}>{t('period.thisMonth')}</Button><Button size="sm" onClick={() => preset('lm')}>{t('period.lastMonth')}</Button><Button size="sm" onClick={() => preset('y')}>{t('period.thisYear')}</Button></div>
      </Card>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
        <div className="space-y-5">
          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t('s.hr')}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Kpi label={t('k.headcount')} value={fmt.num(data.hr.headcount)} hint={`${t('c.asOf')} ${fmt.date(data.asOf)}`} href={`/reports?asOf=${f.asOf}&companyId=${f.companyId}&establishmentId=${f.establishmentId}`} />
              <Kpi label={t('k.hires')} value={fmt.num(data.hr.hires)} hint={`${fmt.date(data.from)} → ${fmt.date(data.to)}`} />
              <Kpi label={t('k.exits')} value={fmt.num(data.hr.exits)} />
              <Kpi label={t('k.turnover')} value={fmt.pct(data.hr.turnoverRate)} />
              <Kpi label={t('k.absenteeism')} value={fmt.pct(data.hr.absenteeismRate)} hint={`${fmt.num(data.hr.absenceHours)} h`} href="/attendance/absences" tone={data.hr.absenteeismRate > 5 ? 'warn' : undefined} />
              {can('salary.view') && data.payroll?.period ? <Kpi label={t('k.payrollMass')} value={fmt.money(data.payroll.gross)} hint={`${data.payroll.period} · ${t(`e.${data.payroll.status}`)}`} href="/payroll/calculation" /> : <Kpi label={t('k.contractsExpiring')} value={fmt.num(data.alerts.contractsExpiring)} href="/hr/contracts" tone={data.alerts.contractsExpiring ? 'warn' : undefined} />}
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t('s.ops')}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
              <Kpi label={t('k.planned')} value={fmt.num(data.operations.plannedToday)} href="/planning/schedule" />
              <Kpi label={t('k.controlled')} value={fmt.num(data.operations.controlledToday)} href="/attendance" />
              <Kpi label={t('k.lateness')} value={fmt.num(data.operations.lateness)} href="/attendance" tone={data.operations.lateness ? 'warn' : undefined} />
              <Kpi label={t('k.absences')} value={fmt.num(data.operations.absences)} href="/attendance/absences" />
              <Kpi label={t('k.overtime')} value={fmt.num(data.operations.overtimeHours, 1)} hint={`${t('e.VALIDATED')}: ${fmt.num(data.operations.overtimeValidatedHours, 1)}`} href="/attendance/overtime" />
              <Kpi label={t('k.missingControls')} value={fmt.num(data.operations.missingControls)} href="/attendance" tone={data.operations.missingControls ? 'crit' : undefined} />
              <Kpi label={t('k.anomalies')} value={fmt.num(data.operations.openAnomalies)} href="/attendance" tone={data.operations.openAnomalies ? 'warn' : undefined} />
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t('s.rec')}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Kpi label={t('k.applications')} value={fmt.num(data.recruitment.applications)} href="/recruitment" />
              <Kpi label={t('k.recruitHires')} value={fmt.num(data.recruitment.hires)} href="/recruitment" />
              <Kpi label={t('k.sessions')} value={fmt.num(data.training.sessions)} href="/hr/training" />
              <Kpi label={t('k.certExpiring')} value={fmt.num(data.training.certificationsExpiring)} href="/hr/training" tone={data.training.certificationsExpiring ? 'warn' : undefined} />
              <Kpi label={t('k.contractsExpiring')} value={fmt.num(data.alerts.contractsExpiring)} href="/hr/contracts" tone={data.alerts.contractsExpiring ? 'warn' : undefined} />
            </div>
          </section>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card title={t('ch.byEst')}><HBars data={data.hr.byEstablishment} onClick={(d) => drill({ establishmentId: d.id ?? '' })} /></Card>
            <Card title={t('ch.contracts')}><Donut data={Object.entries(data.hr.contractTypes as Record<string, number>).filter(([, v]) => v > 0).map(([k, v]) => ({ name: t(`e.${k}`), value: v }))} /></Card>
            <Card title={t('ch.hiresExits')}><Lines data={data.hr.hireTrend} keys={['hires', 'exits']} labels={{ hires: t('k.hires'), exits: t('k.exits') }} /></Card>
            <Card title={t('ch.byDept')} className="xl:col-span-2"><HBars data={data.hr.byDepartment} onClick={(d) => drill({ departmentId: d.id ?? '' })} /></Card>
            {can('salary.view') && data.payroll?.trend?.length ? <Card title={t('ch.payrollTrend')}><VBars data={data.payroll.trend} x="period" y="gross" label={t('f.gross')} /></Card> : <Card title={t('ch.byCompany')}><HBars data={data.hr.byCompany} onClick={(d) => drill({ companyId: d.id ?? '' })} /></Card>}
          </div>
          <p className="text-xs text-slate-500">{t('c.rule')} : <span className="font-mono">{data.populationRule}</span></p>
        </div>
      )}
    </Guard>
  );
}
