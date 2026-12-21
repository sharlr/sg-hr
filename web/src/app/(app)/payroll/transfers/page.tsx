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
  const l = useFetch<any[]>('payroll/bank-transfers');
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.transfers')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.transfers') }]} actions={<><PeriodPicker ctl={pc} />{can('payroll.export') && <Button variant="primary" disabled={!['APPROVED', 'CLOSED'].includes(pc.period?.status)} onClick={async () => { try { const r = await api.post(`payroll/periods/${pc.id}/bank-transfer`); toast.push(`${r.reference}: ${r.count} — ${fmt.money(r.total)}${r.missingBankAccount.length ? ` ⚠ sans RIB: ${r.missingBankAccount.join(', ')}` : ''}${r.otherMethods ? ` · ${r.otherMethods} ${t('p.pay.otherMethods')}` : ''}`, r.missingBankAccount.length ? 'warn' : 'ok'); l.reload(); } catch (e) { toast.error(e); } }}>{t('c.generate')}</Button>}</>} />
      <p className="mb-3 rounded border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-700">Format CSV générique — le format bancaire définitif doit être confirmé avec la banque avant usage en production.</p>
      <Card pad={false}>{l.loading ? <Loading /> : !l.data?.length ? <Empty /> : <DataTable rows={l.data} cols={[
        { key: 'reference', label: t('f.reference') }, { key: 'p', label: t('c.period'), render: (r: any) => r.period.code }, { key: 'count', label: t('c.count'), align: 'end' },
        { key: 'totalAmount', label: t('c.total'), align: 'end', render: (r: any) => fmt.money(r.totalAmount) }, { key: 'format', label: 'Format' }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> },
        { key: 'createdAt', label: t('f.createdAt'), render: (r: any) => `${fmt.dateTime(r.createdAt)} · ${r.createdBy}` }, { key: 'd', label: '', render: (r: any) => can('payroll.export') && <Button size="sm" variant="ghost" onClick={() => api.download(`payroll/bank-transfers/${r.id}/file`)}>{t('c.download')}</Button> },
      ]} />}</Card>
    </Guard>
  );
}
