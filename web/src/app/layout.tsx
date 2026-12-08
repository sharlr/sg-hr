import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'Super Gestion - HR',
  description: 'ERP — RH, planification, contrôle de présence, paie et reporting',
  manifest: '/manifest.json',
  icons: { icon: '/icon.svg' },
  applicationName: 'Super Gestion - HR',
};
export const viewport: Viewport = { themeColor: '#142B4A', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = (await cookies()).get('s3_locale')?.value;
  const locale = c === 'en' || c === 'ar' ? c : 'fr';
  return (
    <html lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <body><Providers locale={locale}>{children}</Providers></body>
    </html>
  );
}
