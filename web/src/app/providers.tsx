'use client';
import { useEffect } from 'react';
import { I18nProvider, Locale } from '@/lib/i18n';
import { ToastProvider } from '@/components/ui';
import { CompanyProvider, ThemeProvider } from '@/lib/theme';

export function Providers({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  useEffect(() => {
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, []);
  return <I18nProvider initial={locale}><ThemeProvider><CompanyProvider><ToastProvider>{children}</ToastProvider></CompanyProvider></ThemeProvider></I18nProvider>;
}
