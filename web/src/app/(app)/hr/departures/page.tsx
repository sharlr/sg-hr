'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, StatusBadge, Textarea, useToast } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any[]>('departures');
  const [f, setF] = useState<any>(null);
  const [detail, setDetail] = useState<any>(null);
  return (
    <Guard perm="departures.view">
      <PageHeader title={t('nav.departures')} crumbs={[{ label: t('nav.g.hr') }, { label: t('nav.departures') }]} actions={can('departures.create') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setF({ reason: 'RESIGNATION', exitDate: todayStr() })}>{t('c.new')}</Button>} />
      <Card pad={false}>
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.length ? <Empty /> : <DataTable rows={data} onRow={setDetail} cols={[
          { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName} ${r.employee.firstName}` },
          { key: 'reason', label: t('f.reason'), render: (r: any) => t(`e.${r.reason}`) }, { key: 'exitDate', label: t('f.exitDate'), render: (r: any) => fmt.date(r.exitDate) },
          { key: 's', label: 'Ancienneté', align: 'end', render: (r: any) => fmt.num(r.seniorityYears, 2) },
          ...(can('salary.view') ? [{ key: 'fs', label: 'Solde de tout compte', align: 'end' as const, render: (r: any) => fmt.money(r.finalSettlement) }] : []),
          { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
          { key: 'acc', label: 'Accès', render: (r: any) => (r.accessDeactivated ? '🔒' : '—') },
          { key: 'a', label: '', render: (r: any) => r.status === 'DRAFT' && can('departures.validate') ? <Button size="sm" variant="teal" onClick={async (ev) => { ev.stopPropagation(); if (!confirm(t('c.confirm') + ' ?')) return; try { await api.post(`departures/${r.id}/validate`); toast.push(t('c.done')); reload(); } catch (e) { toast.error(e); } }}>{t('c.validate')}</Button> : null },
        ]} />}
      </Card>
      <Drawer open={!!f} onClose={() => setF(null)} title={t('nav.departures')} footer={<><Button onClick={() => setF(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('departures', f); toast.push(t('c.done')); setF(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.calculate')}</Button></>}>
        {f && <div className="space-y-3">
          <Field label={t('c.employee')} required><RefSelect resource="employees" value={f.employeeId} onChange={(v) => setF({ ...f, employeeId: v })} /></Field>
          <Field label={t('f.reason')} required><Select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} options={['RESIGNATION', 'DISMISSAL', 'CDD_END', 'RETIREMENT', 'MUTUAL', 'DEATH', 'OTHER'].map((x) => ({ value: x, label: t(`e.${x}`) }))} /></Field>
          <Field label="Notification / Notice"><Input type="date" value={f.noticeDate ?? ''} onChange={(e) => setF({ ...f, noticeDate: e.target.value || undefined })} /></Field>
          <Field label={t('f.exitDate')} required><Input type="date" value={f.exitDate} onChange={(e) => setF({ ...f, exitDate: e.target.value })} /></Field>
          <Field label={t('f.notes')}><Textarea value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!detail} onClose={() => setDetail(null)} title={t('c.details')}>
        {detail && <pre className="whitespace-pre-wrap rounded bg-pale p-3 text-xs">{JSON.stringify(detail.calculationDetail ?? { info: t('c.noAccess') }, null, 2)}</pre>}
      </Drawer>
    </Guard>
  );
}
