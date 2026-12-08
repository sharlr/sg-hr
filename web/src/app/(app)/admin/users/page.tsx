'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, Checkbox, DataTable, Drawer, Empty, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Tabs, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

const ACTIONS = ['view', 'create', 'update', 'validate', 'export', 'delete'];
function Roles() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const roles = useFetch<any[]>('admin/roles');
  const cat = useFetch<any>('admin/permissions');
  const [ed, setEd] = useState<any>(null);
  if (!roles.data || !cat.data) return <Loading />;
  const has = (p: string) => ed?.permissions.includes(p) || ed?.permissions.includes('*') || ed?.permissions.includes(`${p.split('.')[0]}.*`);
  const toggle = (p: string, v: boolean) => setEd({ ...ed, permissions: v ? [...ed.permissions, p] : ed.permissions.filter((x: string) => x !== p) });
  return <>
    <Card pad={false} actions={can('users.manage') && <Button size="sm" variant="primary" onClick={() => setEd({ code: '', name: '', permissions: [] })}>{t('c.new')}</Button>}>
      <DataTable rows={roles.data} onRow={(r) => can('users.update') && r.code !== 'SUPER_ADMIN' && setEd({ ...r })} cols={[{ key: 'code', label: t('f.code'), render: (r: any) => <span className="font-mono">{r.code}</span> }, { key: 'name', label: t('f.name') }, { key: 'description', label: t('f.description') }, { key: 'p', label: t('f.permissions'), render: (r: any) => <span className="text-xs">{r.permissions.includes('*') ? '*' : r.permissions.length}</span> }, { key: 'u', label: t('f.users'), align: 'end', render: (r: any) => r._count.users }, { key: 's', label: '', render: (r: any) => r.system ? <Badge>système</Badge> : null }]} />
    </Card>
    <Drawer wide open={!!ed} onClose={() => setEd(null)} title={ed?.code || t('c.new')} footer={<><Button onClick={() => setEd(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { const body = { code: ed.code, name: ed.name, description: ed.description, permissions: [...new Set(ed.permissions as string[])] }; if (ed.id) await api.put(`admin/roles/${ed.id}`, body); else await api.post('admin/roles', body); toast.push(t('c.saved')); setEd(null); roles.reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
      {ed && <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><Field label={t('f.code')}><Input value={ed.code} disabled={!!ed.id} onChange={(e) => setEd({ ...ed, code: e.target.value.toUpperCase() })} /></Field><Field label={t('f.name')}><Input value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} /></Field></div>
        <div className="overflow-x-auto"><table className="text-xs"><thead><tr><th className="p-1 text-start">Module</th>{ACTIONS.map((a) => <th key={a} className="p-1">{a}</th>)}</tr></thead><tbody>{cat.data.modules.map((m: string) => <tr key={m} className="border-t"><td className="p-1 font-medium">{m}</td>{ACTIONS.map((a) => <td key={a} className="p-1 text-center"><input type="checkbox" aria-label={`${m}.${a}`} checked={!!has(`${m}.${a}`)} onChange={(e) => toggle(`${m}.${a}`, e.target.checked)} /></td>)}</tr>)}</tbody></table></div>
        <div className="flex flex-wrap gap-3">{['employees.sensitive', 'salary.view', 'payroll.close', 'payroll.reopen', 'users.manage'].map((p) => <Checkbox key={p} label={p} checked={!!has(p)} onChange={(v) => toggle(p, v)} />)}</div>
      </div>}
    </Drawer>
  </>;
}
function Users() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const users = useFetch<any[]>('admin/users');
  const roles = useFetch<any[]>('admin/roles');
  const [ed, setEd] = useState<any>(null);
  const [pwd, setPwd] = useState<string | null>(null);
  const save = async () => {
    try {
      const body = { email: ed.email, name: ed.name, locale: ed.locale, roleCodes: ed.roleCodes, employeeId: ed.employeeId || null, active: ed.active, scopeCompanyIds: ed.scopeCompanyIds, scopeEstablishmentIds: ed.scopeEstablishmentIds, scopeDepartmentIds: ed.scopeDepartmentIds };
      if (ed.id) await api.patch(`admin/users/${ed.id}`, body); else { const r = await api.post('admin/users', body); setPwd(r.temporaryPassword); }
      toast.push(t('c.saved')); setEd(null); users.reload();
    } catch (e) { toast.error(e); }
  };
  if (!users.data) return <Loading />;
  return <>
    <Card pad={false} actions={(can('users.create') || can('users.manage')) && <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEd({ email: '', name: '', locale: 'fr', roleCodes: [], active: true, scopeCompanyIds: [], scopeEstablishmentIds: [], scopeDepartmentIds: [] })}>{t('c.new')}</Button>}>
      {!users.data.length ? <Empty /> : <DataTable rows={users.data} onRow={(u) => setEd({ ...u, roleCodes: u.roles.map((r: any) => r.role.code) })} cols={[
        { key: 'name', label: t('f.name') }, { key: 'email', label: t('f.email') }, { key: 'r', label: t('f.roles'), render: (u: any) => u.roles.map((r: any) => <Badge key={r.role.code} tone="info">{r.role.code}</Badge>) },
        { key: 'e', label: t('c.employee'), render: (u: any) => u.employee?.matricule ?? '—' }, { key: 'sc', label: t('f.scope'), render: (u: any) => (u.scopeCompanyIds.length + u.scopeEstablishmentIds.length + u.scopeDepartmentIds.length) ? <Badge tone="warn">restreint</Badge> : <span className="text-xs text-slate-500">{t('c.all')}</span> },
        { key: 'locale', label: t('f.locale') }, { key: 'l', label: t('f.lastLoginAt'), render: (u: any) => fmt.dateTime(u.lastLoginAt) }, { key: 'active', label: t('f.active'), render: (u: any) => <StatusBadge value={u.active ? 'ACTIVE' : 'SUSPENDED'} /> },
        { key: 'a', label: '', render: (u: any) => (can('users.update') || can('users.manage')) && <Button size="sm" variant="ghost" onClick={async (e) => { e.stopPropagation(); if (!confirm('Reset ?')) return; try { const r = await api.post(`admin/users/${u.id}/reset-password`); setPwd(r.temporaryPassword); } catch (er) { toast.error(er); } }}>🔑</Button> },
      ]} />}
    </Card>
    <Drawer wide open={!!ed} onClose={() => setEd(null)} title={ed?.id ? ed.email : t('c.new')} footer={<><Button onClick={() => setEd(null)}>{t('c.cancel')}</Button>{(can('users.update') || can('users.manage')) && <Button variant="primary" onClick={save}>{t('c.save')}</Button>}</>}>
      {ed && <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><Field label={t('f.name')} required><Input value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} /></Field><Field label={t('f.email')} required><Input type="email" value={ed.email} onChange={(e) => setEd({ ...ed, email: e.target.value })} /></Field>
          <Field label={t('f.locale')}><Select value={ed.locale} onChange={(e) => setEd({ ...ed, locale: e.target.value })} options={[{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} /></Field>
          <Field label={t('c.employee')}><RefSelect resource="employees" value={ed.employeeId} onChange={(v) => setEd({ ...ed, employeeId: v })} /></Field></div>
        <Checkbox label={t('f.active')} checked={ed.active} onChange={(v) => setEd({ ...ed, active: v })} />
        <Field label={t('f.roles')}><div className="flex flex-wrap gap-3">{(roles.data ?? []).map((r) => <Checkbox key={r.code} label={r.code} checked={ed.roleCodes.includes(r.code)} onChange={(v) => setEd({ ...ed, roleCodes: v ? [...ed.roleCodes, r.code] : ed.roleCodes.filter((x: string) => x !== r.code) })} />)}</div></Field>
        <p className="text-sm font-semibold text-navy">{t('f.scope')} <span className="text-xs font-normal text-slate-500">(vide = tout)</span></p>
        {(['scopeCompanyIds:companies', 'scopeEstablishmentIds:establishments', 'scopeDepartmentIds:departments'] as const).map((x) => { const [k, r] = x.split(':'); return <Field key={k} label={k}><RefSelect resource={r} value={null} onChange={(v) => v && setEd({ ...ed, [k]: [...new Set([...ed[k], v])] })} /><div className="mt-1 flex flex-wrap gap-1">{ed[k].map((id: string) => <button key={id} onClick={() => setEd({ ...ed, [k]: ed[k].filter((y: string) => y !== id) })}><Badge>{id.slice(0, 8)} ✕</Badge></button>)}</div></Field>; })}
      </div>}
    </Drawer>
    <Modal open={!!pwd} onClose={() => setPwd(null)} title="Mot de passe temporaire / Temporary password"><p className="text-sm">À transmettre par un canal sûr ; changement obligatoire à la première connexion.</p><p className="mt-2 rounded bg-pale p-2 font-mono">{pwd}</p></Modal>
  </>;
}
export default function Page() {
  const { t } = useI18n();
  const [tab, setTab] = useState('u');
  return <Guard perm="users.view">
    <PageHeader title={t('nav.users')} crumbs={[{ label: t('nav.g.platform') }, { label: t('nav.users') }]} />
    <Tabs tabs={[{ key: 'u', label: t('f.users') }, { key: 'r', label: t('f.roles') }, { key: 'l', label: 'Connexions / Sign-ins' }]} active={tab} onChange={setTab} />
    {tab === 'u' && <Users />}{tab === 'r' && <Roles />}{tab === 'l' && <ResourceView name="login-events" title="Connexions / Sign-ins" />}
  </Guard>;
}
