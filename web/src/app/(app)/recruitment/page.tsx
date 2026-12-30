'use client';
import { useState } from 'react';
import { Upload } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, Checkbox, Drawer, Empty, Field, Input, Loading, Select, StatusBadge, Textarea, useToast } from '@/components/ui';
import { ChoiceInput, RefSelect, ResourceView } from '@/components/resource';
import { TabbedResources } from '@/components/tabbed';

// 5 visible steps; each groups the detailed workflow statuses (the API still enforces the full workflow).
const STEPS: { key: string; statuses: string[] }[] = [
  { key: 'p.rec.s1', statuses: ['RECEIVED', 'PENDING'] },
  { key: 'p.rec.s2', statuses: ['PRESELECTED'] },
  { key: 'p.rec.s3', statuses: ['INTERVIEW', 'EVALUATED'] },
  { key: 'p.rec.s4', statuses: ['WRITTEN_TEST'] },
  { key: 'p.rec.s5', statuses: ['TRAINING', 'SELECTED', 'APPROVED'] },
];
const TRAININGS = ['BASE', 'EPI', 'PS'];
const trainingsDone = (a: any) => TRAININGS.every((k) => a.trainings?.[k]);
const CLOSED = ['REJECTED', 'HIRED'];

function Pipeline() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, loading, reload } = useFetch<any[]>('recruitment/pipeline');
  const tr = useFetch<Record<string, string[]>>('recruitment/transitions');
  const [selId, setSelId] = useState<string | null>(null);
  const [conv, setConv] = useState<any>(null);
  const [comment, setComment] = useState('');
  const [newApp, setNewApp] = useState<any>(null);
  const [dossier, setDossier] = useState(false);
  const [itv, setItv] = useState<any>(null);
  const [q, setQ] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [help, setHelp] = useState(false);
  if (loading || !data) return <Loading />;
  const sel = data.find((a) => a.id === selId) ?? null;
  const needle = q.trim().toLowerCase();
  const rows = needle ? data.filter((a) => [a.candidate.lastName, a.candidate.firstName, a.candidate.occupation, a.candidate.domains, a.candidate.skills, a.candidate.education, a.candidate.languages, a.requisition?.reference].some((x) => x?.toLowerCase().includes(needle))) : data;
  const move = async (to: string) => { try { await api.post(`recruitment/applications/${sel.id}/transition`, { to, comment }); toast.push(t('c.done')); setComment(''); reload(); } catch (e) { toast.error(e); } };
  const next = sel ? (tr.data?.[sel.status] ?? []).filter((s) => !['REJECTED', 'PENDING', 'HIRED'].includes(s)) : [];
  const saveItv = async () => {
    try {
      await api.post('r/interviews', { applicationId: sel.id, scheduledAt: `${itv.date}T${itv.time}:00+03:00`, location: itv.location || null, interviewer: itv.interviewer || null, notes: itv.notes || null });
      if (sel.status === 'PRESELECTED') await api.post(`recruitment/applications/${sel.id}/transition`, { to: 'INTERVIEW', comment: t('p.rec.itvPlanned') });
      toast.push(t('c.saved')); setItv(null); reload();
    } catch (e) { toast.error(e); }
  };
  const col = (title: string, statuses: string[], muted = false) => {
    const items = rows.filter((a) => statuses.includes(a.status));
    return (
      <div key={title} className={`min-w-[200px] flex-1 rounded-lg p-2 ring-1 ring-slate-200 ${muted ? 'bg-slate-50' : 'bg-white/60'}`}>
        <p className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase text-slate-600">{title}<Badge>{items.length}</Badge></p>
        <div className="space-y-1.5">
          {items.map((a) => (
            <button key={a.id} onClick={() => setSelId(a.id)} className="block w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-start text-sm shadow-card hover:border-teal-600">
              <p className="truncate font-medium text-navy">{a.candidate.lastName} {a.candidate.firstName}</p>
              <p className="truncate text-xs text-slate-500">{a.candidate.occupation ?? '—'}{statuses.length > 1 && <> · {t(`e.${a.status}`)}</>}</p>
            </button>
          ))}
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input className="w-72" placeholder={t('p.rec.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('c.search')} />
        <Checkbox label={t('p.rec.showClosed')} checked={showClosed} onChange={setShowClosed} />
        <Button size="sm" variant="ghost" onClick={() => setHelp(!help)}>ⓘ {t('p.rec.how')}</Button>
        <span className="flex-1" />
        {can('recruitment.create') && <Button onClick={() => setNewApp({})}>{t('p.rec.existing')}</Button>}
        {can('recruitment.create') && <Button variant="primary" onClick={() => setDossier(true)}>{t('p.rec.newDossier')}</Button>}
      </div>
      {help && <Card className="mb-3"><ol className="list-decimal space-y-1 ps-5 text-sm text-slate-700">{[1, 2, 3, 4, 5, 6].map((n) => <li key={n}>{t(`p.rec.h${n}`)}</li>)}</ol></Card>}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {STEPS.map((s) => col(t(s.key), s.statuses))}
        {showClosed && col(t('p.rec.closed'), CLOSED, true)}
      </div>

      <Drawer wide open={!!sel} onClose={() => setSelId(null)} title={sel ? `${sel.candidate.lastName} ${sel.candidate.firstName}` : ''}>
        {sel && <div className="space-y-4 text-sm">
          {can('recruitment.update') && !CLOSED.includes(sel.status) && <Card>
            <p className="mb-2 text-xs text-slate-500">{t('p.rec.currentStep')} : <StatusBadge value={sel.status} /></p>
            <Field label={t('c.comment')}><Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
            <div className="mt-2 flex flex-wrap gap-2">
              {next.map((s) => <Button key={s} variant={s === 'APPROVED' ? 'teal' : 'primary'} onClick={() => move(s)}>✓ {t('p.rec.moveTo')} « {t(`e.${s}`)} »</Button>)}
              {can('recruitment.validate') && <Button variant={['APPROVED', 'TRAINING'].includes(sel.status) ? 'primary' : 'secondary'} onClick={() => setConv({ startDate: todayStr(), weeklyHours: 48 })}>✓ {t('p.rec.hire')}</Button>}
              {['PRESELECTED', 'INTERVIEW'].includes(sel.status) && <Button onClick={() => setItv({ date: todayStr(), time: '09:00' })}>📅 {t('p.rec.planItv')}</Button>}
              {(tr.data?.[sel.status] ?? []).includes('PENDING') && <Button onClick={() => move('PENDING')}>⏸ {t('e.PENDING')}</Button>}
              {(tr.data?.[sel.status] ?? []).includes('REJECTED') && <Button variant="danger" onClick={() => move('REJECTED')}>✗ {t('p.rec.reject')}</Button>}
            </div>
          </Card>}
          {sel.status === 'REJECTED' && can('recruitment.update') && <Button onClick={() => move('PENDING')}>↺ {t('p.rec.reopen')}</Button>}
          {['WRITTEN_TEST', 'TRAINING'].includes(sel.status) && <Progress a={sel} reload={reload} />}
          <Card title={t('p.rec.file')}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
              {([['f.occupation', sel.candidate.occupation], ['f.experienceYears', sel.candidate.experienceYears], ['f.email', sel.candidate.email], ['f.phone', sel.candidate.phone], ['f.gender', sel.candidate.gender && t(`e.${sel.candidate.gender}`)], ['f.birthDate', fmt.date(sel.candidate.birthDate)], ['f.birthPlace', sel.candidate.birthPlace], ['f.nationality', sel.candidate.nationality], ['f.maritalStatus', sel.candidate.maritalStatus && t(`e.${sel.candidate.maritalStatus}`)], ['f.idNumber', sel.candidate.idNumber], ['f.jobSeekerNumber', sel.candidate.jobSeekerNumber], ['f.address', sel.candidate.address], ['f.testScore', sel.testScore !== null ? `${sel.testScore}/20` : null], ['f.education', sel.candidate.education], ['f.languages', sel.candidate.languages], ['f.drivingLicense', sel.candidate.drivingLicense], ['f.availability', sel.candidate.availability], ['f.source', sel.candidate.source], ['f.requisitionId', sel.requisition ? `${sel.requisition.reference} — ${sel.requisition.title}` : null], ['f.score', sel.score]] as [string, any][]).map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{t(k)}</dt><dd className="font-medium text-slate-800">{v ?? '—'}</dd></div>)}
              <div className="md:col-span-2"><dt className="text-xs text-slate-500">{t('f.domains')}</dt><dd className="text-slate-800">{sel.candidate.domains ?? '—'}</dd></div>
              <div className="md:col-span-2"><dt className="text-xs text-slate-500">{t('f.skills')}</dt><dd className="text-slate-800">{sel.candidate.skills ?? '—'}</dd></div>
              {sel.candidate.notes && <div className="md:col-span-2"><dt className="text-xs text-slate-500">{t('f.notes')}</dt><dd className="whitespace-pre-wrap text-slate-800">{sel.candidate.notes}</dd></div>}
            </dl>
            <p className="mt-2 text-xs text-slate-500">{t('p.rec.editHint')}</p>
          </Card>
          <CandidateDocs candidateId={sel.candidate.id} />
          <Card title={t('p.rec.interviews')}>{!sel.interviews.length ? <p className="text-xs text-slate-500">—</p> : sel.interviews.map((i: any) => <Interview key={i.id} i={i} reload={reload} />)}</Card>
          <div><p className="mb-1 font-semibold text-navy">{t('c.history')}</p>{sel.history.map((h: any) => <p key={h.id} className="text-xs text-slate-600">{fmt.dateTime(h.at)} — {h.fromStatus ? `${t(`e.${h.fromStatus}`)} → ` : ''}{t(`e.${h.toStatus}`)} · {h.by}{h.comment ? ` · ${h.comment}` : ''}</p>)}</div>
        </div>}
      </Drawer>

      {dossier && <NewDossier onClose={() => setDossier(false)} onDone={() => { setDossier(false); reload(); }} />}
      <Drawer open={!!itv} onClose={() => setItv(null)} title={t('p.rec.planItv')} footer={<><Button onClick={() => setItv(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={!itv?.date || !itv?.time} onClick={saveItv}>{t('c.save')}</Button></>}>
        {itv && <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3"><Field label={t('f.date')} required><Input type="date" value={itv.date} onChange={(e) => setItv({ ...itv, date: e.target.value })} /></Field><Field label={t('c.time')} required><Input type="time" value={itv.time} onChange={(e) => setItv({ ...itv, time: e.target.value })} /></Field></div>
          <Field label={t('f.location')}><Input value={itv.location ?? ''} onChange={(e) => setItv({ ...itv, location: e.target.value })} /></Field>
          <Field label={t('f.interviewer')}><Input value={itv.interviewer ?? ''} onChange={(e) => setItv({ ...itv, interviewer: e.target.value })} /></Field>
          <Field label={t('f.notes')}><Textarea value={itv.notes ?? ''} onChange={(e) => setItv({ ...itv, notes: e.target.value })} /></Field>
          <p className="text-xs text-slate-500">{t('p.rec.itvHint')}</p>
        </div>}
      </Drawer>
      <Drawer open={!!conv} onClose={() => setConv(null)} title={`${t('e.HIRED')} — ${sel?.candidate.lastName ?? ''}`} footer={<><Button onClick={() => setConv(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { const r = await api.post(`recruitment/applications/${sel.id}/convert`, conv); toast.push(`${t('c.done')} — ${r.matricule} / ${r.contractRef}`); setConv(null); setSelId(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.create')}</Button></>}>
        {conv && <div className="space-y-3">
          <p className="rounded bg-teal-50 p-2 text-xs text-teal-700">Identité, contacts et documents repris du dossier candidat — aucune ressaisie.</p>
          {sel && !trainingsDone(sel) && <p role="alert" className="rounded border border-amber-100 bg-amber-50 p-2 text-xs text-amber-700">{t('p.rec.hireEarly')} {TRAININGS.filter((k) => !sel.trainings?.[k]).map((k) => t(`p.rec.tr.${k}`)).join(', ')}</p>}
          {(['companyId:companies', 'establishmentId:establishments', 'departmentId:departments', 'positionId:positions', 'categoryId:categories', 'contractTypeId:contract-types'] as const).map((x) => { const [k, r] = x.split(':'); return <Field key={k} label={t(`f.${k}`)} required={['companyId', 'establishmentId', 'contractTypeId'].includes(k)}><RefSelect resource={r} value={conv[k]} onChange={(v) => setConv({ ...conv, [k]: v })} /></Field>; })}
          <Field label={t('f.startDate')} required><Input type="date" value={conv.startDate} onChange={(e) => setConv({ ...conv, startDate: e.target.value })} /></Field>
          <Field label={t('f.endDate')} hint="CDD"><Input type="date" value={conv.endDate ?? ''} onChange={(e) => setConv({ ...conv, endDate: e.target.value || null })} /></Field>
          <Field label={t('f.baseSalary')} required><Input type="number" value={conv.baseSalary ?? ''} onChange={(e) => setConv({ ...conv, baseSalary: Number(e.target.value) })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!newApp} onClose={() => setNewApp(null)} title={t('f.applicationId')} footer={<><Button onClick={() => setNewApp(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('recruitment/applications', newApp); setNewApp(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.create')}</Button></>}>
        {newApp && <div className="space-y-3"><Field label={t('f.candidateId')} required><RefSelect resource="candidates" value={newApp.candidateId} onChange={(v) => setNewApp({ ...newApp, candidateId: v })} /></Field><Field label={t('f.requisitionId')}><RefSelect resource="requisitions" value={newApp.requisitionId} onChange={(v) => setNewApp({ ...newApp, requisitionId: v })} /></Field><p className="text-xs text-slate-500">{t('p.rec.newHint')}</p></div>}
      </Drawer>
    </>
  );
}

function Progress({ a, reload }: { a: any; reload: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const save = async (body: any) => { try { await api.post(`recruitment/applications/${a.id}/progress`, body); toast.push(t('c.saved')); reload(); } catch (e) { toast.error(e); } };
  const edit = can('recruitment.update');
  // date inputs save once the date is complete, never while the year is being typed (0002, 0020…)
  const onDate = (old: string | null | undefined, put: (v: string | null) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { const v = e.target.value || null; if (v !== (old ?? null) && (!v || /^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(v))) put(v); };
  if (a.status === 'WRITTEN_TEST') return <Card title={t('p.rec.s4')}>
    <div className="grid grid-cols-2 gap-3">
      <Field label={`${t('f.testScore')} /20`}><Input type="number" min={0} max={20} defaultValue={a.testScore ?? ''} disabled={!edit} onBlur={(e) => e.target.value !== String(a.testScore ?? '') && save({ testScore: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
      <Field label={t('f.date')}><Input key={a.testDate ?? ''} type="date" defaultValue={a.testDate ?? ''} disabled={!edit} onChange={onDate(a.testDate, (v) => save({ testDate: v }))} /></Field>
    </div>
  </Card>;
  return <Card title={t('p.rec.s5')}>
    <div className="space-y-2">{TRAININGS.map((k) => ({ k, planned: a.candidate.trainingAttendance?.find((x: any) => x.session.kind === k && x.session.status !== 'COMPLETED')?.session })).map(({ k, planned }) => <div key={k} className="flex flex-wrap items-center gap-3">
      <span className={`w-64 text-sm ${a.trainings?.[k] ? 'font-medium text-teal-800' : 'text-slate-700'}`}>{a.trainings?.[k] ? '✓' : '○'} {t(`p.rec.tr.${k}`)}</span>
      <Input key={a.trainings?.[k] ?? ''} type="date" className="w-44" aria-label={t(`p.rec.tr.${k}`)} defaultValue={a.trainings?.[k] ?? ''} disabled={!edit} onChange={onDate(a.trainings?.[k], (v) => save({ trainings: { [k]: v } }))} />{planned && !a.trainings?.[k] && <Badge tone="warn">{t('p.trn.PLANNED')} {fmt.date(planned.startDate)}</Badge>}
    </div>)}</div>
    <p className="mt-2 text-xs text-slate-500">{t('p.rec.trainingsHint')}</p>
  </Card>;
}

/** Candidate file + application + attachments, in one step (dossier submitted by the candidate). */
function NewDossier({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [c, setC] = useState<any>({});
  const [files, setFiles] = useState<{ file: File; category: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setC({ ...c, [k]: v });
  const txt = (k: string, type = 'text', req = false) => <Field label={t(`f.${k}`)} required={req}><Input type={type} value={c[k] ?? ''} onChange={(e) => set(k, type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value || undefined)} /></Field>;
  const ch = (k: string, list: string, multi = false) => <Field label={t(`f.${k}`)}><ChoiceInput list={list} multi={multi} value={c[k]} onChange={(v) => set(k, v ?? undefined)} /></Field>;
  const submit = async () => {
    setBusy(true);
    try {
      const { requisitionId, ...cand } = c;
      const created = await api.post<{ id: string }>('r/candidates', cand);
      await api.post('recruitment/applications', { candidateId: created.id, requisitionId: requisitionId || null });
      for (const f of files) {
        const fd = new FormData();
        fd.append('file', f.file); fd.append('ownerType', 'CANDIDATE'); fd.append('ownerId', created.id); fd.append('title', f.file.name); fd.append('category', f.category);
        await api.upload('documents', fd);
      }
      toast.push(t('c.saved')); onDone();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return <Drawer wide open onClose={onClose} title={t('p.rec.newDossier')} footer={<><Button onClick={onClose}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} disabled={!c.lastName || !c.firstName} onClick={submit}>{t('c.save')}</Button></>}>
    <div className="space-y-5">
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.identity')}</legend><div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {txt('lastName', 'text', true)}{txt('firstName', 'text', true)}
        <Field label={t('f.gender')}><Select value={c.gender ?? ''} placeholder={t('c.select')} options={['M', 'F'].map((x) => ({ value: x, label: t(`e.${x}`) }))} onChange={(e) => set('gender', e.target.value || undefined)} /></Field>
        {txt('birthDate', 'date')}{txt('birthPlace')}{ch('nationality', 'NATIONALITY')}
        <Field label={t('f.maritalStatus')}><Select value={c.maritalStatus ?? ''} placeholder={t('c.select')} options={['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'].map((x) => ({ value: x, label: t(`e.${x}`) }))} onChange={(e) => set('maritalStatus', e.target.value || undefined)} /></Field>
        {txt('idNumber')}{txt('jobSeekerNumber')}
      </div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.contacts')}</legend><div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {txt('phone')}{txt('email', 'email')}<Field label={t('f.address')}><Input value={c.address ?? ''} onChange={(e) => set('address', e.target.value || undefined)} /></Field>
      </div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('p.emp.quals')}</legend><div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {txt('occupation')}{txt('experienceYears', 'number')}{ch('education', 'EDUCATION')}
        <div className="md:col-span-3">{ch('domains', 'DOMAIN', true)}</div>
        <div className="md:col-span-3">{ch('skills', 'SKILL', true)}</div>
        <div className="md:col-span-2">{ch('languages', 'LANGUAGE', true)}</div>{ch('drivingLicense', 'LICENCE', true)}
        <Field label={t('p.rec.otherQuals')} className="md:col-span-3"><Textarea value={c.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} /></Field>
        <Field label={t('f.requisitionId')}><RefSelect resource="requisitions" value={c.requisitionId} onChange={(v) => set('requisitionId', v)} /></Field>{txt('availability')}{txt('source')}
      </div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('p.rec.attachments')}</legend>
        <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt" className="text-sm" onChange={(e) => setFiles([...files, ...[...(e.target.files ?? [])].map((file) => ({ file, category: 'CV' }))])} />
        <div className="mt-2 space-y-1">{files.map((f, i) => <div key={i} className="flex items-center gap-2 text-sm"><Select className="w-36" value={f.category} onChange={(e) => setFiles(files.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} options={DOC_CATS.map((x) => ({ value: x, label: x }))} /><span className="flex-1 truncate">{f.file.name}</span><Button size="sm" variant="ghost" onClick={() => setFiles(files.filter((_, j) => j !== i))}>✗</Button></div>)}</div>
        <p className="mt-1 text-xs text-slate-500">PDF, PNG, JPG, DOCX — 10 Mo / fichier</p>
      </fieldset>
    </div>
  </Drawer>;
}
const DOC_CATS = ['CV', 'LETTRE', 'DIPLOME', 'IDENTITE', 'CASIER', 'CERTIFICAT', 'AUTRE'];

function Candidates() {
  const { t } = useI18n();
  const [docs, setDocs] = useState<{ id: string; name: string } | null>(null);
  return <>
    <ResourceView name="candidates" title={t('f.candidateId')} extraActions={(r) => <Button size="sm" variant="ghost" onClick={() => setDocs({ id: r.id as string, name: `${r.lastName} ${r.firstName}` })}>📎 {t('tab.documents')}</Button>} />
    <Drawer open={!!docs} onClose={() => setDocs(null)} title={docs?.name ?? ''}>{docs && <CandidateDocs candidateId={docs.id} />}</Drawer>
  </>;
}

function Interview({ i, reload }: { i: any; reload: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [ev, setEv] = useState<any>(null);
  return (
    <div className="mb-2 border-b pb-2">
      <div className="flex items-start justify-between gap-2">
        <span><b>{fmt.dateTime(i.scheduledAt)}</b> — {i.location ?? '—'} — {i.interviewer ?? '—'} {i.score !== null && `(${i.score}/20)`} {i.recommendation && <StatusBadge value={i.recommendation} />}<br /><span className="text-xs text-slate-500">{i.notes}</span></span>
        {can('recruitment.update') && <span className="flex shrink-0 gap-1">
          {!i.invitationSent && <Button size="sm" onClick={async () => { try { const r = await api.post(`recruitment/interviews/${i.id}/invite`); toast.push(`${t('f.invitationSent')} → ${r.to ?? ''}`); reload(); } catch (e) { toast.error(e); } }}>{t('f.invitationSent')}</Button>}
          <Button size="sm" onClick={() => setEv({ score: i.score ?? '', recommendation: i.recommendation ?? '', notes: i.notes ?? '' })}>{t('p.rec.evaluate')}</Button>
        </span>}
      </div>
      {ev && <div className="mt-2 grid grid-cols-1 gap-2 rounded bg-pale/60 p-2 md:grid-cols-3">
        <Field label={`${t('f.score')} /20`}><Input type="number" min={0} max={20} value={ev.score} onChange={(e) => setEv({ ...ev, score: e.target.value })} /></Field>
        <Field label={t('f.recommendation')}><Select value={ev.recommendation} placeholder={t('c.select')} options={['HIRE', 'CONSIDER', 'REJECT'].map((x) => ({ value: x, label: t(`e.${x}`) }))} onChange={(e) => setEv({ ...ev, recommendation: e.target.value })} /></Field>
        <Field label={t('f.notes')}><Input value={ev.notes} onChange={(e) => setEv({ ...ev, notes: e.target.value })} /></Field>
        <div className="flex gap-2 md:col-span-3"><Button size="sm" onClick={() => setEv(null)}>{t('c.cancel')}</Button><Button size="sm" variant="primary" onClick={async () => { try { await api.patch(`r/interviews/${i.id}`, { score: ev.score === '' ? null : Number(ev.score), recommendation: ev.recommendation || null, notes: ev.notes || null }); setEv(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></div>
      </div>}
    </div>
  );
}

function CandidateDocs({ candidateId }: { candidateId: string }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, reload } = useFetch<any[]>('documents', { ownerType: 'CANDIDATE', ownerId: candidateId });
  const [cat, setCat] = useState('CV');
  const up = async (f?: File) => {
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f); fd.append('ownerType', 'CANDIDATE'); fd.append('ownerId', candidateId); fd.append('title', f.name); fd.append('category', cat);
    try { await api.upload('documents', fd); toast.push(t('c.saved')); reload(); } catch (e) { toast.error(e); }
  };
  return (
    <Card title={t('tab.documents')} actions={can('documents.create') && <span className="flex items-center gap-2">
      <Select className="w-36" value={cat} onChange={(e) => setCat(e.target.value)} options={DOC_CATS.map((c) => ({ value: c, label: c }))} />
      <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-navy hover:border-teal-600"><Upload className="h-3.5 w-3.5" />{t('c.upload')}<input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt" className="sr-only" onChange={(e) => up(e.target.files?.[0])} /></label>
    </span>}>
      {!data?.length ? <Empty /> : <div className="space-y-1">{data.map((d) => <div key={d.id} className="flex items-center justify-between gap-2 text-sm"><span><Badge>{d.category}</Badge> {d.title} <span className="text-xs text-slate-500">· {fmt.dateTime(d.createdAt)}</span></span><Button size="sm" variant="ghost" onClick={() => api.download(`documents/${d.id}/download`)}>{t('c.download')}</Button></div>)}</div>}
    </Card>
  );
}

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="recruitment.view" titleKey="nav.recruitment" groupKey="nav.g.hr" tabs={[
    { key: 'p', label: 'Pipeline', content: <Pipeline /> }, { key: 'c', label: t('f.candidateId'), content: <Candidates /> },
    { key: 'r', label: t('f.requisitionId'), resource: 'requisitions' }, { key: 'i', label: t('f.scheduledAt'), resource: 'interviews' },
  ]} />;
}
