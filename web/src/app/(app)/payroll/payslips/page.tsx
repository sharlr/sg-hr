'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { Button, Card, DataTable, Drawer, Empty, ErrorState, Input, Loading, PageHeader, Pager, StatusBadge } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const pc = usePeriod();
  const [q, setQ] = useState({ q: '', page: 1 });
  const l = useFetch<any>(pc.id ? 'payroll/payslips' : null, { periodId: pc.id, ...q });
  const [open, setOpen] = useState<string | null>(null);
  const d = useFetch<any>(open ? `payroll/payslips/${open}` : null);
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.payslips')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.payslips') }]} actions={<PeriodPicker ctl={pc} />} />
      <Card pad={false} actions={<Input aria-label={t('c.search')} placeholder={t('c.search')} value={q.q} onChange={(e) => setQ({ q: e.target.value, page: 1 })} className="w-56" />} title={pc.period?.code}>
        {l.loading && !l.data ? <Loading /> : l.error ? <ErrorState error={l.error} onRetry={l.reload} /> : !l.data?.data.length ? <Empty /> : <>
          <DataTable rows={l.data.data} onRow={(r) => setOpen(r.id)} cols={[
            { key: 'm', label: t('f.matricule'), render: (r: any) => <span className="font-mono">{r.employee.matricule}</span> }, { key: 'n', label: t('f.name'), render: (r: any) => `${r.employee.lastName} ${r.employee.firstName}` },
            { key: 'workedDays', label: t('f.workedDays'), align: 'end' }, { key: 'gross', label: t('f.gross'), align: 'end', render: (r: any) => fmt.money(r.gross) },
            { key: 'c', label: t('f.employeeContrib'), align: 'end', render: (r: any) => fmt.money(r.employeeContrib) }, { key: 'tx', label: t('f.incomeTax'), align: 'end', render: (r: any) => fmt.money(r.incomeTax) },
            { key: 'net', label: t('f.net'), align: 'end', render: (r: any) => <b>{fmt.money(r.net)}</b> }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
            { key: 'pdf', label: '', render: (r: any) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); api.download(`payroll/payslips/${r.id}/pdf`); }}>PDF</Button> },
          ]} />
          <Pager page={l.data.page} pageSize={l.data.pageSize} total={l.data.total} onPage={(p) => setQ({ ...q, page: p })} />
        </>}
      </Card>
      <Drawer wide open={!!open} onClose={() => setOpen(null)} title={d.data ? `${d.data.employee.matricule} ${d.data.employee.lastName} — ${d.data.period.code}` : ''} footer={open && <Button variant="primary" onClick={() => api.download(`payroll/payslips/${open}/pdf`)}>PDF</Button>}>
        {!d.data ? <Loading /> : <>
          <p className="mb-3 text-sm text-slate-600">{d.data.contract.contractType.code} {d.data.contract.reference} · {d.data.employee.position?.title} · {fmt.num(d.data.workedDays, 2)} j</p>
          <DataTable dense rows={d.data.lines} cols={[{ key: 'rubricCode', label: t('f.rubricCode') }, { key: 'label', label: t('f.label') }, { key: 'q', label: t('f.quantity'), align: 'end', render: (r: any) => r.quantity !== null ? fmt.num(r.quantity, 2) : r.base !== null ? fmt.num(r.base) : '' }, { key: 'rate', label: t('f.rate'), align: 'end', render: (r: any) => r.rate !== null ? (r.rate < 1 ? `${fmt.num(r.rate * 100, 2)} %` : fmt.num(r.rate, 2)) : '' }, { key: 'amount', label: t('f.amount'), align: 'end', render: (r: any) => r.amount ? fmt.num(r.amount, 2) : '' }, { key: 'emp', label: t('f.employerContrib'), align: 'end', render: (r: any) => r.employerAmount ? fmt.num(r.employerAmount, 2) : '' }, { key: 'source', label: t('f.source') }]} />
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">{[['gross', d.data.gross], ['employeeContrib', d.data.employeeContrib], ['incomeTax', d.data.incomeTax], ['net', d.data.net]].map(([k, v]) => <div key={k as string} className="rounded bg-pale p-2"><p className="text-xs text-slate-500">{t(`f.${k}`)}</p><p className="font-semibold text-navy">{fmt.money(v as number)}</p></div>)}</div>
          {d.data.cumuls && <div className="mt-4"><p className="mb-1 text-sm font-semibold text-navy">{t('p.pay.cumuls')} {d.data.cumuls.year} ({d.data.cumuls.months} {t('p.pay.months')})</p><div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">{['gross', 'socialBase', 'employeeContrib', 'employerContrib', 'taxableBase', 'incomeTax', 'otherDeductions', 'net'].map((k) => <div key={k} className="rounded border border-slate-200 p-2"><p className="text-xs text-slate-500">{t(`f.${k}`)}</p><p className="font-medium">{fmt.money(d.data.cumuls[k])}</p></div>)}</div></div>}
        </>}
      </Drawer>
    </Guard>
  );
}
