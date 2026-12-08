'use client';
import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, Building2, ChevronDown, Globe, KeyRound, LogOut, Menu, Palette, Search } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { NAV } from '@/lib/nav';
import { Locale, useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { api, loginPath } from '@/lib/api';
import { SIDEBARS, useCompany, useTheme } from '@/lib/theme';
import { Button, Field, Input, Loading, Modal, useToast } from './ui';

function useOutside(ref: React.RefObject<HTMLElement | null>, cb: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cb(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, cb]);
}

function GlobalSearch() {
  const { t } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<any>(null);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setRes(null));
  useEffect(() => {
    if (q.length < 2) { setRes(null); return; }
    const h = setTimeout(() => api.get('search', { q }).then(setRes).catch(() => setRes(null)), 250);
    return () => clearTimeout(h);
  }, [q]);
  const go = (href: string) => { setRes(null); setQ(''); router.push(href); };
  return (
    <div ref={ref} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-slate-400" />
      <Input aria-label={t('c.search')} placeholder={t('shell.search')} value={q} onChange={(e) => setQ(e.target.value)} className="ps-8" />
      {res && (
        <div className="absolute z-40 mt-1 w-full rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {res.employees?.map((e: any) => <button key={e.id} onClick={() => go(`/hr/employees/${e.id}`)} className="block w-full px-3 py-1.5 text-start hover:bg-pale"><span className="font-mono text-xs text-slate-500">{e.matricule}</span> {e.lastName} {e.firstName}</button>)}
          {res.candidates?.map((c: any) => <button key={c.id} onClick={() => go('/recruitment')} className="block w-full px-3 py-1.5 text-start hover:bg-pale">👤 {c.lastName} {c.firstName} <span className="text-xs text-slate-500">{c.occupation}</span></button>)}
          {res.clients?.map((c: any) => <button key={c.id} onClick={() => go('/clients')} className="block w-full px-3 py-1.5 text-start hover:bg-pale">🏢 {c.code} — {c.name}</button>)}
          {res.sites?.map((c: any) => <button key={c.id} onClick={() => go('/sites')} className="block w-full px-3 py-1.5 text-start hover:bg-pale">📍 {c.code} — {c.name}</button>)}
          {!res.employees?.length && !res.candidates?.length && !res.clients?.length && !res.sites?.length && <p className="px-3 py-2 text-slate-500">{t('c.empty')}</p>}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { t, fmt } = useI18n();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: any[]; unread: number }>({ items: [], unread: 0 });
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const load = () => api.get('notifications').then(setData).catch(() => undefined);
  useEffect(() => { load(); const i = setInterval(load, 60000); return () => clearInterval(i); }, []);
  return (
    <div ref={ref} className="relative">
      <button aria-label={t('shell.notifications')} onClick={() => setOpen((o) => !o)} className="relative rounded-md p-2 text-slate-600 hover:bg-pale">
        <Bell className="h-5 w-5" />
        {data.unread > 0 && <span className="absolute end-1 top-1 min-w-4 rounded-full bg-crit-600 px-1 text-[10px] font-semibold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="absolute end-0 z-40 mt-1 w-96 rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2"><span className="text-sm font-semibold text-navy">{t('shell.notifications')}</span>
            <button className="text-xs text-teal-700 hover:underline" onClick={() => api.post('notifications/read-all').then(load)}>{t('shell.markAllRead')}</button></div>
          <div className="max-h-96 overflow-y-auto">
            {!data.items.length && <p className="px-3 py-4 text-sm text-slate-500">{t('shell.noNotifications')}</p>}
            {data.items.map((n) => (
              <Link key={n.id} href={n.link || '#'} onClick={() => { api.post(`notifications/${n.id}/read`).then(load); setOpen(false); }} className={clsx('block border-b border-slate-50 px-3 py-2 text-sm hover:bg-pale', !n.read && 'bg-teal-50/40')}>
                <p className={clsx('font-medium', n.level === 'warning' ? 'text-amber-700' : 'text-navy')}>{n.title}</p>
                {n.body && <p className="text-xs text-slate-600">{n.body}</p>}
                <p className="mt-0.5 text-[11px] text-slate-400">{fmt.dateTime(n.createdAt)}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu({ initials }: { initials: string }) {
  const { t } = useI18n();
  const { me } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pwd, setPwd] = useState<{ current: string; next: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const logout = async () => { await api.post('auth/logout').catch(() => undefined); location.href = loginPath(); };
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-label={me?.user.name} className="ms-1 flex h-9 w-9 items-center justify-center rounded-full bg-amber-600 text-sm font-semibold text-white ring-2 ring-white hover:opacity-90">{initials.slice(0, 1)}</button>
      {open && (
        <div role="menu" className="absolute end-0 z-40 mt-1 w-60 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          <p className="border-b px-3 py-2 text-xs text-slate-500">{me?.user.email}<br />{me?.tenant.name}</p>
          <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 hover:bg-pale" onClick={() => { setOpen(false); setPwd({ current: '', next: '' }); }}><KeyRound className="h-4 w-4" />{t('shell.changePassword')}</button>
          <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-crit-700 hover:bg-pale" onClick={logout}><LogOut className="h-4 w-4" />{t('shell.logout')}</button>
        </div>
      )}
      <Modal open={!!pwd} onClose={() => setPwd(null)} title={t('shell.changePassword')} footer={<><Button onClick={() => setPwd(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('auth/password', pwd); toast.push(t('c.saved')); setPwd(null); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
        <div className="space-y-3">
          <Field label={t('auth.current')}><Input type="password" value={pwd?.current ?? ''} onChange={(e) => setPwd((p) => ({ ...p!, current: e.target.value }))} /></Field>
          <Field label={t('auth.newPwd')}><Input type="password" value={pwd?.next ?? ''} onChange={(e) => setPwd((p) => ({ ...p!, next: e.target.value }))} /></Field>
        </div>
      </Modal>
    </div>
  );
}

const SIDEBAR_KEYS = Object.keys(SIDEBARS);

function ThemeMenu() {
  const { t } = useI18n();
  const { mode, setMode, sidebar, setSidebar } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button aria-label={t('shell.theme')} title={t('shell.theme')} onClick={() => setOpen((o) => !o)} className="rounded-md p-2 text-slate-600 hover:bg-pale"><Palette className="h-5 w-5" /></button>
      {open && (
        <div className="absolute end-0 z-40 mt-1 max-h-[75vh] w-60 overflow-y-auto rounded-md border border-slate-200 bg-white py-2 text-sm shadow-lg">
          <p className="px-3 pb-1 text-xs font-semibold uppercase text-slate-500">🖥 {t('shell.theme')}</p>
          {(['light', 'dark', 'auto'] as const).map((m) => (
            <label key={m} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-pale"><input type="radio" name="s3mode" checked={mode === m} onChange={() => setMode(m)} />{t(`shell.mode.${m}`)}</label>
          ))}
          <div className="my-2 border-t border-slate-100" />
          <p className="px-3 pb-1 text-xs font-semibold uppercase text-slate-500">🎨 {t('shell.sidebar')}</p>
          {SIDEBAR_KEYS.map((k) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-pale">
              <input type="radio" name="s3side" checked={sidebar === k} onChange={() => setSidebar(k)} />
              <span className="w-20">{t(`shell.color.${k}`)}</span>
              <span className="h-4 w-12 rounded border border-black/10" style={{ background: SIDEBARS[k].swatch }} />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function LanguageButton() {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const L: Record<string, string> = { fr: 'Français', en: 'English', ar: 'العربية' };
  return (
    <div ref={ref} className="relative">
      <button aria-label={t('shell.language')} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-sm font-medium text-navy hover:bg-pale">
        <Globe className="h-4 w-4" /><span className="uppercase">{locale}</span><span className="hidden sm:inline">{L[locale]}</span>
      </button>
      {open && (
        <div className="absolute end-0 z-40 mt-1 w-40 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {(['fr', 'en', 'ar'] as Locale[]).map((l) => <button key={l} onClick={() => { setLocale(l); setOpen(false); }} className={clsx('flex w-full items-center gap-2 px-3 py-1.5 text-start hover:bg-pale', l === locale && 'font-semibold text-teal-700')}><span className="w-6 uppercase text-slate-500">{l}</span>{L[l]}</button>)}
        </div>
      )}
    </div>
  );
}

function SwitchCompany() {
  const { t } = useI18n();
  const { companyId, setCompany } = useCompany();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<{ id: string; label: string }[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  useEffect(() => { if (open && !list.length) api.get('r/companies/options').then(setList).catch(() => undefined); }, [open, list.length]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-pale md:flex"><Building2 className="h-4 w-4 shrink-0" />{t('shell.switchCompany')}</button>
      {open && (
        <div className="absolute end-0 z-40 mt-1 w-72 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
          <button onClick={() => { setCompany('', ''); setOpen(false); }} className={clsx('block w-full px-3 py-2 text-start hover:bg-pale', !companyId && 'font-semibold text-teal-700')}>{t('shell.allCompanies')}</button>
          {list.map((c) => <button key={c.id} onClick={() => { setCompany(c.id, c.label.split(' · ').slice(1).join(' · ') || c.label); setOpen(false); }} className={clsx('block w-full px-3 py-2 text-start hover:bg-pale', companyId === c.id && 'font-semibold text-teal-700')}>{c.label}</button>)}
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { me, loading, can } = useSession();
  const { sidebar } = useTheme();
  const { companyName } = useCompany();
  const pathname = usePathname();
  const [mobile, setMobile] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [version, setVersion] = useState('');
  useEffect(() => { if (!loading && !me) location.href = `${loginPath()}?next=${encodeURIComponent(pathname)}`; }, [loading, me, pathname]);
  useEffect(() => setMobile(false), [pathname]);
  useEffect(() => {
    try { setOpenGroups(JSON.parse(localStorage.getItem('s3_nav_open') || '{}')); } catch { /* ignore */ }
    api.get('health').then((h) => setVersion(h.version)).catch(() => undefined);
  }, []);
  const saveGroups = (g: Record<string, boolean>) => { setOpenGroups(g); localStorage.setItem('s3_nav_open', JSON.stringify(g)); };
  if (loading || !me) return <div className="flex h-screen items-center justify-center"><Loading /></div>;
  const nav = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(i.perm) && (!i.feature || me.tenant.features.includes(i.feature))) })).filter((g) => g.items.length);
  const isActive = (href: string) => pathname === href || (href !== '/attendance' && pathname.startsWith(href + '/'));
  const groupOpen = (g: { group: string; items: { href: string }[] }) => openGroups[g.group] ?? g.items.some((i) => isActive(i.href));
  const logout = async () => { await api.post('auth/logout').catch(() => undefined); location.href = loginPath(); };
  const initials = me.user.name.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="flex min-h-screen">
      <aside style={{ background: SIDEBARS[sidebar]?.bg ?? SIDEBARS.navy.bg }} className={clsx('fixed inset-y-0 start-0 z-40 w-64 shrink-0 flex-col text-white lg:sticky lg:top-0 lg:flex lg:h-screen', mobile ? 'flex' : 'hidden')}>
        <div className="flex items-center gap-3 px-4 pb-3 pt-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white/20 text-sm font-bold ring-1 ring-white/30">HR</span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[15px] font-bold">{t('app.name')}</p>
            <p className="truncate text-[11px] font-semibold uppercase text-white/85">{me.branding.vendorName}</p>
            <p className="font-mono text-[10px] text-white/70">v{me.branding.version || version || '1.0.0'}</p>
          </div>
        </div>
        <div className="mx-3 mb-2 grid grid-cols-2 gap-2">
          <button onClick={() => saveGroups(Object.fromEntries(nav.map((g) => [g.group, true])))} title={t('shell.expandAll')} aria-label={t('shell.expandAll')} className="rounded bg-black/20 py-1 text-sm font-bold hover:bg-black/30">＋</button>
          <button onClick={() => saveGroups(Object.fromEntries(nav.map((g) => [g.group, false])))} title={t('shell.collapseAll')} aria-label={t('shell.collapseAll')} className="rounded bg-black/20 py-1 text-sm font-bold hover:bg-black/30">−</button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="main">
          {nav.map((g) => {
            const open = groupOpen(g);
            return (
              <div key={g.group} className="mb-0.5">
                <button onClick={() => saveGroups({ ...openGroups, [g.group]: !open })} aria-expanded={open} className="flex w-full items-center justify-between rounded-md px-2 py-2 text-[12px] font-bold uppercase tracking-wide text-white/95 hover:bg-white/10">
                  {t(g.group)}<ChevronDown className={clsx('h-4 w-4 text-white/70 transition-transform', open && 'rotate-180')} />
                </button>
                {open && <div className="mb-1 ms-1 border-s border-white/15 ps-1">
                  {g.items.map((i) => {
                    const active = isActive(i.href);
                    return (
                      <Link key={i.href} href={i.href} aria-current={active ? 'page' : undefined}
                        className={clsx('flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition', active ? 'bg-white/20 font-semibold text-white' : 'text-white/85 hover:bg-white/10 hover:text-white')}>
                        <i.icon className="h-4 w-4 shrink-0 opacity-90" />{t(i.key)}
                      </Link>
                    );
                  })}
                </div>}
              </div>
            );
          })}
        </nav>
        <p className="border-t border-white/15 px-4 py-2 text-[10px] text-white/70">Africa/Djibouti · {t('c.syntheticNote')}</p>
      </aside>
      {mobile && <div className="fixed inset-0 z-30 bg-navy-900/40 lg:hidden" onClick={() => setMobile(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {me.tenant.isDemo && <div className="bg-amber-100 px-4 py-1 text-center text-xs font-medium text-amber-700">{t('shell.demoBanner')}</div>}
        <header className="app-top sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <button className="rounded p-1.5 hover:bg-pale lg:hidden" aria-label="menu" onClick={() => setMobile(true)}><Menu className="h-5 w-5" /></button>
          <p className="hidden truncate text-[13px] font-medium uppercase tracking-wide text-navy xl:block">{me.branding.tenantName} / {companyName || t('shell.allCompanies')}</p>
          <div className="mx-auto w-full max-w-md"><GlobalSearch /></div>
          <div className="flex items-center gap-1">
            <Notifications />
            <SwitchCompany />
            <ThemeMenu />
            <LanguageButton />
            <div className="ms-2 hidden border-s border-slate-200 ps-3 text-end leading-tight md:block">
              <p className="text-sm font-semibold text-navy">{me.user.name}</p>
              <p className="text-[11px] text-slate-500">{me.user.roles.map((r) => t(`role.${r}`)).join(', ')}</p>
            </div>
            <UserMenu initials={initials} />
            <button onClick={logout} aria-label={t('shell.logout')} title={t('shell.logout')} className="rounded-md p-2 text-slate-600 hover:bg-crit-50 hover:text-crit-700"><LogOut className="h-5 w-5 rtl-flip" /></button>
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}


/** Page guard: renders a permission-denied state when the user lacks the page permission. */
export function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useSession();
  const { t } = useI18n();
  if (!can(perm)) return <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-sm text-slate-600">{t('c.permissionDenied')}</div>;
  return <>{children}</>;
}
