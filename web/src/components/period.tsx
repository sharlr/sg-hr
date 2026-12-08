'use client';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Select, StatusBadge, useToast } from './ui';

export function usePeriod() {
  const periods = useFetch<any[]>('payroll/periods');
  const [id, setId] = useState('');
  useEffect(() => {
    if (!id && periods.data?.length) {
      const saved = typeof window !== 'undefined' ? sessionStorage.getItem('s3_period') : null;
      setId(saved && periods.data.some((p) => p.id === saved) ? saved : (periods.data.find((p) => p.status !== 'CLOSED') ?? periods.data[0]).id);
    }
  }, [periods.data, id]);
  const select = (v: string) => { setId(v); sessionStorage.setItem('s3_period', v); };
  return { periods, id, setId: select, period: periods.data?.find((p) => p.id === id) };
}

export function PeriodPicker({ ctl }: { ctl: ReturnType<typeof usePeriod> }) {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  return (
    <div className="flex items-center gap-2">
      <Select aria-label={t('c.period')} value={ctl.id} onChange={(e) => ctl.setId(e.target.value)} options={(ctl.periods.data ?? []).map((p) => ({ value: p.id, label: `${p.code} — ${t(`e.${p.status}`)}` }))} className="w-48" />
      {ctl.period && <StatusBadge value={ctl.period.status} />}
      {ctl.period?.status === 'CLOSED' && <Badge tone="info">🔒</Badge>}
      {can('payroll.create') && <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={async () => { const code = prompt('YYYY-MM'); if (!code) return; try { const p = await api.post('payroll/periods', { code }); ctl.periods.reload(); ctl.setId(p.id); } catch (e) { toast.error(e); } }}>{t('p.pay.newPeriod')}</Button>}
    </div>
  );
}
