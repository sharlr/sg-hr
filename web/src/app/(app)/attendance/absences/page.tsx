'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { addDaysStr, todayStr, useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Empty, ErrorState, Field, Input, Loading, PageHeader, Pager, Select, StatusBadge } from '@/components/ui';
import { ManualAbsence } from '@/components/manual-absence';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const [f, setF] = useState({ from: addDaysStr(todayStr(), -30), to: todayStr(), status: '', source: '', page: 1 });
  const { data, loading, error, reload } = useFetch<any>('absences', f);
  const [manual, setManual] = useState(false);
  return (
    <Guard perm="qualification.view">
      <PageHeader title={t('nav.absences')} crumbs={[{ label: t('nav.g.control') }, { label: t('nav.absences') }]} actions={can('qualification.create') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setManual(true)}>{t('p.q.manual')}</Button>} />
      <Card className="mb-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label={t('c.from')}><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, page: 1 })} /></Field>
        <Field label={t('c.to')}><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value, page: 1 })} /></Field>
        <Field label={t('f.status')}><Select value={f.status} placeholder={t('c.all')} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} options={['OBSERVED', 'APPROVED', 'REJECTED'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
        <Field label={t('f.source')}><Select value={f.source} placeholder={t('c.all')} onChange={(e) => setF({ ...f, source: e.target.value, page: 1 })} options={['CONTROLLER', 'HR_MANUAL', 'LEAVE', 'DEVICE'].map((s) => ({ value: s, label: t(`e.${s}`) }))} /></Field>
      </div></Card>
      <Card pad={false}>{loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.data.length ? <Empty /> : <>
        <DataTable rows={data.data} cols={[
          { key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName} ${r.employee.firstName}` },
          { key: 'd', label: t('f.date'), render: (r: any) => r.endDate !== r.date ? `${fmt.date(r.date)} → ${fmt.date(r.endDate)}` : fmt.date(r.date) },
          { key: 'sh', label: t('p.att.planned'), render: (r: any) => r.shift ? <span className="text-xs">{r.assignment?.post?.code} {r.shift} {r.assignment?.status === 'CANCELLED' ? '' : <Badge tone="info">✓ inchangé</Badge>}</span> : <span className="text-xs text-slate-400">{t('c.none')}</span> },
          { key: 'h', label: t('f.hours'), align: 'end', render: (r: any) => fmt.num(r.hours, 2) },
          { key: 'src', label: t('f.source'), render: (r: any) => t(`e.${r.source}`) }, { key: 'ty', label: t('f.type'), render: (r: any) => r.absenceType?.name ?? '—' },
          { key: 'rep', label: t('p.att.replacement'), render: (r: any) => r.replacements.length ? r.replacements.map((x: any) => <span key={x.id} className="block text-xs">↳ {x.replacementEmployee.matricule} {x.replacementEmployee.lastName} <StatusBadge value={x.status} /></span>) : '—' },
          { key: 'j', label: t('f.justified'), render: (r: any) => r.justified === null ? '—' : r.justified ? '✓' : '✗' }, { key: 'p', label: t('f.paid'), render: (r: any) => r.paid === null ? '—' : r.paid ? '✓' : '✗' },
          { key: 's', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }, { key: 'tx', label: t('nav.g.payroll'), render: (r: any) => r.transmittedAt ? <Badge tone="ok">→ {fmt.date(r.transmittedAt)}</Badge> : '—' },
        ]} />
        <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setF({ ...f, page: p })} />
      </>}</Card>
      <ManualAbsence open={manual} onClose={() => setManual(false)} onDone={reload} />
    </Guard>
  );
}
