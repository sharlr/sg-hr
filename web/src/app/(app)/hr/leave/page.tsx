'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, Pager, Select, StatusBadge, Tabs, Textarea, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';
import { PageHeader } from '@/components/ui';

function Requests() {
  const { t, fmt } = useI18n();
  const { can, me } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState('REQUESTED');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useFetch<any>('leave/requests', { status, page });
  const [f, setF] = useState<any>(null);
  return (
    <Card pad={false} title={t('nav.leave')} actions={<>
      <Select aria-label={t('f.status')} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }} options={['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} placeholder={t('c.all')} className="w-40" />
      <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setF({ employeeId: can('leave.create') ? undefined : me?.user.employeeId })}>{t('c.new')}</Button>
    </>}>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? <Empty /> : <>
        <DataTable rows={data.data} cols={[
          { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName} ${r.employee.firstName}` },
          { key: 't', label: t('f.leaveTypeId'), render: (r: any) => `${r.leaveType.name}${r.leaveType.paid ? '' : ' (' + t('e.false') + ' ' + t('f.paid') + ')'}` },
          { key: 's', label: t('c.from'), render: (r: any) => fmt.date(r.startDate) }, { key: 'e2', label: t('c.to'), render: (r: any) => fmt.date(r.endDate) },
          { key: 'days', label: t('f.days'), align: 'end' }, { key: 'reason', label: t('f.reason') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
          { key: 'a', label: '', render: (r: any) => <div className="flex gap-1">
            {r.status === 'REQUESTED' && can('leave.validate') && <><Button size="sm" variant="teal" onClick={async () => { try { const x = await api.post(`leave/requests/${r.id}/decide`, { approve: true }); toast.push(x.planningConflicts?.length ? `${t('c.done')} — ⚠ ${x.planningConflicts.join(', ')}` : t('c.done'), x.planningConflicts?.length ? 'warn' : 'ok'); reload(); } catch (e) { toast.error(e); } }}>{t('c.approve')}</Button>
              <Button size="sm" variant="ghost" onClick={() => api.post(`leave/requests/${r.id}/decide`, { approve: false }).then(reload).catch(toast.error)}>{t('c.reject')}</Button></>}
            {['REQUESTED', 'APPROVED'].includes(r.status) && can('leave.update') && <Button size="sm" variant="ghost" onClick={() => api.post(`leave/requests/${r.id}/cancel`).then(reload).catch(toast.error)}>{t('c.cancel')}</Button>}
          </div> },
        ]} />
        <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      </>}
      <Drawer open={!!f} onClose={() => setF(null)} title={t('nav.leave')} footer={<><Button onClick={() => setF(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('leave/requests', f); toast.push(t('c.saved')); setF(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.submit')}</Button></>}>
        {f && <div className="space-y-3">
          <Field label={t('c.employee')} required><RefSelect resource="employees" value={f.employeeId} onChange={(v) => setF({ ...f, employeeId: v })} disabled={!can('leave.create')} /></Field>
          <Field label={t('f.leaveTypeId')} required><RefSelect resource="leave-types" value={f.leaveTypeId} onChange={(v) => setF({ ...f, leaveTypeId: v })} /></Field>
          <Field label={t('f.startDate')} required><Input type="date" value={f.startDate ?? ''} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label={t('f.endDate')} required><Input type="date" value={f.endDate ?? ''} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
          <Field label={t('f.reason')}><Textarea value={f.reason ?? ''} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        </div>}
      </Drawer>
    </Card>
  );
}
function Accrual() {
  const { t } = useI18n();
  const toast = useToast();
  const now = new Date();
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth() + 1);
  return <Card title="Acquisition & report / Accrual & carry-forward">
    <div className="flex flex-wrap items-end gap-3">
      <Field label={t('f.year')}><Input type="number" value={y} onChange={(e) => setY(Number(e.target.value))} className="w-28" /></Field>
      <Field label="Mois / Month"><Input type="number" min={1} max={12} value={m} onChange={(e) => setM(Number(e.target.value))} className="w-24" /></Field>
      <Button variant="primary" onClick={async () => { try { const r = await api.post('leave/accrue', { year: y, month: m }); toast.push(`${t('c.done')} (${r.updated})`); } catch (e) { toast.error(e); } }}>{t('f.accrualPerMonth')}</Button>
      <Button onClick={async () => { try { const r = await api.post('leave/carry-forward', { fromYear: y }); toast.push(`${t('c.done')} (${r.updated})`); } catch (e) { toast.error(e); } }}>{t('f.carried')} {y} → {y + 1}</Button>
    </div>
    <p className="mt-2 text-xs text-slate-500">Idempotent : chaque mois / année n&apos;est traité qu&apos;une fois (tracé).</p>
  </Card>;
}
export default function Page() {
  const { t } = useI18n();
  const { can } = useSession();
  const [tab, setTab] = useState('r');
  return (
    <Guard perm="leave.view">
      <PageHeader title={t('nav.leave')} crumbs={[{ label: t('nav.g.hr') }, { label: t('nav.leave') }]} />
      <Tabs tabs={[{ key: 'r', label: t('nav.leave') }, { key: 'b', label: t('f.entitled') }, { key: 'ty', label: t('f.leaveTypeId') }, ...(can('leave.validate') ? [{ key: 'acc', label: t('f.accrualPerMonth') }] : [])]} active={tab} onChange={setTab} />
      {tab === 'r' && <Requests />}{tab === 'b' && <ResourceView name="leave-balances" title={t('f.entitled')} />}{tab === 'ty' && <ResourceView name="leave-types" title={t('f.leaveTypeId')} />}{tab === 'acc' && <Accrual />}
    </Guard>
  );
}
