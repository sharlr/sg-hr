'use client';
import { useI18n } from '@/lib/i18n';
import { TabbedResources } from '@/components/tabbed';
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="clients.view" titleKey="nav.posts" groupKey="nav.g.ops" tabs={[{ key: 'posts', label: t('nav.posts'), resource: 'posts' }]} />;
}
