'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { todayStr } from '@/lib/hooks';
import { Button, Card, PageHeader, useToast } from '@/components/ui';
import { EmployeeForm, Emp } from '@/components/employee-form';
import { Guard } from '@/components/shell';

export default function NewEmployee() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState<Emp>({ hireDate: todayStr() });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dups, setDups] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (confirmDuplicate = false) => {
    setBusy(true); setErrors({});
    try {
      const r = await api.post<{ id: string; matricule: string }>('employees', { ...v, confirmDuplicate });
      toast.push(`${t('c.saved')} — ${r.matricule}`);
      router.push(`/hr/employees/${r.id}`);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'DUPLICATE_IDENTITY') setDups(err.details as any[]);
      else if (Array.isArray(err.details)) setErrors(Object.fromEntries((err.details as any[]).map((d) => [d.path, d.message])));
      toast.error(e);
    } finally { setBusy(false); }
  };
  const { confirmDuplicate: _c, ...body } = v;
  void body;
  return (
    <Guard perm="employees.create">
      <PageHeader title={t('p.emp.new')} crumbs={[{ label: t('nav.employees'), href: '/hr/employees' }, { label: t('p.emp.new') }]} />
      <Card>
        <EmployeeForm value={v} onChange={setV} errors={errors} mode="create" />
        {dups && (
          <div role="alert" className="mt-4 rounded-md border border-amber-100 bg-amber-50 p-3 text-sm text-amber-700">
            <p className="font-semibold">{t('p.emp.dup')}</p>
            <ul className="my-1 list-disc ps-5">{dups.map((d) => <li key={d.id}><a className="underline" href={`/hr/employees/${d.id}`}>{d.matricule} — {d.lastName} {d.firstName}</a></li>)}</ul>
            <Button size="sm" onClick={() => save(true)}>{t('p.emp.dupConfirm')}</Button>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2"><Button onClick={() => router.back()}>{t('c.cancel')}</Button><Button variant="primary" loading={busy} onClick={() => save(false)}>{t('c.create')}</Button></div>
      </Card>
    </Guard>
  );
}
