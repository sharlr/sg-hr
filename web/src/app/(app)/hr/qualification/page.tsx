'use client';
import { useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, Checkbox, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, StatusBadge, Tabs, Textarea, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { ManualAbsence } from '@/components/manual-absence';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any>('qualification/queue');
  const periods = useFetch<any[]>(can('payroll.view') || can('qualification.validate') ? 'payroll/periods' : null);
  const [tab, setTab] = useState('abs');
  const [dec, setDec] = useState<any>(null);
  const [corr, setCorr] = useState<any>(null);
  const [manual, setManual] = useState(false);
  const [period, setPeriod] = useState('');
  const send = async () => {
    try {
      const url = dec.kind === 'abs' ? `qualification/absences/${dec.id}` : dec.kind === 'evac' ? `qualification/evacuations/${dec.id}` : dec.kind === 'rep' ? `qualification/replacements/${dec.id}` : `overtime/${dec.id}/decide`;
      const { kind: _k, id: _i, _who, ...body } = dec;
      await api.post(url, body); toast.push(t('c.done')); setDec(null); reload();
    } catch (e) { toast.error(e); }
  };
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const who = (e: any) => `${e.matricule} ${e.lastName} ${e.firstName}`;
  const act = (kind: string, r: any, extra: any = {}) => can('qualification.validate') && <div className="flex gap-1">
    <Button size="sm" variant="teal" onClick={() => setDec({ kind, id: r.id, decision: 'APPROVED', _who: who(r.employee ?? r.replacementEmployee), ...extra })}>{t('c.approve')}</Button>
    <Button size="sm" variant="ghost" onClick={() => setDec({ kind, id: r.id, decision: 'REJECTED', _who: who(r.employee ?? r.replacementEmployee) })}>{t('c.reject')}</Button>
  </div>;
  return (
    <Guard perm="qualification.view">
      <PageHeader title={t('nav.qualification')} subtitle={t('p.q.sub')} crumbs={[{ label: t('nav.g.control') }, { label: t('nav.qualification') }]} actions={<>
        {can('qualification.create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setManual(true)}>{t('p.q.manual')}</Button>}
        {can('qualification.validate') && <div className="flex items-center gap-1"><Select aria-label={t('c.period')} value={period} onChange={(e) => setPeriod(e.target.value)} placeholder={t('c.period')} options={(periods.data ?? []).filter((p) => !['CLOSED', 'APPROVED'].includes(p.status)).map((p) => ({ value: p.id, label: p.code }))} className="w-32" />
          <Button variant="primary" icon={<Send className="h-4 w-4" />} disabled={!period} onClick={async () => { try { const r = await api.post(`qualification/transmit/${period}`); toast.push(`${t('c.done')} — ${r.created} / doublons évités: ${r.skippedDuplicates}`); reload(); } catch (e) { toast.error(e); } }}>{t('p.q.transmit')}</Button></div>}
      </>} />
      <p className="mb-3 text-xs text-slate-500">{t('p.q.onlyApproved')}</p>
      <Tabs tabs={[{ key: 'abs', label: t('tab.absences'), badge: data.counts.absences }, { key: 'evac', label: t('e.EVACUATION'), badge: data.counts.evacuations }, { key: 'rep', label: t('e.REPLACEMENT'), badge: data.counts.replacements }, { key: 'ot', label: t('nav.overtime'), badge: data.counts.overtime }, { key: 'hist', label: t('c.history') }]} active={tab} onChange={setTab} />
      {tab === 'abs' && <Card pad={false}>{!data.absences.length ? <Empty /> : <DataTable rows={data.absences} cols={[
        { key: 'e', label: t('c.employee'), render: (r: any) => who(r.employee) }, { key: 'd', label: t('f.date'), render: (r: any) => fmt.date(r.date) },
        { key: 's', label: t('p.att.planned'), render: (r: any) => r.shift ? `${r.assignment?.post?.code ?? ''} ${r.shift}` : '—' }, { key: 'h', label: t('f.hours'), align: 'end', render: (r: any) => fmt.num(r.hours, 2) },
        { key: 'src', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'rep', label: t('p.att.replacement'), render: (r: any) => r.replacements.map((x: any) => x.replacementEmployee.lastName).join(', ') || '—' },
        { key: 'n', label: t('f.notes'), render: (r: any) => <span className="text-xs">{r.notes}</span> },
        { key: 'a', label: '', render: (r: any) => act('abs', r, { justified: false, paid: false }) },
      ]} />}</Card>}
      {tab === 'evac' && <Card pad={false}>{!data.evacuations.length ? <Empty /> : <DataTable rows={data.evacuations} cols={[
        { key: 'e', label: t('c.employee'), render: (r: any) => who(r.employee) }, { key: 'd', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 's', label: t('p.att.planned'), render: (r: any) => r.shift },
        { key: 'end', label: t('c.endTime'), render: (r: any) => r.endLocal ?? <span className="text-crit-600">?</span> }, { key: 'l', label: t('p.q.lost'), align: 'end', render: (r: any) => r.lostMinutes !== null ? `${fmt.num(r.lostMinutes / 60, 2)} h` : '—' },
        { key: 'n', label: t('f.notes'), render: (r: any) => <span className="text-xs">{r.notes}</span> },
        { key: 'a', label: '', render: (r: any) => <div className="flex gap-1">{act('evac', r, { paid: false, justified: false })}{can('qualification.validate') && <Button size="sm" variant="ghost" onClick={() => setCorr({ id: r.id, endTime: r.endLocal ?? '', time: r.timeLocal ?? '', reason: '' })}>{t('p.q.correct')}</Button>}</div> },
      ]} />}</Card>}
      {tab === 'rep' && <Card pad={false}>{!data.replacements.length ? <Empty /> : <DataTable rows={data.replacements} cols={[
        { key: 'o', label: 'Absent', render: (r: any) => who(r.assignment.employee) }, { key: 'r', label: t('p.att.replacement'), render: (r: any) => who(r.replacementEmployee) }, { key: 'd', label: t('f.date'), render: (r: any) => fmt.date(r.assignment.date) },
        { key: 'p', label: t('f.postId'), render: (r: any) => r.assignment.post?.code }, { key: 't', label: t('p.att.actual'), render: (r: any) => `${r.startLocal ?? '?'}–${r.endLocal ?? '?'}` }, { key: 'a', label: '', render: (r: any) => act('rep', r) },
      ]} />}</Card>}
      {tab === 'ot' && <Card pad={false}>{!data.overtime.length ? <Empty /> : <DataTable rows={data.overtime} cols={[
        { key: 'e', label: t('c.employee'), render: (r: any) => who(r.employee) }, { key: 'd', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 'x', label: 'Excédent', align: 'end', render: (r: any) => `${fmt.num(r.excessMinutes / 60, 2)} h` },
        { key: 'b', label: 'J / N / R / F', render: (r: any) => <span className="text-xs">{r.dayMinutes}/{r.nightMinutes}/{r.restDayMinutes}/{r.holidayMinutes} min</span> }, { key: 'rp', label: t('e.REPLACEMENT'), render: (r: any) => (r.fromReplacement ? '✓' : '—') },
        { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'a', label: '', render: (r: any) => can('overtime.validate') && <div className="flex gap-1"><Button size="sm" variant="teal" onClick={() => setDec({ kind: 'ot', id: r.id, decision: 'APPROVED', validatedMinutes: r.excessMinutes, treatment: 'PAYABLE', _who: who(r.employee) })}>{t('c.validate')}</Button><Button size="sm" variant="ghost" onClick={() => setDec({ kind: 'ot', id: r.id, decision: 'REJECTED', _who: who(r.employee) })}>{t('c.reject')}</Button></div> },
      ]} />}</Card>}
      {tab === 'hist' && <ResourceView name="qualifications" title={t('c.history')} />}
      <Drawer open={!!dec} onClose={() => setDec(null)} title={`${dec?.decision === 'APPROVED' ? t('c.approve') : t('c.reject')} — ${dec?._who ?? ''}`} footer={<><Button onClick={() => setDec(null)}>{t('c.cancel')}</Button><Button variant={dec?.decision === 'APPROVED' ? 'teal' : 'danger'} onClick={send}>{t('c.confirm')}</Button></>}>
        {dec && <div className="space-y-3">
          {dec.decision === 'APPROVED' && (dec.kind === 'abs' || dec.kind === 'evac') && <>
            <Field label={t('f.type')} required={dec.kind === 'abs'}><RefSelect resource="absence-types" value={dec.absenceTypeId} onChange={(v) => setDec({ ...dec, absenceTypeId: v })} /></Field>
            <div className="flex gap-4"><Checkbox label={t('f.justified')} checked={!!dec.justified} onChange={(v) => setDec({ ...dec, justified: v })} /><Checkbox label={t('f.paid')} checked={!!dec.paid} onChange={(v) => setDec({ ...dec, paid: v })} /></div>
            <Field label={t('f.hours')} hint="optionnel / optional"><Input type="number" step="0.25" value={dec.hours ?? ''} onChange={(e) => setDec({ ...dec, hours: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          </>}
          {dec.decision === 'APPROVED' && dec.kind === 'ot' && <>
            <Field label="Minutes validées / validated"><Input type="number" value={dec.validatedMinutes} onChange={(e) => setDec({ ...dec, validatedMinutes: Number(e.target.value) })} /></Field>
            <Field label="Traitement"><Select value={dec.treatment} onChange={(e) => setDec({ ...dec, treatment: e.target.value })} options={['PAYABLE', 'RECOVERABLE'].map((x) => ({ value: x, label: t(`e.${x}`) }))} /></Field>
          </>}
          <Field label={t('c.comment')}><Textarea value={dec.comment ?? ''} onChange={(e) => setDec({ ...dec, comment: e.target.value })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!corr} onClose={() => setCorr(null)} title={t('p.q.correct')} footer={<Button variant="primary" onClick={async () => { try { await api.post(`qualification/events/${corr.id}/correct`, { time: corr.time || undefined, endTime: corr.endTime || undefined, reason: corr.reason }); toast.push(t('c.done')); setCorr(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button>}>
        {corr && <div className="space-y-3"><div className="grid grid-cols-2 gap-3"><Field label={t('c.time')}><Input type="time" value={corr.time} onChange={(e) => setCorr({ ...corr, time: e.target.value })} /></Field><Field label={t('c.endTime')}><Input type="time" value={corr.endTime} onChange={(e) => setCorr({ ...corr, endTime: e.target.value })} /></Field></div><Field label={t('c.reason')} required><Textarea value={corr.reason} onChange={(e) => setCorr({ ...corr, reason: e.target.value })} /></Field><p className="text-xs text-slate-500">L&apos;événement d&apos;origine est conservé (statut « corrigé ») ; un nouvel événement est créé.</p></div>}
      </Drawer>
      <ManualAbsence open={manual} onClose={() => setManual(false)} onDone={reload} />
    </Guard>
  );
}
