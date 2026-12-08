'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="incidents.view" titleKey="nav.incidents" groupKey="nav.g.field" tabs={[{ key: 'incidents', label: t('nav.incidents'), resource: 'incidents' }]} />;
}
