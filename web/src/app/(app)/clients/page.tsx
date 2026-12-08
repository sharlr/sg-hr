'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="clients.view" titleKey="nav.clients" groupKey="nav.g.ops" tabs={[{ key: 'clients', label: t('nav.clients'), resource: 'clients' }]} />;
}
