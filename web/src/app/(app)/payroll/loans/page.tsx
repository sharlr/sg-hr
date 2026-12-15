'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch, todayStr } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Button, Card, DataTable, Drawer, Field, Input, Loading, PageHeader, StatusBadge, useToast } from '@/components/ui';
import { ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t } = useI18n();
  const [sel, setSel] = useState<string | null>(null);
  const [v, setV] = useState(0);
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.loans')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.loans') }]} />
      <p className="mb-3 rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.loan.help')}</p>
      <ResourceView key={v} name="loans" title={t('nav.loans')} onOpen={(r) => setSel(r.id as string)} />
      {sel && <LoanDrawer id={sel} onClose={() => { setSel(null); setV(v + 1); }} />}
    </Guard>
  );
}

function LoanDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const { data: l, reload } = useFetch<any>(`loans/${id}`);
  const [act, setAct] = useState<{ kind: 'status' | 'repay'; status?: string; reason?: string; amount?: number; date?: string } | null>(null);
  const run = async () => {
    try {
      if (act!.kind === 'status') await api.post(`loans/${id}/status`, { status: act!.status, reason: act!.reason });
      else await api.post(`loans/${id}/repay`, { amount: act!.amount, date: act!.date, notes: act!.reason || undefined });
      toast.push(t('c.done')); setAct(null); reload();
    } catch (e) { toast.error(e); }
  };
  const edit = can('payroll.update');
  return (
    <Drawer wide open onClose={onClose} title={l ? `${l.label}${l.reference ? ' — ' + l.reference : ''}` : ''} footer={l && edit && l.status !== 'CLOSED' && <>
      {l.status === 'ACTIVE' && <Button onClick={() => setAct({ kind: 'status', status: 'SUSPENDED' })}>⏸ {t('p.loan.suspend')}</Button>}
      {l.status === 'SUSPENDED' && <Button onClick={() => setAct({ kind: 'status', status: 'ACTIVE' })}>▶ {t('p.loan.resume')}</Button>}
      <Button variant="danger" onClick={() => setAct({ kind: 'status', status: 'CLOSED' })}>■ {t('p.loan.stop')}</Button>
      <Button variant="primary" onClick={() => setAct({ kind: 'repay', amount: l.remaining, date: todayStr() })}>{t('p.loan.early')}</Button>
    </>}>
      {!l ? <Loading /> : <div className="space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {([['f.principal', fmt.money(l.principal)], ['f.installment', fmt.money(l.installment)], ['p.loan.repaid', fmt.money(l.repaid)], ['p.loan.remaining', fmt.money(l.remaining)]] as [string, string][]).map(([k, v]) => <Card key={k}><p className="text-xs text-slate-500">{t(k)}</p><p className="text-lg font-semibold text-navy">{v}</p></Card>)}
        </div>
        <p><StatusBadge value={l.status} /> · {t(`e.${l.kind}`)} · {t('f.rubricCode')} {l.rubricCode} · {t('f.startDate')} {fmt.date(l.startDate)}</p>
        {act && <Card title={act.kind === 'repay' ? t('p.loan.early') : t(`e.${act.status}`)}>
          <div className="space-y-2">
            {act.kind === 'repay' && <div className="grid grid-cols-2 gap-3"><Field label={t('c.amount')} required><Input type="number" value={act.amount ?? ''} onChange={(e) => setAct({ ...act, amount: Number(e.target.value) })} /></Field><Field label={t('f.date')} required><Input type="date" value={act.date} onChange={(e) => setAct({ ...act, date: e.target.value })} /></Field></div>}
            <Field label={t('c.reason')} required={act.kind === 'status'}><Input value={act.reason ?? ''} onChange={(e) => setAct({ ...act, reason: e.target.value })} /></Field>
            {act.status === 'CLOSED' && l.remaining > 0 && <p className="text-xs text-amber-700">⚠ {t('p.loan.stopWarn')}</p>}
            <div className="flex gap-2"><Button size="sm" onClick={() => setAct(null)}>{t('c.cancel')}</Button><Button size="sm" variant="primary" onClick={run}>{t('c.confirm')}</Button></div>
          </div>
        </Card>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('p.loan.schedule')} pad={false}>{!l.schedule.length ? <p className="p-3 text-xs text-slate-500">—</p> : <DataTable dense rows={l.schedule.map((s: any) => ({ ...s, id: s.month }))} cols={[{ key: 'month', label: t('c.period') }, { key: 'amount', label: t('c.amount'), align: 'end', render: (r: any) => fmt.money(r.amount) }, { key: 'balanceAfter', label: t('p.loan.remaining'), align: 'end', render: (r: any) => fmt.money(r.balanceAfter) }]} />}
            {l.status === 'SUSPENDED' && <p className="border-t p-2 text-xs text-amber-700">{t('p.loan.suspendedNote')}</p>}</Card>
          <Card title={t('p.loan.repayments')} pad={false}>{!l.repayments.length ? <p className="p-3 text-xs text-slate-500">—</p> : <DataTable dense rows={l.repayments} cols={[{ key: 'date', label: t('f.date'), render: (r: any) => fmt.date(r.date) }, { key: 'kind', label: t('f.kind'), render: (r: any) => t(`e.${r.kind}`) }, { key: 'amount', label: t('c.amount'), align: 'end', render: (r: any) => fmt.money(r.amount) }, { key: 'notes', label: t('f.notes') }]} />}</Card>
        </div>
        {l.notes && <p className="whitespace-pre-wrap text-xs text-slate-600">{l.notes}</p>}
      </div>}
    </Drawer>
  );
}
