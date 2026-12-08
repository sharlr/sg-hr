'use client';
import { useState } from 'react';
import { Upload } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Drawer, Empty, Field, Input, Loading, PageHeader, Select, Tabs, useToast } from '@/components/ui';
import { RefSelect } from '@/components/resource';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [tab, setTab] = useState('d');
  const [q, setQ] = useState({ q: '', category: '', archived: 'false' });
  const docs = useFetch<any[]>('documents', q);
  const notif = useFetch<any>('notifications');
  const [up, setUp] = useState<any>(null);
  return (
    <Guard perm="documents.view">
      <PageHeader title={t('nav.documents')} crumbs={[{ label: t('nav.g.platform') }, { label: t('nav.documents') }]} actions={can('documents.create') && <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => setUp({ ownerType: 'GENERAL', category: 'GENERAL', confidential: false })}>{t('c.upload')}</Button>} />
      <Tabs tabs={[{ key: 'd', label: t('tab.documents') }, { key: 'n', label: t('shell.notifications'), badge: notif.data?.unread }]} active={tab} onChange={setTab} />
      {tab === 'd' && <Card pad={false} actions={<><Input aria-label={t('c.search')} placeholder={t('c.search')} value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} className="w-48" /><Select aria-label="archive" value={q.archived} onChange={(e) => setQ({ ...q, archived: e.target.value })} options={[{ value: 'false', label: t('e.ACTIVE') }, { value: 'true', label: t('e.ARCHIVED') }]} className="w-32" /></>}>
        {docs.loading ? <Loading /> : !docs.data?.length ? <Empty /> : <DataTable rows={docs.data} cols={[
          { key: 'title', label: t('f.title') }, { key: 'category', label: t('f.category') }, { key: 'ownerType', label: t('f.type'), render: (r: any) => t(`e.${r.ownerType}`) },
          { key: 'e', label: t('c.employee'), render: (r: any) => r.employee ? `${r.employee.matricule} ${r.employee.lastName}` : '—' }, { key: 'fileName', label: t('f.fileName') },
          { key: 'c', label: '', render: (r: any) => r.confidential ? <Badge tone="warn">🔒</Badge> : null }, { key: 'createdAt', label: t('f.createdAt'), render: (r: any) => `${fmt.dateTime(r.createdAt)} · ${r.createdBy ?? ''}` },
          { key: 'a', label: '', render: (r: any) => <div className="flex gap-1">{!r.storagePath?.startsWith('db:') && <Button size="sm" variant="ghost" onClick={() => api.download(`documents/${r.id}/download`).catch(toast.error)}>{t('c.download')}</Button>}{can('documents.delete') && !r.archived && <Button size="sm" variant="ghost" onClick={() => api.del(`documents/${r.id}`).then(docs.reload).catch(toast.error)}>{t('e.ARCHIVED')}</Button>}</div> },
        ]} />}
      </Card>}
      {tab === 'n' && <Card pad={false} actions={<Button size="sm" onClick={() => api.post('notifications/read-all').then(notif.reload)}>{t('shell.markAllRead')}</Button>}>{!notif.data?.items.length ? <Empty /> : <DataTable rows={notif.data.items} cols={[{ key: 'createdAt', label: t('f.createdAt'), render: (r: any) => fmt.dateTime(r.createdAt) }, { key: 'title', label: t('f.title'), render: (r: any) => <span className={r.read ? '' : 'font-semibold'}>{r.title}</span> }, { key: 'body', label: t('f.message') }, { key: 'l', label: '', render: (r: any) => r.link ? <a className="text-teal-700 hover:underline" href={r.link}>{t('c.open')}</a> : null }]} />}</Card>}
      <Drawer open={!!up} onClose={() => setUp(null)} title={t('c.upload')} footer={<><Button onClick={() => setUp(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={!up?.file} onClick={async () => { const fd = new FormData(); fd.append('file', up.file); fd.append('ownerType', up.employeeId ? 'EMPLOYEE' : 'GENERAL'); if (up.employeeId) fd.append('employeeId', up.employeeId); fd.append('title', up.title || up.file.name); fd.append('category', up.category); fd.append('confidential', String(up.confidential)); try { await api.upload('documents', fd); toast.push(t('c.saved')); setUp(null); docs.reload(); } catch (e) { toast.error(e); } }}>{t('c.upload')}</Button></>}>
        {up && <div className="space-y-3"><Field label={t('f.fileName')} required><input type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.txt" onChange={(e) => setUp({ ...up, file: e.target.files?.[0] })} className="text-sm" /></Field><Field label={t('f.title')}><Input value={up.title ?? ''} onChange={(e) => setUp({ ...up, title: e.target.value })} /></Field><Field label={t('c.employee')}><RefSelect resource="employees" value={up.employeeId} onChange={(v) => setUp({ ...up, employeeId: v })} /></Field><Field label={t('f.category')}><Input value={up.category} onChange={(e) => setUp({ ...up, category: e.target.value })} /></Field>{can('employees.sensitive') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={up.confidential} onChange={(e) => setUp({ ...up, confidential: e.target.checked })} />🔒</label>}</div>}
      </Drawer>
    </Guard>
  );
}
