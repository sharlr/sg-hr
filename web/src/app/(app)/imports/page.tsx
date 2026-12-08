'use client';
import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api, ApiError } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Empty, Field, Input, Loading, PageHeader, Pager, Select, StatusBadge, Tabs, useToast } from '@/components/ui';
import { usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

function Job({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, reload } = useFetch<any>(`imports/${id}`, { status, page });
  const [mapping, setMapping] = useState<Record<string, string> | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading />;
  const job = data.job;
  const map = mapping ?? job.mapping ?? data.suggestedMapping;
  const validate = async () => { setBusy(true); try { const r = await api.post(`imports/${id}/validate`, { mapping: map }); toast.push(`${t('e.ACCEPTED')}: ${r.accepted} · ${t('e.REJECTED')}: ${r.rejected}`, r.rejected ? 'warn' : 'ok'); reload(); } catch (e) { toast.error(e); } finally { setBusy(false); } };
  const apply = async (rowIds?: string[]) => { setBusy(true); try { const r = await api.post(`imports/${id}/apply`, rowIds ? { rowIds } : {}); toast.push(`${t('e.QUEUED')}: ${r.queued}`); setTimeout(reload, 2500); } catch (e) { toast.error(e); } finally { setBusy(false); } };
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>← {t('c.back')}</Button>
      <Card title={`${job.fileName} — ${t(`e.${job.type}`)}`} actions={<StatusBadge value={job.status} />}>
        <p className="text-sm text-slate-600">{job.totalRows} {t('f.totalRows')} · {t('f.acceptedRows')}: {job.acceptedRows} · {t('f.rejectedRows')}: {job.rejectedRows} · {t('f.appliedRows')}: {job.appliedRows} · {job.createdBy} · SHA-256 <span className="font-mono text-xs">{job.fileHash.slice(0, 16)}…</span></p>
      </Card>
      <Card title={t('p.imp.step2')}>
        <p className="mb-2 text-xs text-slate-500">{t('p.imp.noOverwrite')}</p>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">{job.headers.map((h: string) => <Field key={h} label={h}><Select value={map[h] ?? ''} onChange={(e) => setMapping({ ...map, [h]: e.target.value })} placeholder={t('p.imp.ignore')} options={data.targets.map((x: string) => ({ value: x, label: `${x} — ${t(`f.${x.replace(/Code$/, 'Id')}`)}` }))} /></Field>)}</div>
        <div className="mt-3 flex gap-2">{can('imports.create') && <Button variant="primary" loading={busy} onClick={validate}>{t('p.imp.step3')}</Button>}
          {(can('imports.validate') || can('imports.create')) && job.acceptedRows > 0 && ['VALIDATED', 'APPLIED'].includes(job.status) && <Button variant="teal" loading={busy} onClick={() => apply()}>{t('p.imp.step4')}</Button>}<Button variant="ghost" onClick={reload}>{t('c.refresh')}</Button></div>
      </Card>
      <Card pad={false} title={t('f.totalRows')} actions={<Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder={t('c.all')} options={['PENDING', 'ACCEPTED', 'REJECTED', 'APPLIED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} className="w-40" />}>
        {!data.rows.length ? <Empty /> : <><DataTable dense rows={data.rows} cols={[
          { key: 'rowNumber', label: '#' }, ...job.headers.map((h: string) => ({ key: h, label: h, render: (r: any) => String(r.data[h] ?? '') })),
          { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'errors', label: t('c.error'), render: (r: any) => r.errors.map((e: string) => <Badge key={e} tone="crit">{e}</Badge>) },
          { key: 'a', label: '', render: (r: any) => r.status === 'REJECTED' && can('imports.update') ? <Button size="sm" variant="ghost" onClick={() => setEdit({ id: r.id, data: Object.fromEntries(job.headers.map((h: string) => [h, r.data[h] ?? ''])) })}>{t('c.edit')}</Button> : null },
        ]} /><Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></>}
      </Card>
      {edit && <Card title={`${t('c.edit')} — ${t('p.imp.selective')}`}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{Object.keys(edit.data).map((h) => <Field key={h} label={h}><Input value={edit.data[h]} onChange={(e) => setEdit({ ...edit, data: { ...edit.data, [h]: e.target.value } })} /></Field>)}</div>
        <div className="mt-3 flex gap-2"><Button onClick={() => setEdit(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.patch(`imports/${id}/rows/${edit.id}`, { data: edit.data }); setEdit(null); await validate(); } catch (e) { toast.error(e); } }}>{t('c.save')} + {t('p.imp.step3')}</Button></div>
      </Card>}
    </div>
  );
}

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const [type, setType] = useState('PAYROLL_VARIABLES');
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useFetch<any[]>('imports');
  const upload = async (force = false) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file); fd.append('type', type); if (type === 'PAYROLL_VARIABLES') fd.append('periodId', pc.id); if (force) fd.append('force', 'true');
    setBusy(true);
    try { const r = await api.upload('imports', fd); setJob(r.jobId); list.reload(); }
    catch (e) { const err = e as ApiError; if (err.code === 'DUPLICATE_IMPORT' && confirm(`${err.message}\n\nRéimporter quand même ? (tracé)`)) await upload(true); else toast.error(e); }
    finally { setBusy(false); }
  };
  return (
    <Guard perm="imports.view">
      <PageHeader title={t('nav.imports')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.imports') }]} />
      {job ? <Job id={job} onBack={() => { setJob(null); list.reload(); }} /> : <>
        {can('imports.create') && <Card title={t('p.imp.step1')} className="mb-4">
          <Tabs tabs={[{ key: 'PAYROLL_VARIABLES', label: t('e.PAYROLL_VARIABLES') }, { key: 'EMPLOYEES', label: t('e.EMPLOYEES') }]} active={type} onChange={setType} />
          <div className="flex flex-wrap items-end gap-3">
            {type === 'PAYROLL_VARIABLES' && <Field label={t('c.period')}><Select value={pc.id} onChange={(e) => pc.setId(e.target.value)} options={(pc.periods.data ?? []).filter((p) => p.status !== 'CLOSED').map((p) => ({ value: p.id, label: p.code }))} /></Field>}
            <Field label=".xlsx / .csv"><input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" /></Field>
            <Button variant="primary" icon={<Upload className="h-4 w-4" />} disabled={!file} loading={busy} onClick={() => upload()}>{t('c.upload')}</Button>
            <Button icon={<Download className="h-4 w-4" />} onClick={() => api.download(`imports/templates/${type}`)}>{t('p.imp.template')}</Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Matricules manquants, en double ou inexistants, valeurs invalides : détectés avant intégration. Un même fichier ne peut pas être intégré deux fois.</p>
        </Card>}
        <Card pad={false} title={t('c.history')}>{list.loading ? <Loading /> : !list.data?.length ? <Empty /> : <DataTable rows={list.data} onRow={(r) => setJob(r.id)} cols={[
          { key: 'createdAt', label: t('f.createdAt'), render: (r: any) => fmt.dateTime(r.createdAt) }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'fileName', label: t('f.fileName') },
          { key: 'totalRows', label: t('f.totalRows'), align: 'end' }, { key: 'acceptedRows', label: t('f.acceptedRows'), align: 'end' }, { key: 'rejectedRows', label: t('f.rejectedRows'), align: 'end' }, { key: 'appliedRows', label: t('f.appliedRows'), align: 'end' },
          { key: 'createdBy', label: t('f.createdBy') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
        ]} />}</Card>
      </>}
    </Guard>
  );
}
