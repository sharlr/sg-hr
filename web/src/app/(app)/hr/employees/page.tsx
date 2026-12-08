'use client';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Button, PageHeader } from '@/components/ui';
import { ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

export default function Employees() {
  const { t } = useI18n();
  const { can } = useSession();
  const router = useRouter();
  return (
    <Guard perm="employees.view">
      <PageHeader title={t('nav.employees')} crumbs={[{ label: t('nav.g.hr') }, { label: t('nav.employees') }]}
        actions={can('employees.create') && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => router.push('/hr/employees/new')}>{t('p.emp.new')}</Button>} />
      <ResourceView name="employees" title={t('nav.employees')} onOpen={(r) => router.push(`/hr/employees/${r.id}`)} />
    </Guard>
  );
}
