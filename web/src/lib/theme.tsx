'use client';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';

export type Mode = 'light' | 'dark' | 'auto';
export const SIDEBARS: Record<string, { label: string; bg: string; swatch: string }> = {
  navy: { label: 'Navy', bg: '#142B4A', swatch: '#142B4A' },
  gold: { label: 'Gold', bg: 'linear-gradient(180deg,#C9A23A 0%,#A8862B 45%,#7E6218 100%)', swatch: 'linear-gradient(90deg,#8A6A1C,#D4AF37,#8A6A1C)' },
  gradient: { label: 'Gradient', bg: 'linear-gradient(180deg,#6D7CF0 0%,#8B7BEA 50%,#A08BE8 100%)', swatch: 'linear-gradient(90deg,#7F8CF5,#A78BFA)' },
  blue: { label: 'Blue', bg: '#1E3A8A', swatch: '#1E3A8A' },
  purple: { label: 'Purple', bg: '#581C87', swatch: '#581C87' },
  green: { label: 'Green', bg: '#14532D', swatch: '#14532D' },
  teal: { label: 'Teal', bg: '#115E59', swatch: '#115E59' },
  burgundy: { label: 'Burgundy', bg: '#7F1D1D', swatch: '#7F1D1D' },
  sunset: { label: 'Sunset', bg: 'linear-gradient(180deg,#F97316 0%,#DC2626 100%)', swatch: 'linear-gradient(90deg,#F97316,#DC2626)' },
  ocean: { label: 'Ocean', bg: 'linear-gradient(180deg,#0EA5E9 0%,#1E40AF 100%)', swatch: 'linear-gradient(90deg,#0EA5E9,#1E40AF)' },
};

interface Ctx { mode: Mode; setMode: (m: Mode) => void; sidebar: string; setSidebar: (s: string) => void; dark: boolean }
const ThemeCtx = createContext<Ctx>({ mode: 'light', setMode: () => undefined, sidebar: 'navy', setSidebar: () => undefined, dark: false });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeS] = useState<Mode>('light');
  const [sidebar, setSidebarS] = useState('navy');
  const [sysDark, setSysDark] = useState(false);
  useEffect(() => {
    setModeS((localStorage.getItem('s3_theme') as Mode) || 'light');
    setSidebarS(localStorage.getItem('s3_sidebar') || 'navy');
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSysDark(mq.matches);
    const h = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  const dark = mode === 'dark' || (mode === 'auto' && sysDark);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  const setMode = (m: Mode) => { localStorage.setItem('s3_theme', m); setModeS(m); };
  const setSidebar = (s: string) => { localStorage.setItem('s3_sidebar', s); setSidebarS(s); };
  return <ThemeCtx.Provider value={{ mode, setMode, sidebar, setSidebar, dark }}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);

/** Selected company context ("Switch company"); '' = all companies of the tenant. */
interface CompanyCtx { companyId: string; companyName: string; setCompany: (id: string, name: string) => void }
const CoCtx = createContext<CompanyCtx>({ companyId: '', companyName: '', setCompany: () => undefined });
export function CompanyProvider({ children }: { children: ReactNode }) {
  const [c, setC] = useState({ companyId: '', companyName: '' });
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem('s3_company') || '{}'); if (s.companyId) setC(s); } catch { /* ignore */ } }, []);
  const setCompany = (companyId: string, companyName: string) => { localStorage.setItem('s3_company', JSON.stringify({ companyId, companyName })); setC({ companyId, companyName }); };
  return <CoCtx.Provider value={{ ...c, setCompany }}>{children}</CoCtx.Provider>;
}
export const useCompany = () => useContext(CoCtx);
