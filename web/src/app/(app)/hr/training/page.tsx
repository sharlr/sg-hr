'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { TabbedResources } from '@/components/tabbed';
import { ResourceView, RefSelect } from '@/components/resource';
import { Button, Card, Checkbox, DataTable, Drawer, Empty, Loading, StatusBadge, useToast } from '@/components/ui';
import Link from 'next/link';

function SessionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, reload } = useFetch<any>(`training/sessions/${id}`);
  const [emp, setEmp] = useState<string | null>(null);
  if (!data) return <Loading />;
  return (
    <Drawer wide open onClose={onClose} title={data.title} footer={can('training.update') && data.status !== 'COMPLETED' ? <Button variant="teal" onClick={async () => { try { const r = await api.post(`training/sessions/${id}/complete`); toast.push(`${t('c.done')} — certifications: ${r.certificationsIssued}`); reload(); } catch (e) { toast.error(e); } }}>{t('e.COMPLETED')}</Button> : undefined}>
      <p className="mb-3 text-sm text-slate-600">{fmt.date(data.startDate)} → {fmt.date(data.endDate)} · {data.location} · {data.provider?.name} · <StatusBadge value={data.status} /> · {data.attendance.length}/{data.capacity}</p>
      {can('training.update') && data.status !== 'COMPLETED' && <div className="mb-3 flex gap-2"><div className="flex-1"><RefSelect resource="employees" value={emp} onChange={setEmp} /></div><Button disabled={!emp} onClick={async () => { try { await api.post(`training/sessions/${id}/enrol`, { employeeIds: [emp] }); setEmp(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.add')}</Button></div>}
      {!data.attendance.length ? <Empty /> : <DataTable dense rows={data.attendance} cols={[
        { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName} ${r.employee.firstName}` },
        { key: 'a', label: t('f.attended'), render: (r: any) => <Checkbox label="" checked={r.attended} disabled={!can('training.update') || data.status === 'COMPLETED'} onChange={async (v) => { await api.post(`training/sessions/${id}/attendance`, { employeeId: r.employeeId, attended: v, result: v ? 'Présent' : 'Absent' }).catch(toast.error); reload(); }} /> },
        { key: 'result', label: t('f.result') },
      ]} />}
    </Drawer>
  );
}
function Sessions() {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  return <><ResourceView name="training-sessions" title={t('k.sessions')} onOpen={(r) => setOpen(String(r.id))} />{open && <SessionDrawer id={open} onClose={() => setOpen(null)} />}</>;
}
function Needs() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  return <ResourceView name="training-needs" title={t('f.topic')} extraActions={(r, reload) => r.status === 'REQUESTED' && can('training.validate') ? <>
    <Button size="sm" variant="ghost" onClick={() => api.post(`training/needs/${r.id}/decide`, { approve: true }).then(reload).catch(toast.error)}>✓</Button>
    <Button size="sm" variant="ghost" onClick={() => api.post(`training/needs/${r.id}/decide`, { approve: false }).then(reload).catch(toast.error)}>✗</Button></> : null} />;
}
function Expiring() {
  const { t, fmt } = useI18n();
  const { data, loading } = useFetch<any[]>('training/expiring', { days: 90 });
  if (loading || !data) return <Loading />;
  return <Card title={t('k.certExpiring')} pad={false}>{!data.length ? <Empty /> : <DataTable dense rows={data} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => <Link className="text-teal-700 hover:underline" href={`/hr/employees/${r.employee.id}`}>{r.employee.matricule} {r.employee.lastName}</Link> }, { key: 'name', label: t('f.name') }, { key: 'x', label: t('f.expiresAt'), render: (r: any) => <span className={r.expired ? 'font-semibold text-crit-600' : 'text-amber-700'}>{fmt.date(r.expiresAt)}</span> }]} />}</Card>;
}
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="training.view" titleKey="nav.training" groupKey="nav.g.hr" tabs={[
    { key: 's', label: t('k.sessions'), content: <Sessions /> }, { key: 'n', label: t('f.topic'), content: <Needs /> },
    { key: 'x', label: t('k.certExpiring'), content: <Expiring /> }, { key: 'c', label: 'Certifications', resource: 'certifications' }, { key: 'p', label: t('f.providerId'), resource: 'training-providers' },
  ]} />;
}
