'use client';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Empty, Loading, PageHeader, StatusBadge, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const l = useFetch<any[]>('payroll/declarations');
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.declarations')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.declarations') }]} actions={<><PeriodPicker ctl={pc} />{can('payroll.export') && <Button variant="primary" disabled={!['APPROVED', 'CLOSED'].includes(pc.period?.status)} onClick={async () => { try { await api.post(`payroll/periods/${pc.id}/declarations`); toast.push(t('c.done')); l.reload(); } catch (e) { toast.error(e); } }}>{t('c.generate')} CNSS + ITS</Button>}</>} />
      <p className="mb-3 rounded border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-700">Formats officiels (CNSS / administration fiscale) à confirmer avant toute télédéclaration.</p>
      <Card pad={false}>{l.loading ? <Loading /> : !l.data?.length ? <Empty /> : <DataTable rows={l.data} cols={[
        { key: 'p', label: t('c.period'), render: (r: any) => r.period.code }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'employeeCount', label: t('nav.employees'), align: 'end' },
        { key: 'totalBase', label: 'Base', align: 'end', render: (r: any) => fmt.money(r.totalBase) }, { key: 'totalAmount', label: t('c.amount'), align: 'end', render: (r: any) => fmt.money(r.totalAmount) },
        { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'createdAt', label: t('f.createdAt'), render: (r: any) => fmt.dateTime(r.createdAt) },
        { key: 'd', label: '', render: (r: any) => can('payroll.export') && <Button size="sm" variant="ghost" onClick={() => api.download(`payroll/declarations/${r.id}/file`)}>Excel</Button> },
      ]} />}</Card>
    </Guard>
  );
}
