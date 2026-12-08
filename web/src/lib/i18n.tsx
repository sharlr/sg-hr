'use client';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { T } from './dict';

export type Locale = 'fr' | 'en' | 'ar';
const IDX: Record<Locale, number> = { fr: 0, en: 1, ar: 2 };
const TZ = 'Africa/Djibouti';

function humanize(key: string) {
  const k = key.replace(/^(f|e|c|nav|p|k)\./, '');
  return k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

interface Ctx { locale: Locale; dir: 'ltr' | 'rtl'; t: (key: string, vars?: Record<string, string | number>) => string; setLocale: (l: Locale) => void; fmt: Fmt }
interface Fmt { date: (v?: string | null) => string; dateTime: (v?: string | null) => string; time: (v?: string | null) => string; num: (v?: number | null, d?: number) => string; money: (v?: number | null) => string; pct: (v?: number | null) => string }

const I18nCtx = createContext<Ctx | null>(null);

export function I18nProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, setLoc] = useState<Locale>(initial);
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);
  const setLocale = useCallback((l: Locale) => {
    document.cookie = `s3_locale=${l}; path=/; max-age=31536000; samesite=lax`;
    setLoc(l);
    fetch('/api/auth/locale', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: l }) }).catch(() => undefined);
  }, []);
  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    const row = T[key];
    let s = row ? row[IDX[locale]] || row[0] : key.startsWith('e.') ? key.slice(2) : humanize(key);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  }, [locale]);
  const fmt = useMemo<Fmt>(() => {
    const loc = locale === 'ar' ? 'ar-DJ' : locale === 'en' ? 'en-GB' : 'fr-FR';
    const nf = (d = 0) => new Intl.NumberFormat(loc, { maximumFractionDigits: d, minimumFractionDigits: 0 });
    const parseD = (v: string) => (v.length === 10 ? new Date(v + 'T12:00:00Z') : new Date(v));
    return {
      date: (v) => (v ? new Intl.DateTimeFormat(loc, { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(parseD(v)) : '—'),
      dateTime: (v) => (v ? new Intl.DateTimeFormat(loc, { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(v)) : '—'),
      time: (v) => (v ? (v.length <= 5 ? v : new Intl.DateTimeFormat(loc, { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(v))) : '—'),
      num: (v, d = 0) => (v === null || v === undefined || isNaN(Number(v)) ? '—' : nf(d).format(Number(v))),
      money: (v) => (v === null || v === undefined ? '—' : new Intl.NumberFormat(loc, { style: 'currency', currency: 'DJF', maximumFractionDigits: 0 }).format(Number(v))),
      pct: (v) => (v === null || v === undefined ? '—' : `${nf(1).format(Number(v))} %`),
    };
  }, [locale]);
  return <I18nCtx.Provider value={{ locale, dir, t, setLocale, fmt }}>{children}</I18nCtx.Provider>;
}

export function useI18n() {
  const c = useContext(I18nCtx);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}
