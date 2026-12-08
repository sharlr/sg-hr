'use client';
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';

export interface Me {
  branding: { vendorName: string; tenantName: string; version: string };
  user: { id: string; name: string; email: string; locale: string; roles: string[]; permissions: string[]; employeeId?: string | null };
  tenant: { code: string; name: string; isDemo: boolean; features: string[] };
}
interface SessionCtx { me: Me | null; loading: boolean; can: (p: string) => boolean; reload: () => void }
const Ctx = createContext<SessionCtx>({ me: null, loading: true, can: () => false, reload: () => undefined });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    api.get<Me>('auth/me').then(setMe).catch(() => setMe(null)).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  const can = useCallback((p: string) => {
    if (!me) return false;
    const ps = me.user.permissions;
    return ps.includes('*') || ps.includes(p) || ps.includes(`${p.split('.')[0]}.*`);
  }, [me]);
  return <Ctx.Provider value={{ me, loading, can, reload: load }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
