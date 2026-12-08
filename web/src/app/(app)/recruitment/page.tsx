'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, Drawer, Empty, Field, Input, Loading, Select, StatusBadge, Textarea, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { TabbedResources } from '@/components/tabbed';

const COLS = ['RECEIVED', 'PRESELECTED', 'INTERVIEW', 'EVALUATED', 'SELECTED', 'APPROVED', 'PENDING', 'REJECTED', 'HIRED'];

function Pipeline() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, loading, reload } = useFetch<any[]>('recruitment/pipeline');
  const tr = useFetch<Record<string, string[]>>('recruitment/transitions');
  const [sel, setSel] = useState<any>(null);
  const [conv, setConv] = useState<any>(null);
  const [comment, setComment] = useState('');
  const [newApp, setNewApp] = useState<any>(null);
  if (loading || !data) return <Loading />;
  const move = async (to: string) => { try { await api.post(`recruitment/applications/${sel.id}/transition`, { to, comment }); toast.push(t('c.done')); setSel(null); setComment(''); reload(); } catch (e) { toast.error(e); } };
  return (
    <>
      <div className="mb-3 flex justify-end">{can('recruitment.create') && <Button variant="primary" onClick={() => setNewApp({})}>{t('c.new')} — {t('f.applicationId')}</Button>}</div>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {COLS.map((c) => {
          const items = data.filter((a) => a.status === c);
          return (
            <div key={c} className="w-60 shrink-0 rounded-lg bg-white/60 p-2 ring-1 ring-slate-200">
              <p className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase text-slate-600">{t(`e.${c}`)}<Badge>{items.length}</Badge></p>
              <div className="space-y-2">
                {items.map((a) => (
                  <button key={a.id} onClick={() => setSel(a)} className="block w-full rounded-md border border-slate-200 bg-white p-2 text-start text-sm shadow-card hover:border-teal-600">
                    <p className="font-medium text-navy">{a.candidate.lastName} {a.candidate.firstName}</p>
                    <p className="text-xs text-slate-500">{a.candidate.occupation} · {a.candidate.experienceYears} ans</p>
                    {a.requisition && <p className="mt-1 text-[11px] text-slate-400">{a.requisition.reference}</p>}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Drawer wide open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.candidate.lastName} ${sel.candidate.firstName}` : ''}>
        {sel && <div className="space-y-4 text-sm">
          <p><StatusBadge value={sel.status} /> · {sel.candidate.email} · {sel.candidate.phone} · {t('f.score')}: {sel.score ?? '—'}</p>
          <p className="text-slate-600">{t('f.skills')}: {sel.candidate.skills}</p>
          {sel.interviews.length > 0 && <Card title={t('f.interviewer')}>{sel.interviews.map((i: any) => <div key={i.id} className="mb-2 flex items-center justify-between gap-2 border-b pb-2"><span>{fmt.dateTime(i.scheduledAt)} — {i.location} — {i.interviewer} {i.score !== null && `(${i.score}/20)`} {i.recommendation && <StatusBadge value={i.recommendation} />}<br /><span className="text-xs text-slate-500">{i.notes}</span></span>{!i.invitationSent && can('recruitment.update') && <Button size="sm" onClick={async () => { try { const r = await api.post(`recruitment/interviews/${i.id}/invite`); toast.push(`${t('f.invitationSent')} → ${r.to ?? ''}`); reload(); } catch (e) { toast.error(e); } }}>{t('f.invitationSent')}</Button>}</div>)}</Card>}
          {can('recruitment.update') && sel.status !== 'HIRED' && <div className="space-y-2">
            <Field label={t('c.comment')}><Textarea value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
            <div className="flex flex-wrap gap-2">{(tr.data?.[sel.status] ?? []).filter((s) => s !== 'HIRED').map((s) => <Button key={s} size="sm" variant={s === 'REJECTED' ? 'danger' : s === 'APPROVED' ? 'teal' : 'secondary'} onClick={() => move(s)}>→ {t(`e.${s}`)}</Button>)}
              {sel.status === 'APPROVED' && can('recruitment.validate') && <Button size="sm" variant="primary" onClick={() => setConv({ startDate: todayStr(), weeklyHours: 48 })}>{t('e.HIRED')} → {t('c.employee')}</Button>}</div>
          </div>}
          <div><p className="mb-1 font-semibold text-navy">{t('c.history')}</p>{sel.history.map((h: any) => <p key={h.id} className="text-xs text-slate-600">{fmt.dateTime(h.at)} — {h.fromStatus ? `${t(`e.${h.fromStatus}`)} → ` : ''}{t(`e.${h.toStatus}`)} · {h.by}{h.comment ? ` · ${h.comment}` : ''}</p>)}</div>
        </div>}
      </Drawer>
      <Drawer open={!!conv} onClose={() => setConv(null)} title={`${t('e.HIRED')} — ${sel?.candidate.lastName ?? ''}`} footer={<><Button onClick={() => setConv(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { const r = await api.post(`recruitment/applications/${sel.id}/convert`, conv); toast.push(`${t('c.done')} — ${r.matricule} / ${r.contractRef}`); setConv(null); setSel(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.create')}</Button></>}>
        {conv && <div className="space-y-3">
          <p className="rounded bg-teal-50 p-2 text-xs text-teal-700">Identité, contacts et documents repris du dossier candidat — aucune ressaisie.</p>
          {(['companyId:companies', 'establishmentId:establishments', 'departmentId:departments', 'positionId:positions', 'categoryId:categories', 'contractTypeId:contract-types'] as const).map((x) => { const [k, r] = x.split(':'); return <Field key={k} label={t(`f.${k}`)} required={['companyId', 'establishmentId', 'contractTypeId'].includes(k)}><RefSelect resource={r} value={conv[k]} onChange={(v) => setConv({ ...conv, [k]: v })} /></Field>; })}
          <Field label={t('f.startDate')} required><Input type="date" value={conv.startDate} onChange={(e) => setConv({ ...conv, startDate: e.target.value })} /></Field>
          <Field label={t('f.endDate')} hint="CDD"><Input type="date" value={conv.endDate ?? ''} onChange={(e) => setConv({ ...conv, endDate: e.target.value || null })} /></Field>
          <Field label={t('f.baseSalary')} required><Input type="number" value={conv.baseSalary ?? ''} onChange={(e) => setConv({ ...conv, baseSalary: Number(e.target.value) })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!newApp} onClose={() => setNewApp(null)} title={t('f.applicationId')} footer={<><Button onClick={() => setNewApp(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('recruitment/applications', newApp); setNewApp(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.create')}</Button></>}>
        {newApp && <div className="space-y-3"><Field label={t('f.candidateId')} required><RefSelect resource="candidates" value={newApp.candidateId} onChange={(v) => setNewApp({ ...newApp, candidateId: v })} /></Field><Field label={t('f.requisitionId')}><RefSelect resource="requisitions" value={newApp.requisitionId} onChange={(v) => setNewApp({ ...newApp, requisitionId: v })} /></Field></div>}
      </Drawer>
    </>
  );
}
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="recruitment.view" titleKey="nav.recruitment" groupKey="nav.g.hr" tabs={[
    { key: 'p', label: 'Pipeline', content: <Pipeline /> }, { key: 'c', label: t('f.candidateId'), resource: 'candidates' },
    { key: 'r', label: t('f.requisitionId'), resource: 'requisitions' }, { key: 'i', label: t('f.scheduledAt'), resource: 'interviews' },
  ]} />;
}
