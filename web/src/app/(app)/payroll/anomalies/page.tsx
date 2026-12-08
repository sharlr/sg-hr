'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, StatusBadge, Textarea, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

const TYPES = ['NO_VALID_CONTRACT', 'SALARY_VARIATION', 'DUPLICATE_PAYSLIP', 'DUPLICATE_ITEM', 'TERMINATED_INCLUDED', 'ACTIVE_MISSING', 'UNUSUAL_ITEM', 'NEGATIVE_AMOUNT', 'HEADCOUNT_MISMATCH', 'UNVALIDATED_RULES', 'CALCULATION_ERROR'];
export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const [q, setQ] = useState({ status: 'OPEN', type: '', severity: '' });
  const a = useFetch<any[]>(pc.id ? `payroll/periods/${pc.id}/anomalies` : null, q);
  const [ed, setEd] = useState<any>(null);
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.payrollAnomalies')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.payrollAnomalies') }]} actions={<PeriodPicker ctl={pc} />} />
      <Card className="mb-3"><div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field label={t('f.status')}><Select value={q.status} placeholder={t('c.all')} onChange={(e) => setQ({ ...q, status: e.target.value })} options={['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ACCEPTED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
        <Field label={t('f.type')}><Select value={q.type} placeholder={t('c.all')} onChange={(e) => setQ({ ...q, type: e.target.value })} options={TYPES.map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
        <Field label={t('f.severity')}><Select value={q.severity} placeholder={t('c.all')} onChange={(e) => setQ({ ...q, severity: e.target.value })} options={['CRITICAL', 'WARNING', 'INFO'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
      </div></Card>
      <Card pad={false}>{a.loading && !a.data ? <Loading /> : a.error ? <ErrorState error={a.error} onRetry={a.reload} /> : !a.data?.length ? <Empty /> : <DataTable rows={a.data} onRow={(r) => can('payroll.update') && setEd({ id: r.id, status: r.status === 'OPEN' ? 'IN_PROGRESS' : r.status, assignee: r.assignee ?? '', resolution: r.resolution ?? '', _r: r })} cols={[
        { key: 'severity', label: t('f.severity'), render: (r: any) => <StatusBadge value={r.severity} /> }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) },
        { key: 'e', label: t('c.employee'), render: (r: any) => r.employee ? `${r.employee.matricule} ${r.employee.lastName}` : '—' }, { key: 'message', label: t('f.message'), render: (r: any) => <span className="text-xs">{r.message}</span> },
        { key: 'assignee', label: t('f.assignee') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'rb', label: t('f.resolution'), render: (r: any) => <span className="text-xs">{r.resolution}{r.resolvedBy ? ` (${r.resolvedBy}, ${fmt.date(r.resolvedAt)})` : ''}</span> },
      ]} />}</Card>
      <Drawer open={!!ed} onClose={() => setEd(null)} title={ed ? t(`e.${ed._r.type}`) : ''} footer={<><Button onClick={() => setEd(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { const { id, _r, ...b } = ed; await api.post(`payroll/anomalies/${id}`, b); toast.push(t('c.saved')); setEd(null); a.reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
        {ed && <div className="space-y-3"><p className="rounded bg-pale p-2 text-sm">{ed._r.message}</p>{ed._r.details && <pre className="rounded bg-pale p-2 text-xs">{JSON.stringify(ed._r.details, null, 2)}</pre>}
          <Field label={t('f.status')}><Select value={ed.status} onChange={(e) => setEd({ ...ed, status: e.target.value })} options={['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ACCEPTED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
          <Field label={t('f.assignee')}><Input value={ed.assignee} onChange={(e) => setEd({ ...ed, assignee: e.target.value })} /></Field>
          <Field label={t('f.resolution')} required={['RESOLVED', 'ACCEPTED'].includes(ed.status)}><Textarea value={ed.resolution} onChange={(e) => setEd({ ...ed, resolution: e.target.value })} /></Field></div>}
      </Drawer>
    </Guard>
  );
}
