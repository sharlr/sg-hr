'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Locale, useI18n } from '@/lib/i18n';
import { Button, Field, Input } from '@/components/ui';

const DEMO = [['admin@demo.s3', 'SUPER_ADMIN'], ['rh@demo.s3', 'HR_MANAGER'], ['planning@demo.s3', 'PLANNER'], ['controleur@demo.s3', 'CONTROLLER'], ['paie@demo.s3', 'PAYROLL_MANAGER'], ['recrutement@demo.s3', 'RECRUITER'], ['audit@demo.s3', 'AUDITOR']];

export default function LoginPage() {
  const { t, locale, setLocale } = useI18n();
  const [form, setForm] = useState({ tenant: 'DEMO', email: 'admin@demo.s3', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [brand, setBrand] = useState<{ vendorName: string; version: string } | null>(null);
  // https://host/<tenant> (rewritten to this page by middleware): organisation comes from the URL and is locked
  const [fixedTenant, setFixedTenant] = useState('');
  useEffect(() => {
    fetch('/api/auth/branding').then((r) => r.json()).then(setBrand).catch(() => undefined);
    const seg = location.pathname.split('/')[1] || '';
    if (seg && seg !== 'login') { const code = seg.toUpperCase(); setFixedTenant(code); setForm((f) => ({ ...f, tenant: code, email: code === 'DEMO' ? f.email : '' })); }
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(form) });
    setBusy(false);
    if (!r.ok) { const d = await r.json().catch(() => ({})); setErr(d.error === 'TOO_MANY_ATTEMPTS' ? d.message : t('auth.invalid')); return; }
    const d = await r.json();
    if (fixedTenant) localStorage.setItem('s3_tenant', fixedTenant.toLowerCase()); else localStorage.removeItem('s3_tenant');
    if (d.user?.locale && d.user.locale !== locale) setLocale(d.user.locale);
    const next = new URLSearchParams(location.search).get('next');
    location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
  };
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-1/2 flex-col justify-between bg-navy p-10 text-white lg:flex">
        <div className="flex items-center gap-2"><ShieldCheck className="h-8 w-8 text-teal-100" /><div className="leading-tight"><span className="block text-lg font-bold">{t('app.name')}</span>{brand && <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-100">{brand.vendorName} · v{brand.version}</span>}</div></div>
        <div><h1 className="text-3xl font-semibold leading-tight">{t('app.tagline')}</h1><p className="mt-3 max-w-md text-sm text-slate-300">ERP multi-sociétés · multi-établissements · {t('c.syntheticNote')}</p></div>
        <p className="text-xs text-slate-400">{t('auth.secure')}</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div className="flex items-center justify-between"><h2 className="text-xl font-semibold text-navy">{t('auth.title')}</h2>
            <select aria-label={t('shell.language')} value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"><option value="fr">FR</option><option value="en">EN</option><option value="ar">AR</option></select></div>
          <Field label={t('auth.tenant')} required><Input value={form.tenant} readOnly={!!fixedTenant} className={fixedTenant ? 'bg-slate-100' : undefined} onChange={(e) => setForm({ ...form, tenant: e.target.value.toUpperCase() })} autoComplete="organization" /></Field>
          <Field label={t('auth.email')} required><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="username" /></Field>
          <Field label={t('auth.password')} required><Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" /></Field>
          {err && <p role="alert" className="rounded bg-crit-50 px-3 py-2 text-sm text-crit-700">{err}</p>}
          <Button variant="primary" type="submit" loading={busy} className="w-full">{t('auth.submit')}</Button>
          {(!fixedTenant || fixedTenant === 'DEMO') && <div className="rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-600">
            <p className="mb-1 font-semibold text-navy">{t('auth.demoAccounts')}</p>
            <div className="grid grid-cols-1 gap-0.5">{DEMO.map(([e, r]) => <button type="button" key={e} className="text-start hover:text-teal-700" onClick={() => setForm({ ...form, tenant: 'DEMO', email: e })}><span className="font-mono">{e}</span> — {r}</button>)}</div>
          </div>}
        </form>
      </div>
    </div>
  );
}
