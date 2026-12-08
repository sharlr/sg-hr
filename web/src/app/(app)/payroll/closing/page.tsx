'use client';
import { CheckCircle2, Circle, Lock, Unlock } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Empty, Loading, PageHeader, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/period';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const pc = usePeriod();
  const s = useFetch<any>(pc.id ? `payroll/periods/${pc.id}/summary` : null);
  const refresh = () => { s.reload(); pc.periods.reload(); };
  const p = s.data?.period;
  return (
    <Guard perm="payroll.view">
      <PageHeader title={t('nav.closing')} crumbs={[{ label: t('nav.g.payroll') }, { label: t('nav.closing') }]} actions={<PeriodPicker ctl={pc} />} />
      {!s.data ? <Loading /> : <div className="grid gap-4 xl:grid-cols-3">
        <Card title={t('p.pay.steps')} className="xl:col-span-2">
          <ol className="space-y-3">{s.data.steps.map((st: any, i: number) => (
            <li key={st.step} className="flex items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
              <div className="flex items-center gap-3">{st.done ? <CheckCircle2 className="h-5 w-5 text-teal-600" /> : <Circle className="h-5 w-5 text-slate-300" />}<div><p className="font-medium text-navy">{i + 1}. {t(`e.${st.step}`)}</p>{st.event && <p className="text-xs text-slate-500">{st.event.by} — {fmt.dateTime(st.event.at)}{st.event.reason ? ` — ${st.event.reason}` : ''}</p>}</div></div>
              {!st.done && can('payroll.validate') && p?.status === 'CALCULATED' && <Button size="sm" variant="teal" onClick={async () => { const comment = prompt(t('c.comment')) ?? undefined; try { await api.post(`payroll/periods/${pc.id}/approve`, { step: st.step, comment }); toast.push(t('c.done')); refresh(); } catch (e) { toast.error(e); } }}>{t('c.approve')}</Button>}
            </li>))}</ol>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
            {p?.status === 'APPROVED' && can('payroll.close') && <Button variant="primary" icon={<Lock className="h-4 w-4" />} onClick={async () => { if (!confirm(t('p.pay.lock') + ' ?')) return; try { await api.post(`payroll/periods/${pc.id}/close`); toast.push(t('c.done')); refresh(); } catch (e) { toast.error(e); } }}>{t('p.pay.lock')}</Button>}
            {['CLOSED', 'APPROVED'].includes(p?.status) && can('payroll.reopen') && <Button variant="danger" icon={<Unlock className="h-4 w-4" />} onClick={async () => { const reason = prompt(`${t('p.pay.reopen')} — ${t('c.reason')} (min. 10)`); if (!reason) return; try { await api.post(`payroll/periods/${pc.id}/reopen`, { reason }); toast.push(t('c.done'), 'warn'); refresh(); } catch (e) { toast.error(e); } }}>{t('p.pay.reopen')}</Button>}
            {p?.status === 'CLOSED' && <Badge tone="info">🔒 {t('p.pay.locked')}</Badge>}
            {p?.status === 'REOPENED' && <Badge tone="warn">{t('e.REOPENED')} — {t('c.calculate')} → {t('c.approve')}</Badge>}
          </div>
        </Card>
        <Card title={t('c.history')} pad={false}>{!s.data.events.length ? <Empty /> : <DataTable dense rows={[...s.data.events].reverse()} cols={[{ key: 'at', label: t('f.at'), render: (r: any) => fmt.dateTime(r.at) }, { key: 'action', label: t('f.action'), render: (r: any) => `${t(`e.${r.action}`)}${r.step ? ' · ' + t(`e.${r.step}`) : ''}` }, { key: 'by', label: t('f.by') }, { key: 'reason', label: t('c.reason') }]} />}</Card>
      </div>}
    </Guard>
  );
}
