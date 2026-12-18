'use client';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Card, DataTable, Empty, Kpi, Loading, PageHeader, StatusBadge } from '@/components/ui';
import { Guard } from '@/components/shell';
import { Donut, HBars } from '@/components/charts';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const dash = useFetch<any>('reports/dashboard', { asOf: todayStr() });
  const alerts = useFetch<any>(can('contracts.view') ? 'contracts/alerts' : null, { days: 30 });
  const leave = useFetch<any>(can('leave.view') ? 'leave/requests' : null, { status: 'REQUESTED' });
  const docs = useFetch<any[]>('employees/expiring-documents', { days: 60 });
  const certs = useFetch<any[]>(can('training.view') ? 'training/expiring' : null, { days: 60 });
  if (dash.loading && !dash.data) return <Loading />;
  const d = dash.data;
  const emp = (e: any) => <Link className="text-teal-700 hover:underline" href={`/hr/employees/${e.id}`}>{e.matricule} {e.lastName}</Link>;
  return (
    <Guard perm="employees.view">
      <PageHeader title={t('nav.hrOverview')} crumbs={[{ label: t('nav.g.hr') }, { label: t('nav.hrOverview') }]} />
      {d && <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Kpi label={t('k.headcount')} value={fmt.num(d.hr.headcount)} href="/reports" />
        <Kpi label="CDI" value={fmt.num(d.hr.contractTypes.CDI ?? 0)} /><Kpi label="CDD" value={fmt.num(d.hr.contractTypes.CDD ?? 0)} />
        <Kpi label={t('e.NONE')} value={fmt.num(d.hr.contractTypes.NONE ?? 0)} tone={d.hr.contractTypes.NONE ? 'crit' : undefined} href="/hr/contracts" />
        <Kpi label={t('k.hires')} value={fmt.num(d.hr.hires)} /><Kpi label={t('k.exits')} value={fmt.num(d.hr.exits)} />
      </div>}
      <Card className="mb-4" title={`${t('p.emp.docsExpiring')} (${docs.data?.length ?? 0})`} pad={false}>{!docs.data?.length ? <Empty /> : <DataTable dense rows={docs.data.slice(0, 30).map((r: any, i: number) => ({ ...r, id: i }))} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => emp(r.employee) }, { key: 'k', label: t('f.type'), render: (r: any) => t(`e.${r.kind}`) }, { key: 'n', label: 'N°', render: (r: any) => r.number ?? '—' }, { key: 'x', label: t('f.expiresAt'), render: (r: any) => <span className={r.expired ? 'font-semibold text-crit-600' : 'text-amber-700'}>{fmt.date(r.expiresAt)}{r.expired ? ` — ${t('p.emp.expired')}` : ''}</span> }]} />}</Card>
      <div className="grid gap-4 xl:grid-cols-3">
        {d && <Card title={t('ch.byEst')}><HBars data={d.hr.byEstablishment} /></Card>}
        {d && <Card title={t('ch.contracts')}><Donut data={Object.entries(d.hr.contractTypes as Record<string, number>).filter(([, v]) => v > 0).map(([k, v]) => ({ name: t(`e.${k}`), value: v }))} /></Card>}
        <Card title={`${t('nav.leave')} — ${t('e.REQUESTED')}`} pad={false}>{!leave.data?.data?.length ? <Empty /> : <DataTable dense rows={leave.data.data.slice(0, 8)} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => emp(r.employee) }, { key: 't', label: t('f.leaveTypeId'), render: (r: any) => r.leaveType.name }, { key: 's', label: t('c.from'), render: (r: any) => fmt.date(r.startDate) }, { key: 'days', label: t('f.days'), align: 'end' }]} />}</Card>
        <Card title={t('k.contractsExpiring')} pad={false}>{!alerts.data?.expiring?.length ? <Empty /> : <DataTable dense rows={alerts.data.expiring} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => emp(r.employee) }, { key: 'x', label: t('f.endDate'), render: (r: any) => fmt.date(r.endDate) }]} />}</Card>
        <Card title={t('p.pay.blocked')} pad={false}>{!alerts.data?.noContract?.length ? <Empty /> : <DataTable dense rows={alerts.data.noContract} cols={[{ key: 'e', label: t('c.employee'), render: emp }, { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} />}</Card>
        <Card title={t('k.certExpiring')} pad={false}>{!certs.data?.length ? <Empty /> : <DataTable dense rows={certs.data.slice(0, 10)} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => emp(r.employee) }, { key: 'name', label: t('f.name') }, { key: 'x', label: t('f.expiresAt'), render: (r: any) => <span className={r.expired ? 'text-crit-600' : ''}>{fmt.date(r.expiresAt)}</span> }]} />}</Card>
      </div>
    </Guard>
  );
}
