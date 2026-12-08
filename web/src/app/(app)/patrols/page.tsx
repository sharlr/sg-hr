'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="patrols.view" titleKey="nav.patrols" groupKey="nav.g.field" tabs={[{ key: 'p', label: t('nav.patrols'), resource: 'patrols' }, { key: 'r', label: t('f.startedAt'), resource: 'patrol-rounds' }]} />;
}
