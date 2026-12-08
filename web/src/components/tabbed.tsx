'use client';
import { ReactNode, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { PageHeader, Tabs } from './ui';
import { ResourceView } from './resource';
import { Guard } from './shell';

/** A screen made of tabs, each tab either a generic resource list or custom content. */
export function TabbedResources({ perm, titleKey, groupKey, subtitle, tabs, actions }: { perm: string; titleKey: string; groupKey: string; subtitle?: string; actions?: ReactNode; tabs: { key: string; label: string; resource?: string; content?: ReactNode }[] }) {
  const { t } = useI18n();
  const [tab, setTab] = useState(tabs[0].key);
  const cur = tabs.find((x) => x.key === tab)!;
  return (
    <Guard perm={perm}>
      <PageHeader title={t(titleKey)} subtitle={subtitle} crumbs={[{ label: t(groupKey) }, { label: t(titleKey) }]} actions={actions} />
      {tabs.length > 1 && <Tabs tabs={tabs.map((x) => ({ key: x.key, label: x.label }))} active={tab} onChange={setTab} />}
      {cur.content ?? <ResourceView key={cur.resource} name={cur.resource!} title={cur.label} />}
    </Guard>
  );
}
