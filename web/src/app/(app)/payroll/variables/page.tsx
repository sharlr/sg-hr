'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Pager, Select, StatusBadge, useToast } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const [q, setQ] = useState({ status: 'PENDING', source: '', page: 1 });
  const v = useFetch<any>(pc.id ? `payroll/periods/${pc.id}/variables` : null, q);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [add, setAdd] = useState<any>(null);
  const locked = pc.period && ['CLOSED', 'APPROVED'].includes(pc.period.status);
  const decide = async (approve: boolean) => { try { const r = await api.post(`payroll/periods/${pc.id}/variables/decide`, { ids: [...sel], approve }); toast.push(`${t('c.done')} (${r.updated})`); setSel(new Set()); v.reload(); } catch (e) { toast.error(e); } };
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.payrollVariables')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.payrollVariables') }]} actions={<>
        <PeriodPicker ctl={pc} />
        {can('payroll.create') && !locked && <Button onClick={async () => { try { const r = await api.post(`payroll/periods/${pc.id}/integrate-hr`); toast.push(`${t('c.done')} — ${r.created} / doublons évités: ${r.skippedDuplicates}`); v.reload(); } catch (e) { toast.error(e); } }}>{t('p.pay.integrate')}</Button>}
        {can('payroll.create') && !locked && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd({ source: 'MANUAL' })}>{t('c.new')}</Button>}
      </>} />
      {locked && <p className="mb-3 rounded bg-navy-50 px-3 py-2 text-xs text-navy">🔒 {t('p.pay.locked')}</p>}
      <Card pad={false} title={`${t('nav.payrollVariables')} ${pc.period?.code ?? ''}`} actions={<>
        <Select aria-label={t('f.status')} value={q.status} placeholder={t('c.all')} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })} options={['PENDING', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} className="w-36" />
        <Select aria-label={t('f.source')} value={q.source} placeholder={t('c.all')} onChange={(e) => setQ({ ...q, source: e.target.value, page: 1 })} options={['IMPORT', 'OVERTIME', 'ABSENCE', 'MANUAL', 'ADJUSTMENT', 'ARREAR'].map((s) => ({ value: s, label: t(`e.${s}`) }))} className="w-36" />
        {can('payroll.validate') && sel.size > 0 && !locked && <><Button size="sm" variant="teal" onClick={() => decide(true)}>{t('c.approve')} ({sel.size})</Button><Button size="sm" variant="danger" onClick={() => decide(false)}>{t('c.reject')}</Button></>}
      </>}>
        {v.loading && !v.data ? <Loading /> : v.error ? <ErrorState error={v.error} onRetry={v.reload} /> : !v.data?.data.length ? <Empty /> : <>
          <DataTable selectable={can('payroll.validate') && !locked} selected={sel} onSelect={setSel} rows={v.data.data} cols={[
            { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName}` }, { key: 'rubricCode', label: t('f.rubricCode') },
            { key: 'quantity', label: t('f.quantity'), align: 'end', render: (r: any) => fmt.num(r.quantity, 2) }, { key: 'amount', label: t('f.amount'), align: 'end', render: (r: any) => fmt.num(r.amount, 2) },
            { key: 'source', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'sourceRef', label: t('f.sourceRef'), render: (r: any) => <span className="font-mono text-[11px] text-slate-500">{r.idempotencyKey.slice(0, 28)}</span> },
            { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'by', label: t('f.validatedBy'), render: (r: any) => r.approvedBy ?? '—' },
          ]} />
          <Pager page={v.data.page} pageSize={v.data.pageSize} total={v.data.total} onPage={(p) => setQ({ ...q, page: p })} />
        </>}
      </Card>
      <Drawer open={!!add} onClose={() => setAdd(null)} title={t('nav.payrollVariables')} footer={<><Button onClick={() => setAdd(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post(`payroll/periods/${pc.id}/variables`, add); toast.push(t('c.saved')); setAdd(null); v.reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
        {add && <div className="space-y-3">
          <Field label={t('c.employee')} required><RefSelect resource="employees" value={add.employeeId} onChange={(x) => setAdd({ ...add, employeeId: x })} /></Field>
          <Field label={t('f.rubricCode')} required><Input value={add.rubricCode ?? ''} placeholder="PRIME_RDT, AVANCE, RAPPEL…" onChange={(e) => setAdd({ ...add, rubricCode: e.target.value.toUpperCase() })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label={t('f.quantity')}><Input type="number" value={add.quantity ?? ''} onChange={(e) => setAdd({ ...add, quantity: e.target.value === '' ? null : Number(e.target.value) })} /></Field><Field label={t('f.amount')}><Input type="number" value={add.amount ?? ''} onChange={(e) => setAdd({ ...add, amount: e.target.value === '' ? null : Number(e.target.value) })} /></Field></div>
          <Field label={t('f.source')}><Select value={add.source} onChange={(e) => setAdd({ ...add, source: e.target.value })} options={['MANUAL', 'ADJUSTMENT', 'ARREAR'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
          {add.source === 'ARREAR' && <Field label={t('f.forPeriodCode')}><Input placeholder="YYYY-MM" value={add.forPeriodCode ?? ''} onChange={(e) => setAdd({ ...add, forPeriodCode: e.target.value })} /></Field>}
        </div>}
      </Drawer>
    </Guard>
  );
}
