'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="settings.view" titleKey="nav.lists" groupKey="nav.g.platform" subtitle={t('p.lists.help')} tabs={[{ key: 'l', label: t('nav.lists'), resource: 'choice-items' }, { key: 'p', label: t('p.lists.positions'), resource: 'positions' }]} />;
}
