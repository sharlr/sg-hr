'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { TabbedResources } from '@/components/tabbed';
import { ResourceView, RefSelect } from '@/components/resource';
import { Badge, Button, Card, Checkbox, DataTable, Drawer, Empty, ErrorState, Loading, Select, StatusBadge, useToast } from '@/components/ui';
import Link from 'next/link';

function SessionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, reload } = useFetch<any>(`training/sessions/${id}`);
  const [emp, setEmp] = useState<string | null>(null);
  const [cand, setCand] = useState<string | null>(null);
  const waiting = useFetch<any[]>('training/pending');
  if (!data) return <Loading />;
  const enrol = async (body: any) => { try { await api.post(`training/sessions/${id}/enrol`, body); setEmp(null); setCand(null); reload(); waiting.reload(); } catch (e) { toast.error(e); } };
  const mark = async (r: any, v: any) => { try { await api.post(`training/sessions/${id}/attendance`, { attendanceId: r.id, attended: r.attended, result: r.result, ...v }); } catch (e) { toast.error(e); } reload(); };
  const done = data.status === 'COMPLETED';
  // a validated session stays correctable by training managers
  const open = done ? can('training.validate') : can('training.update') && data.status !== 'CANCELLED';
  // people still waiting for this mandatory training
  const todo = data.kind ? (waiting.data ?? []).filter((p) => p.kinds[data.kind].status === 'TODO') : [];
  const key = (p: any) => (p.type === 'CANDIDATE' ? 'candidateIds' : 'employeeIds');
  return (
    <Drawer wide open onClose={onClose} title={data.title} footer={open && !done ? <Button variant="teal" onClick={async () => { try { const r = await api.post(`training/sessions/${id}/complete`); toast.push(`${t('c.done')} — certifications: ${r.certificationsIssued}`); reload(); waiting.reload(); } catch (e) { toast.error(e); } }}>✓ {t('p.trn.validate')}</Button> : undefined}>
      <p className="mb-3 text-sm text-slate-600">{fmt.date(data.startDate)} → {fmt.date(data.endDate)} · {[data.nature, data.mode && t(`e.${data.mode}`), data.durationHours && `${fmt.num(Number(data.durationHours), 1)} h`, data.provider?.name, data.trainer && `${t('f.trainer')} : ${data.trainer}`].filter(Boolean).join(' · ')} · <StatusBadge value={data.status} /> · {data.attendance.length}/{data.capacity}</p>
      {open && done && <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">ℹ {t('p.trn.correcting')}</p>}
      {open && todo.length > 0 && <Card className="mb-3" title={`${t('p.trn.waiting')} (${todo.length})`} actions={<Button size="sm" onClick={() => enrol({ candidateIds: todo.filter((p) => p.type === 'CANDIDATE').map((p) => p.id), employeeIds: todo.filter((p) => p.type === 'EMPLOYEE').map((p) => p.id) })}>{t('p.trn.enrolAll')}</Button>}>
        <div className="flex flex-wrap gap-1.5">{todo.map((p) => <button key={p.id} onClick={() => enrol({ [key(p)]: [p.id] })} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs hover:border-teal-600">+ {p.lastName} {p.firstName} <span className="text-slate-400">({t(`p.trn.${p.type}`)})</span></button>)}</div>
      </Card>}
      {open && <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <div className="flex gap-2"><div className="flex-1"><RefSelect resource="employees" value={emp} onChange={setEmp} placeholder={t('p.trn.addEmployee')} /></div><Button disabled={!emp} onClick={() => enrol({ employeeIds: [emp] })}>{t('c.add')}</Button></div>
        <div className="flex gap-2"><div className="flex-1"><RefSelect resource="candidates" value={cand} onChange={setCand} placeholder={t('p.trn.addCandidate')} /></div><Button disabled={!cand} onClick={() => enrol({ candidateIds: [cand] })}>{t('c.add')}</Button></div>
      </div>}
      {!data.attendance.length ? <Empty /> : <DataTable dense rows={data.attendance} cols={[
        { key: 'e', label: t('c.employee'), render: (r: any) => r.employee ? `${r.employee.matricule} ${r.employee.lastName} ${r.employee.firstName}` : <span>{r.candidate?.lastName} {r.candidate?.firstName} <Badge>{t('p.trn.CANDIDATE')}</Badge></span> },
        { key: 'a', label: t('f.attended'), render: (r: any) => <Checkbox label="" checked={r.attended} disabled={!open} onChange={(v) => mark(r, { attended: v, result: v ? 'Admis' : 'Absent' })} /> },
        { key: 'result', label: t('f.result'), render: (r: any) => open && r.attended ? <Select value={r.result ?? 'Admis'} onChange={(e) => mark(r, { result: e.target.value })} options={['Admis', 'Non admis'].map((x) => ({ value: x, label: x }))} /> : r.result ?? '—' },
      ]} />}
    </Drawer>
  );
}
function Sessions() {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  return <><ResourceView name="training-sessions" title={t('k.sessions')} onOpen={(r) => setOpen(String(r.id))} />{open && <SessionDrawer id={open} onClose={() => setOpen(null)} />}</>;
}
/** Mandatory hiring trainings: who still has to follow what (candidates, then employees hired before the end of the trainings). */
function Pending() {
  const { t, fmt } = useI18n();
  const { data, loading, error, reload } = useFetch<any[]>('training/pending');
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const cell = (k: string) => ({ key: k, label: t(`e.${k}`), render: (p: any) => { const x = p.kinds[k]; return <Badge tone={x.status === 'DONE' ? 'ok' : x.status === 'PLANNED' ? 'warn' : 'crit'}>{t(`p.trn.${x.status}`)}{x.date ? ` ${fmt.date(x.date)}` : ''}</Badge>; } });
  return <><p className="mb-3 rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.trn.help')}</p>
    <Card title={t('p.trn.pending')} pad={false}>{!data.length ? <Empty /> : <DataTable dense rows={data} cols={[
      { key: 'n', label: t('f.lastName'), render: (p: any) => p.type === 'EMPLOYEE' ? <Link className="text-teal-700 hover:underline" href={`/hr/employees/${p.id}`}>{p.matricule} {p.lastName} {p.firstName}</Link> : `${p.lastName} ${p.firstName}` },
      { key: 'type', label: t('f.type'), render: (p: any) => t(`p.trn.${p.type}`) }, { key: 'phone', label: t('f.phone') }, cell('BASE'), cell('EPI'), cell('PS'),
    ]} />}</Card></>;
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
    { key: 's', label: t('k.sessions'), content: <Sessions /> }, { key: 'o', label: t('p.trn.pending'), content: <Pending /> }, { key: 'n', label: t('f.topic'), content: <Needs /> },
    { key: 'x', label: t('k.certExpiring'), content: <Expiring /> }, { key: 'c', label: 'Certifications', resource: 'certifications' }, { key: 'p', label: t('f.providerId'), resource: 'training-providers' },
  ]} />;
}
