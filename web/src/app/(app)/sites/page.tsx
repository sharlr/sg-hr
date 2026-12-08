'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="clients.view" titleKey="nav.sites" groupKey="nav.g.ops" tabs={[
    { key: 'sites', label: t('f.siteId'), resource: 'sites' },
    { key: 'companies', label: t('f.companyId'), resource: 'companies' },
    { key: 'est', label: t('f.establishmentId'), resource: 'establishments' },
    { key: 'dep', label: t('f.departmentId'), resource: 'departments' },
    { key: 'pos', label: t('f.positionId'), resource: 'positions' },
    { key: 'cat', label: t('f.categoryId'), resource: 'categories' },
  ]} />;
}
