'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Empty, Field, Input, Loading, PageHeader, Tabs, Textarea, useToast } from '@/components/ui';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can, me } = useSession();
  const toast = useToast();
  const [tab, setTab] = useState('s');
  const s = useFetch<any[]>('admin/settings');
  const b = useFetch<any[]>(tab === 'b' ? 'admin/backups' : null);
  const h = useFetch<any>(tab === 'h' ? 'health' : null);
  const [ed, setEd] = useState<{ key: string; value: string } | null>(null);
  const { reload: reloadMe } = useSession();
  const [company, setCompany] = useState<string | null>(null);
  const currentCompany = company ?? me?.branding.tenantName ?? '';
  return (
    <Guard perm="settings.view">
      <PageHeader title={t('nav.settings')} crumbs={[{ label: t('nav.g.platform') }, { label: t('nav.settings') }]} />
      <Tabs tabs={[{ key: 's', label: t('nav.settings') }, { key: 'b', label: 'Sauvegardes / Backups' }, { key: 'h', label: 'Santé / Health' }, { key: 'i', label: 'Tenant' }]} active={tab} onChange={setTab} />
      {tab === 's' && can('settings.update') && <Card className="mb-4" title={t('set.branding')}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('set.companyName')} hint={t('set.companyHint')} className="w-full max-w-md"><Input value={currentCompany} maxLength={80} onChange={(e) => setCompany(e.target.value)} /></Field>
          <Button variant="primary" disabled={!currentCompany.trim()} onClick={async () => { try { await api.put('admin/settings/tenant.displayName', { value: currentCompany.trim() }); toast.push(t('c.saved')); setCompany(null); reloadMe(); s.reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button>
        </div>
      </Card>}
      {tab === 's' && <Card pad={false}>{!s.data ? <Loading /> : <DataTable rows={s.data.map((x) => ({ ...x, id: x.key }))} onRow={(r) => can('settings.update') && !r.key.startsWith('leave.') && setEd({ key: r.key, value: JSON.stringify(r.value, null, 2) })} cols={[{ key: 'key', label: t('f.key'), render: (r: any) => <span className="font-mono text-xs">{r.key}</span> }, { key: 'value', label: t('f.value'), render: (r: any) => <span className="font-mono text-xs">{JSON.stringify(r.value).slice(0, 120)}</span> }, { key: 'updatedAt', label: t('f.at'), render: (r: any) => fmt.dateTime(r.updatedAt) }, { key: 'updatedBy', label: t('f.by') }]} />}</Card>}
      {tab === 'b' && <Card pad={false} title="pg_dump quotidien (contrôle + chaque tenant), rétention 14 j — restauration testable : scripts/restore-test.sh">{!b.data ? <Loading /> : !b.data.length ? <Empty /> : <DataTable dense rows={b.data.map((x) => ({ ...x, id: x.file }))} cols={[{ key: 'file', label: t('f.fileName'), render: (r: any) => <span className="font-mono text-xs">{r.file}</span> }, { key: 'size', label: 'Taille', align: 'end', render: (r: any) => `${fmt.num(r.size / 1024)} Ko` }, { key: 'at', label: t('f.at'), render: (r: any) => fmt.dateTime(r.at) }]} />}</Card>}
      {tab === 'h' && <Card>{!h.data ? <Loading /> : <pre className="text-xs">{JSON.stringify(h.data, null, 2)}</pre>}</Card>}
      {tab === 'i' && <Card><dl className="grid grid-cols-2 gap-2 text-sm"><dt className="text-slate-500">Code</dt><dd className="font-mono">{me?.tenant.code}</dd><dt className="text-slate-500">{t('f.name')}</dt><dd>{me?.tenant.name}</dd><dt className="text-slate-500">Base de données / Database</dt><dd>dédiée / dedicated (database-per-tenant)</dd><dt className="text-slate-500">Extensions</dt><dd>{me?.tenant.features.join(', ')}</dd><dt className="text-slate-500">Fuseau / Timezone</dt><dd>Africa/Djibouti (UTC stocké)</dd></dl></Card>}
      <Drawer open={!!ed} onClose={() => setEd(null)} title={ed?.key ?? ''} footer={<><Button onClick={() => setEd(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.put(`admin/settings/${encodeURIComponent(ed!.key)}`, { value: JSON.parse(ed!.value) }); toast.push(t('c.saved')); setEd(null); s.reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
        {ed && <Field label="JSON"><Textarea rows={10} className="font-mono text-xs" value={ed.value} onChange={(e) => setEd({ ...ed, value: e.target.value })} /></Field>}
      </Drawer>
    </Guard>
  );
}
