'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ArrowRightLeft, Camera, FileText, Pencil, Upload, User } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, StatusBadge, Tabs, useToast } from '@/components/ui';
import { ChoiceInput, RefSelect, ResourceView } from '@/components/resource';
import { EmployeeForm, Emp } from '@/components/employee-form';
import { Guard } from '@/components/shell';

function KV({ items }: { items: [string, React.ReactNode][] }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm md:grid-cols-3">{items.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-800">{v ?? '—'}</dd></div>)}</dl>;
}

export default function EmployeeProfile() {
  const { id } = useParams<{ id: string }>();
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any>(`employees/${id}/profile`);
  const [tab, setTab] = useState('identity');
  const [edit, setEdit] = useState<Emp | null>(null);
  const [transfer, setTransfer] = useState<Emp | null>(null);
  const [upload, setUpload] = useState<{ file?: File; title: string; category: string; confidential: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoV, setPhotoV] = useState(0);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const e = data.employee, o = data.org;
  // expiry date in red when passed, amber within 60 days
  const exp = (v?: string | null) => { if (!v) return '—'; const days = (Date.parse(v) - Date.now()) / 86400000; return days < 0 ? <Badge tone="crit">{fmt.date(v)} — {t('p.emp.expired')}</Badge> : days <= 60 ? <Badge tone="warn">{fmt.date(v)} — {t('p.emp.expiresSoon')}</Badge> : fmt.date(v); };
  const current = data.contracts.find((c: any) => c.status === 'ACTIVE') ?? data.contracts[0];
  const seniority = e.seniorityDate ?? e.hireDate;
  const tabs = [
    { key: 'identity', label: t('tab.identity') }, { key: 'employment', label: t('tab.employment') }, { key: 'contracts', label: t('tab.contracts'), badge: data.contracts.length }, ...(can('employees.sensitive') ? [{ key: 'bank', label: t('tab.bank') }] : []),
    { key: 'attendance', label: t('tab.attendance') }, { key: 'absences', label: t('tab.absences'), badge: data.absences.length }, { key: 'leave', label: t('tab.leave') },
    { key: 'training', label: t('tab.training') }, { key: 'skills', label: t('tab.skills') }, { key: 'documents', label: t('tab.documents'), badge: data.documents.length },
    { key: 'history', label: t('tab.history') }, { key: 'onboarding', label: t('tab.onboarding'), badge: data.onboarding.filter((x: any) => !x.done).length },
    ...(can('salary.view') && can('payroll.view') ? [{ key: 'payroll', label: t('tab.payroll') }] : []),
  ];
  const saveEdit = async () => {
    setBusy(true);
    try {
      const body: Emp = {};
      for (const k of ['lastName', 'firstName', 'gender', 'birthDate', 'birthPlace', 'nationality', 'maritalStatus', 'childrenCount', 'email', 'phone', 'address', 'emergencyContact', 'idDocType', 'idDocNumber', 'idDocExpiry', 'bankName', 'bankAccount', 'companyId', 'establishmentId', 'departmentId', 'positionId', 'categoryId', 'managerId', 'cnssNumber', 'bloodGroup', 'phone2', 'emergencyPhone', 'educationLevel', 'languages', 'drivingLicense', 'weaponPermitNumber', 'weaponPermitExpiry', 'leaveDaysPerMonth', 'payrollTemplateId', 'motherName', 'cnssCardNumber', 'residencePermitNumber', 'residencePermitExpiry', 'workPermitNumber', 'workPermitExpiry', 'drivingLicenseExpiry', 'seniorityDate', 'paymentMethod']) if (k in edit!) body[k] = edit![k];
      await api.patch(`employees/${id}`, body);
      toast.push(t('c.saved')); setEdit(null); reload();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const doTransfer = async () => {
    setBusy(true);
    try { await api.post(`employees/${id}/transfer`, transfer); toast.push(t('c.saved')); setTransfer(null); reload(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const doUpload = async () => {
    if (!upload?.file) return;
    const fd = new FormData();
    fd.append('file', upload.file); fd.append('ownerType', 'EMPLOYEE'); fd.append('employeeId', id); fd.append('title', upload.title || upload.file.name); fd.append('category', upload.category || 'DOSSIER'); fd.append('confidential', String(upload.confidential));
    setBusy(true);
    try { await api.upload('documents', fd); toast.push(t('c.saved')); setUpload(null); reload(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const uploadPhoto = async (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.push('PNG / JPG / WEBP', 'warn');
    const fd = new FormData();
    fd.append('file', f); fd.append('ownerType', 'EMPLOYEE'); fd.append('employeeId', id); fd.append('title', `Photo ${e.matricule}`); fd.append('category', 'PHOTO');
    try { const doc = await api.upload<{ id: string }>('documents', fd); await api.patch(`employees/${id}`, { photoDocumentId: doc.id }); setPhotoV(Date.now()); toast.push(t('c.saved')); reload(); } catch (err) { toast.error(err); }
  };
  return (
    <Guard perm="employees.view">
      <PageHeader title={`${e.lastName} ${e.firstName}`} subtitle={`${e.matricule} · ${o.position?.title ?? '—'} · ${o.establishment?.name ?? ''}`}
        crumbs={[{ label: t('nav.employees'), href: '/hr/employees' }, { label: e.matricule }]}
        actions={<>
          <StatusBadge value={e.status} />
          {can('hradmin.view') && <Button size="sm" icon={<FileText className="h-4 w-4" />} onClick={() => api.download(`employees/${id}/certificate?kind=${e.status === 'EXITED' ? 'exit' : 'work'}`)}>{t('e.ATTESTATION')}</Button>}
          {can('employees.update') && e.status !== 'EXITED' && <Button size="sm" icon={<ArrowRightLeft className="h-4 w-4" />} onClick={() => setTransfer({ effectiveDate: todayStr(), reason: '', establishmentId: e.establishmentId, departmentId: e.departmentId, positionId: e.positionId, companyId: e.companyId })}>{t('p.emp.transfer')}</Button>}
          {can('employees.update') && e.status !== 'EXITED' && <Button size="sm" variant="primary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit({ ...e })}>{t('c.edit')}</Button>}
        </>} />
      <div className="mb-3 flex items-center gap-3">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-pale ring-2 ring-white shadow-card">
          {e.photoDocumentId ? <img src={`/api/employees/${id}/photo?v=${photoV || e.photoDocumentId}`} alt={t('f.photo')} className="h-full w-full object-cover" /> : <User className="m-5 h-10 w-10 text-slate-400" />}
        </div>
        {can('employees.update') && can('documents.create') && <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-navy hover:border-teal-600"><Camera className="h-3.5 w-3.5" />{t('p.emp.changePhoto')}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(x) => uploadPhoto(x.target.files?.[0])} /></label>}
      </div>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'identity' && <Card><KV items={[
        [t('f.matricule'), <span className="font-mono">{e.matricule}</span>], [t('f.lastName'), e.lastName], [t('f.firstName'), e.firstName], [t('f.gender'), e.gender && t(`e.${e.gender}`)],
        ...(can('employees.sensitive') ? [[t('f.birthDate'), fmt.date(e.birthDate)], [t('f.birthPlace'), e.birthPlace], [t('f.nationality'), e.nationality], [t('f.motherName'), e.motherName], [t('f.maritalStatus'), e.maritalStatus && t(`e.${e.maritalStatus}`)], [t('f.childrenCount'), e.childrenCount], [t('f.idDocType'), e.idDocType], [t('f.idDocNumber'), e.idDocNumber], [t('f.idDocExpiry'), exp(e.idDocExpiry)], [t('f.address'), e.address], [t('f.emergencyContact'), e.emergencyContact], [t('f.emergencyPhone'), e.emergencyPhone], [t('f.cnssNumber'), e.cnssNumber], [t('f.cnssCardNumber'), e.cnssCardNumber], [t('f.bloodGroup'), e.bloodGroup], [t('f.residencePermitNumber'), e.residencePermitNumber], [t('f.residencePermitExpiry'), exp(e.residencePermitExpiry)], [t('f.workPermitNumber'), e.workPermitNumber], [t('f.workPermitExpiry'), exp(e.workPermitExpiry)]] as [string, React.ReactNode][] : [[t('f.idDocNumber'), <Badge>{t('c.noAccess')}</Badge>]] as [string, React.ReactNode][]),
        [t('f.phone'), e.phone], [t('f.phone2'), e.phone2], [t('f.email'), e.email],
        [t('f.educationLevel'), e.educationLevel], [t('f.drivingLicense'), e.drivingLicense], [t('f.drivingLicenseExpiry'), exp(e.drivingLicenseExpiry)], [t('f.weaponPermitNumber'), e.weaponPermitNumber], [t('f.weaponPermitExpiry'), exp(e.weaponPermitExpiry)],
      ]} /></Card>}
      {tab === 'employment' && <Card><KV items={[
        [t('f.companyId'), o.company?.name], [t('f.establishmentId'), o.establishment?.name], [t('f.departmentId'), o.department?.name], [t('f.positionId'), o.position?.title], [t('f.categoryId'), o.category?.name],
        [t('f.managerId'), o.manager ? `${o.manager.matricule} ${o.manager.lastName}` : '—'], [t('f.hireDate'), fmt.date(e.hireDate)], [t('p.emp.contractStart'), current ? `${fmt.date(current.startDate)} (${current.contractType.code})` : '—'], [t('f.seniorityDate'), `${fmt.date(seniority)} — ${fmt.num((Date.parse(e.exitDate ?? data.today) - Date.parse(seniority)) / 31557600000, 1)} ${t('p.emp.years')}`], [t('f.leaveDaysPerMonth'), e.leaveDaysPerMonth ?? t('p.emp.leaveHint')], [t('f.exitDate'), fmt.date(e.exitDate)], [t('f.status'), <StatusBadge value={e.status} />],
        ...(can('salary.view') ? [[t('f.baseSalary'), fmt.money(e.baseSalary)]] as [string, React.ReactNode][] : []),
      ]} /></Card>}
      {tab === 'contracts' && <ResourceView name="contracts" fixed={{ employeeId: id }} title={t('tab.contracts')} hideFilters extraActions={(r) => <Button size="sm" variant="ghost" onClick={() => api.download(`contracts/${r.id}/pdf`)}>{t('c.print')}</Button>} />}
      {tab === 'bank' && <Card title={t('tab.bank')}><KV items={[[t('f.paymentMethod'), e.paymentMethod && t(`p.emp.pay.${e.paymentMethod}`)], [t('f.bankName'), e.bankName], [t('f.bankAccount'), e.bankAccount]]} /></Card>}
      {tab === 'attendance' && <Card title={t('tab.attendance')} pad={false}>{!data.events.length ? <Empty /> : <DataTable dense cols={[{ key: 'date', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'actualTime', label: t('c.time'), render: (r: any) => fmt.time(r.actualTime) }, { key: 'endTime', label: t('c.endTime'), render: (r: any) => fmt.time(r.endTime) }, { key: 'source', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} rows={data.events} />}
        {data.assignments.length > 0 && <div className="border-t p-3 text-xs text-slate-600"><p className="mb-1 font-semibold">{t('nav.schedule')}</p><div className="flex flex-wrap gap-1">{data.assignments.map((a: any) => <span key={a.id} className="rounded bg-pale px-1.5 py-0.5">{fmt.date(a.date)} {fmt.time(a.startAt)}–{fmt.time(a.endAt)} {a.post?.code}</span>)}</div></div>}</Card>}
      {tab === 'absences' && <Card pad={false}>{!data.absences.length ? <Empty /> : <DataTable dense cols={[{ key: 'date', label: t('c.from'), render: (r: any) => fmt.date(r.date) }, { key: 'endDate', label: t('c.to'), render: (r: any) => fmt.date(r.endDate) }, { key: 'hours', label: t('f.hours'), align: 'end', render: (r: any) => fmt.num(r.hours, 2) }, { key: 'type', label: t('f.type'), render: (r: any) => r.absenceType?.name ?? '—' }, { key: 'source', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'paid', label: t('f.paid'), render: (r: any) => r.paid === null ? '—' : r.paid ? '✓' : '✗' }]} rows={data.absences} />}</Card>}
      {tab === 'leave' && <LeaveSummary id={id} perMonth={e.leaveDaysPerMonth} />}
      {tab === 'leave' && <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('f.entitled')} pad={false}>{!data.leaveBalances.length ? <Empty /> : <DataTable dense cols={[{ key: 't', label: t('f.leaveTypeId'), render: (r: any) => r.leaveType.name }, { key: 'year', label: t('f.year') }, { key: 'entitled', label: t('f.entitled'), align: 'end' }, { key: 'carried', label: t('f.carried'), align: 'end' }, { key: 'taken', label: t('f.taken'), align: 'end' }, { key: 'rem', label: '=', align: 'end', render: (r: any) => fmt.num(r.entitled + r.carried - r.taken, 1) }]} rows={data.leaveBalances} />}</Card>
        <Card title={t('nav.leave')} pad={false}>{!data.leaveRequests.length ? <Empty /> : <DataTable dense cols={[{ key: 't', label: t('f.leaveTypeId'), render: (r: any) => r.leaveType.name }, { key: 's', label: t('c.from'), render: (r: any) => fmt.date(r.startDate) }, { key: 'e', label: t('c.to'), render: (r: any) => fmt.date(r.endDate) }, { key: 'days', label: t('f.days'), align: 'end' }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} rows={data.leaveRequests} />}</Card>
      </div>}
      {tab === 'training' && data.trainingNeeds.length > 0 && <Card className="mb-4" title={t('p.trn.toOrganise')}><div className="flex flex-wrap gap-2">{data.trainingNeeds.map((n: any) => <span key={n.id} className="inline-flex items-center gap-1 text-sm">{n.topic} <StatusBadge value={n.status} /></span>)}</div></Card>}
      {tab === 'training' && <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('nav.training')} pad={false}>{!data.training.length ? <Empty /> : <DataTable dense cols={[{ key: 't', label: t('f.title'), render: (r: any) => r.session.title }, { key: 'd', label: t('f.startDate'), render: (r: any) => fmt.date(r.session.startDate) }, { key: 'a', label: t('f.attended'), render: (r: any) => (r.attended ? '✓' : '—') }, { key: 'result', label: t('f.result') }]} rows={data.training} />}</Card>
        <Card title="Certifications" pad={false}>{!data.certifications.length ? <Empty /> : <DataTable dense cols={[{ key: 'name', label: t('f.name') }, { key: 'issuedAt', label: t('f.issuedAt'), render: (r: any) => fmt.date(r.issuedAt) }, { key: 'expiresAt', label: t('f.expiresAt'), render: (r: any) => r.expiresAt && r.expiresAt < data.today ? <span className="font-medium text-crit-600">{fmt.date(r.expiresAt)}</span> : fmt.date(r.expiresAt) }]} rows={data.certifications} />}</Card>
      </div>}
      {tab === 'skills' && <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('f.languages')} className="lg:col-span-2"><ChoiceInput list="LANGUAGE" multi value={e.languages} disabled={!can('employees.update') || e.status === 'EXITED'} onChange={async (languages) => { try { await api.patch(`employees/${id}`, { languages }); reload(); } catch (err) { toast.error(err); } }} /></Card>
        <Card title={t('nav.careers')} pad={false}>{!data.competencies.length ? <Empty /> : <DataTable dense cols={[{ key: 'c', label: t('f.competencyId'), render: (r: any) => r.competency.name }, { key: 'cat', label: t('f.category'), render: (r: any) => r.competency.category }, { key: 'level', label: t('f.level'), render: (r: any) => '★'.repeat(r.level) }]} rows={data.competencies} />}</Card>
        <Card title={t('f.rating')} pad={false}>{!data.reviews.length ? <Empty /> : <DataTable dense cols={[{ key: 'year', label: t('f.year') }, { key: 'rating', label: t('f.rating') }, { key: 'reviewer', label: t('f.reviewer') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} rows={data.reviews} />}</Card>
        {data.disciplinary.length > 0 && <Card title={t('e.SUSPENSION')} pad={false} className="lg:col-span-2"><DataTable dense cols={[{ key: 'date', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'reason', label: t('f.reason') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} rows={data.disciplinary} /></Card>}
      </div>}
      {tab === 'documents' && <Card pad={false} title={t('tab.documents')} actions={can('documents.create') && <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setUpload({ title: '', category: 'DOSSIER', confidential: false })}>{t('c.upload')}</Button>}>
        {!data.documents.length ? <Empty /> : <DataTable dense cols={[{ key: 'title', label: t('f.title') }, { key: 'category', label: t('f.category') }, { key: 'fileName', label: t('f.fileName') }, { key: 'c', label: '', render: (r: any) => r.confidential ? <Badge tone="warn">🔒</Badge> : null }, { key: 'createdAt', label: t('f.createdAt'), render: (r: any) => fmt.dateTime(r.createdAt) }, { key: 'd', label: '', render: (r: any) => <Button size="sm" variant="ghost" onClick={() => api.download(`documents/${r.id}/download`)}>{t('c.download')}</Button> }]} rows={data.documents} />}
      </Card>}
      {tab === 'history' && <Card pad={false}>{!data.history.length ? <Empty /> : <DataTable dense cols={[{ key: 'effectiveDate', label: t('f.effectiveDate'), render: (r: any) => fmt.date(r.effectiveDate) }, { key: 'kind', label: t('f.kind'), render: (r: any) => <StatusBadge value={r.kind} /> }, { key: 'oldValues', label: t('f.oldValues'), render: (r: any) => <span className="font-mono text-xs">{r.oldValues ? JSON.stringify(r.oldValues).slice(0, 90) : '—'}</span> }, { key: 'newValues', label: t('f.newValues'), render: (r: any) => <span className="font-mono text-xs">{r.newValues ? JSON.stringify(r.newValues).slice(0, 90) : '—'}</span> }, { key: 'reason', label: t('f.reason') }, { key: 'createdBy', label: t('f.createdBy') }]} rows={data.history} />}</Card>}
      {tab === 'onboarding' && <ResourceView name="onboarding-tasks" fixed={{ employeeId: id }} title={t('tab.onboarding')} hideFilters />}
      {tab === 'payroll' && <Card pad={false}>{!data.payslips.length ? <Empty /> : <DataTable dense cols={[{ key: 'p', label: t('c.period'), render: (r: any) => r.period.code }, { key: 'gross', label: t('f.gross'), align: 'end', render: (r: any) => fmt.money(r.gross) }, { key: 'net', label: t('f.net'), align: 'end', render: (r: any) => fmt.money(r.net) }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'pdf', label: '', render: (r: any) => <Button size="sm" variant="ghost" onClick={() => api.download(`payroll/payslips/${r.id}/pdf`)}>PDF</Button> }]} rows={data.payslips} />}</Card>}

      <Drawer wide open={!!edit} onClose={() => setEdit(null)} title={`${t('c.edit')} — ${e.matricule}`} footer={<><Button onClick={() => setEdit(null)}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} onClick={saveEdit}>{t('c.save')}</Button></>}>
        {edit && <EmployeeForm value={edit} onChange={setEdit} errors={{}} mode="edit" />}
      </Drawer>
      <Drawer open={!!transfer} onClose={() => setTransfer(null)} title={t('p.emp.transfer')} footer={<><Button onClick={() => setTransfer(null)}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} onClick={doTransfer}>{t('c.save')}</Button></>}>
        {transfer && <div className="space-y-3">
          <p className="rounded bg-pale p-2 text-xs text-slate-600">{t('f.matricule')}: <b className="font-mono">{e.matricule}</b> — inchangé / unchanged / ثابت</p>
          <Field label={t('f.effectiveDate')} required><Input type="date" value={transfer.effectiveDate} onChange={(x) => setTransfer({ ...transfer, effectiveDate: x.target.value })} /></Field>
          <Field label={t('f.companyId')}><RefSelect resource="companies" value={transfer.companyId} onChange={(v) => setTransfer({ ...transfer, companyId: v })} /></Field>
          <Field label={t('f.establishmentId')}><RefSelect resource="establishments" value={transfer.establishmentId} onChange={(v) => setTransfer({ ...transfer, establishmentId: v })} /></Field>
          <Field label={t('f.departmentId')}><RefSelect resource="departments" value={transfer.departmentId} onChange={(v) => setTransfer({ ...transfer, departmentId: v })} /></Field>
          <Field label={t('f.positionId')}><RefSelect resource="positions" value={transfer.positionId} onChange={(v) => setTransfer({ ...transfer, positionId: v })} /></Field>
          <Field label={t('f.reason')} required><Input value={transfer.reason} onChange={(x) => setTransfer({ ...transfer, reason: x.target.value })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!upload} onClose={() => setUpload(null)} title={t('c.upload')} footer={<><Button onClick={() => setUpload(null)}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} disabled={!upload?.file} onClick={doUpload}>{t('c.upload')}</Button></>}>
        {upload && <div className="space-y-3">
          <Field label={t('f.fileName')} required hint="PDF, PNG, JPG, DOCX, XLSX — 10 Mo"><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt" onChange={(x) => setUpload({ ...upload, file: x.target.files?.[0] })} className="text-sm" /></Field>
          <Field label={t('f.title')}><Input value={upload.title} onChange={(x) => setUpload({ ...upload, title: x.target.value })} /></Field>
          <Field label={t('f.category')}><Select value={upload.category} onChange={(x) => setUpload({ ...upload, category: x.target.value })} options={['DOSSIER', 'PHOTO', 'IDENTITE', 'CONTRAT_SIGNE', 'DIPLOME', 'MEDICAL', 'DISCIPLINAIRE', 'AUTRE'].map((c) => ({ value: c, label: c }))} /></Field>
          {can('employees.sensitive') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={upload.confidential} onChange={(x) => setUpload({ ...upload, confidential: x.target.checked })} />🔒 Confidentiel / Confidential</label>}
        </div>}
      </Drawer>
    </Guard>
  );
}

function LeaveSummary({ id, perMonth }: { id: string; perMonth: number | null }) {
  const { t, fmt } = useI18n();
  const { data } = useFetch<any>('leave/summary', { employeeId: id });
  const r = data?.rows?.[0];
  if (!r) return null;
  const n = (v: number) => fmt.num(v, 1);
  return <Card className="mb-4" title={`${t('p.leave.balances')} — ${data.leaveType?.name ?? ''}`}>
    <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-5">
      <div><p className="text-xs text-slate-500">{t('f.leaveDaysPerMonth')}</p><p className="font-semibold text-navy">{n(r.perMonth)}{perMonth === null && <span className="ms-1 text-xs font-normal text-slate-400">({t('p.emp.default')})</span>}</p></div>
      <div><p className="text-xs text-slate-500">{t('p.leave.reliquat')} {data.year - 2}</p><p className="font-semibold text-navy">{n(r.n2Remaining)}</p></div>
      <div><p className="text-xs text-slate-500">{t('p.leave.prevYear')} {data.year - 1}</p><p className="font-semibold text-navy">{n(r.n1.earned)} − {n(r.n1.taken)} = {n(r.n1.remaining)}</p></div>
      <div><p className="text-xs text-slate-500">{t('p.leave.curYear')} {data.year}</p><p className="font-semibold text-navy">{n(r.n.earned)} − {n(r.n.taken)} = {n(r.n.remaining)}</p></div>
      <div className="rounded bg-pale p-2"><p className="text-xs text-slate-500">{t('p.leave.available')}</p><p className="text-lg font-bold text-navy">{n(r.total)}</p></div>
    </div>
    <p className="mt-2 text-xs text-slate-500">{t('p.emp.leaveEditHint')}</p>
  </Card>;
}
