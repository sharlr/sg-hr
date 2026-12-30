'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, Field, Input, Loading, Textarea, useToast } from '@/components/ui';
import { ResourceView } from '@/components/resource';
import { TabbedResources } from '@/components/tabbed';
import Link from 'next/link';

/** Probation decision (renew once / confirm) and the letters to print. */
function ProbationDrawer({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [until, setUntil] = useState('');
  const act = async (body: any) => { try { await api.post(`contracts/${c.id}/probation`, body); toast.push(t('c.done')); onDone(); } catch (e) { toast.error(e); } };
  const edit = can('contracts.update') && c.probationStatus !== 'CONFIRMED';
  return <Drawer open onClose={onClose} title={`${t('p.pe.title')} — ${c.reference}`}>
    <div className="space-y-3 text-sm">
      <p className="rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.pe.help')}</p>
      <p>{t('f.probationEndDate')} : <b>{fmt.date(c.probationEndDate)}</b>{c.probationRenewedUntil && <> · {t('f.probationRenewedUntil')} <b>{fmt.date(c.probationRenewedUntil)}</b></>}{c.probationStatus && <> · <b>{t(`e.${c.probationStatus}`)}</b></>}</p>
      {edit && c.probationStatus !== 'RENEWED' && <div className="flex items-end gap-2"><Field label={t('p.pe.renew')}><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field><Button disabled={!until} onClick={() => act({ action: 'RENEW', until })}>↻ {t('p.pe.renew')}</Button></div>}
      {edit && <Button variant="teal" onClick={() => act({ action: 'CONFIRM' })}>✓ {t('p.pe.confirm')}</Button>}
      <div className="flex gap-2">
        {c.probationStatus === 'RENEWED' && <Button variant="ghost" onClick={() => api.download(`contracts/${c.id}/probation-letter?kind=renewal`)}>🖨 {t('p.pe.renewLetter')}</Button>}
        {c.probationStatus === 'CONFIRMED' && <Button variant="ghost" onClick={() => api.download(`contracts/${c.id}/probation-letter?kind=confirmation`)}>🖨 {t('p.pe.confirmLetter')}</Button>}
      </div>
    </div>
  </Drawer>;
}

function Alerts() {
  const { t, fmt } = useI18n();
  const { data, loading, reload } = useFetch<any>('contracts/alerts', { days: 45 });
  const [pe, setPe] = useState<any>(null);
  if (loading || !data) return <Loading />;
  const emp = (r: any) => <Link className="text-teal-700 hover:underline" href={`/hr/employees/${r.employee?.id ?? r.id}`}>{(r.employee ?? r).matricule} {(r.employee ?? r).lastName}</Link>;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card title={`${t('k.contractsExpiring')} (${data.expiring.length})`} pad={false}>{!data.expiring.length ? <Empty /> : <DataTable dense rows={data.expiring} cols={[{ key: 'e', label: t('c.employee'), render: emp }, { key: 'reference', label: t('f.reference') }, { key: 'endDate', label: t('f.endDate'), render: (r: any) => fmt.date(r.endDate) }]} />}</Card>
      <Card title={`${t('f.probationEndDate')} (${data.probation.length})`} pad={false}>{!data.probation.length ? <Empty /> : <DataTable dense rows={data.probation} cols={[{ key: 'e', label: t('c.employee'), render: emp }, { key: 'reference', label: t('f.reference') }, { key: 'p', label: t('f.probationEndDate'), render: (r: any) => <span className={(r.probationRenewedUntil ?? r.probationEndDate) < new Date().toISOString().slice(0, 10) ? 'font-semibold text-crit-600' : ''}>{fmt.date(r.probationRenewedUntil ?? r.probationEndDate)}{r.probationStatus ? ` (${t(`e.${r.probationStatus}`)})` : ''}</span> }, { key: 'x', label: '', render: (r: any) => <Button size="sm" variant="ghost" onClick={() => setPe(r)}>{t('p.pe.title')}</Button> }]} />}</Card>
      {pe && <ProbationDrawer c={pe} onClose={() => setPe(null)} onDone={() => { setPe(null); reload(); }} />}
      <Card title={`${t('p.pay.blocked')} (${data.noContract.length})`} pad={false}>{!data.noContract.length ? <Empty /> : <DataTable dense rows={data.noContract} cols={[{ key: 'e', label: t('c.employee'), render: emp }, { key: 'h', label: t('f.hireDate'), render: (r: any) => fmt.date(r.hireDate) }]} />}</Card>
    </div>
  );
}

function Contracts() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [act, setAct] = useState<{ kind: 'renew' | 'amend' | 'terminate'; id: string; v: Record<string, any> } | null>(null);
  const [k, setK] = useState(0);
  const [pe, setPe] = useState<any>(null);
  const submit = async () => {
    try { await api.post(`contracts/${act!.id}/${act!.kind}`, act!.v); toast.push(t('c.done')); setAct(null); setK((x) => x + 1); } catch (e) { toast.error(e); }
  };
  return (
    <>
      <ResourceView key={k} name="contracts" title={t('nav.contracts')} extraActions={(r) => <>
        <Button size="sm" variant="ghost" onClick={() => api.download(`contracts/${r.id}/pdf`)}>{t('c.print')}</Button>
        {can('contracts.create') && r.status === 'ACTIVE' && r.endDate ? <Button size="sm" variant="ghost" onClick={() => setAct({ kind: 'renew', id: String(r.id), v: { endDate: '' } })}>↻</Button> : null}
        {r.status === 'ACTIVE' && r.probationEndDate ? <Button size="sm" variant="ghost" title={t('p.pe.title')} onClick={() => setPe(r)}>PE</Button> : null}
        {can('contracts.update') && r.status === 'ACTIVE' ? <Button size="sm" variant="ghost" onClick={() => setAct({ kind: 'amend', id: String(r.id), v: { effectiveDate: '', description: '' } })}>±</Button> : null}
        {can('contracts.update') && r.status === 'ACTIVE' ? <Button size="sm" variant="ghost" onClick={() => setAct({ kind: 'terminate', id: String(r.id), v: { endDate: '', reason: '' } })}>✕</Button> : null}
      </>} />
      {pe && <ProbationDrawer c={pe} onClose={() => setPe(null)} onDone={() => { setPe(null); setK((x) => x + 1); }} />}
      <Drawer open={!!act} onClose={() => setAct(null)} title={act?.kind === 'renew' ? 'Renouvellement / Renewal' : act?.kind === 'amend' ? 'Avenant / Amendment' : t('e.TERMINATED')} footer={<><Button onClick={() => setAct(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={submit}>{t('c.save')}</Button></>}>
        {act && <div className="space-y-3">
          {act.kind === 'renew' && <><Field label={t('f.endDate')}><Input type="date" value={act.v.endDate} onChange={(e) => setAct({ ...act, v: { ...act.v, endDate: e.target.value } })} /></Field>{can('salary.view') && <Field label={t('f.baseSalary')}><Input type="number" value={act.v.baseSalary ?? ''} onChange={(e) => setAct({ ...act, v: { ...act.v, baseSalary: e.target.value ? Number(e.target.value) : undefined } })} /></Field>}</>}
          {act.kind === 'amend' && <><Field label={t('f.effectiveDate')} required><Input type="date" value={act.v.effectiveDate} onChange={(e) => setAct({ ...act, v: { ...act.v, effectiveDate: e.target.value } })} /></Field><Field label={t('f.description')} required><Textarea value={act.v.description} onChange={(e) => setAct({ ...act, v: { ...act.v, description: e.target.value } })} /></Field>{can('salary.view') && <Field label={t('f.newSalary')}><Input type="number" value={act.v.newSalary ?? ''} onChange={(e) => setAct({ ...act, v: { ...act.v, newSalary: e.target.value ? Number(e.target.value) : undefined } })} /></Field>}<Field label={t('f.newEndDate')}><Input type="date" value={act.v.newEndDate ?? ''} onChange={(e) => setAct({ ...act, v: { ...act.v, newEndDate: e.target.value || undefined } })} /></Field></>}
          {act.kind === 'terminate' && <><Field label={t('f.endDate')} required><Input type="date" value={act.v.endDate} onChange={(e) => setAct({ ...act, v: { ...act.v, endDate: e.target.value } })} /></Field><Field label={t('f.reason')} required><Textarea value={act.v.reason} onChange={(e) => setAct({ ...act, v: { ...act.v, reason: e.target.value } })} /></Field></>}
        </div>}
      </Drawer>
    </>
  );
}

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="contracts.view" titleKey="nav.contracts" groupKey="nav.g.hr" tabs={[
    { key: 'c', label: t('nav.contracts'), content: <Contracts /> },
    { key: 'a', label: 'Alertes / Alerts', content: <Alerts /> },
    { key: 'am', label: 'Avenants / Amendments', resource: 'contract-amendments' },
    { key: 'ty', label: t('f.contractTypeId'), resource: 'contract-types' },
  ]} />;
}
