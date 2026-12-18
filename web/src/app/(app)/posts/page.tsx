'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Drawer } from '@/components/ui';
import { ResourceView } from '@/components/resource';
import { TabbedResources } from '@/components/tabbed';

/** Posts with their staffing requirements in the same place, and the full-time equivalents each post needs. */
function Posts() {
  const { t, fmt } = useI18n();
  const { can } = useSession();
  const fte = useFetch<{ weeklyHours: number; posts: { postId: string; hours: number; fte: number }[] }>(can('planning.view') ? 'planning/fte' : null);
  const [sel, setSel] = useState<{ id: string; label: string } | null>(null);
  const of = (id: string) => fte.data?.posts.find((p) => p.postId === id);
  return <>
    <ResourceView name="posts" title={t('nav.posts')} extraActions={(r) => can('planning.view') ? <span className="flex items-center gap-1">
      {of(r.id as string) && <Badge tone="info">{fmt.num(of(r.id as string)!.fte, 2)} {t('p.post.fte')}</Badge>}
      <Button size="sm" variant="ghost" onClick={() => setSel({ id: r.id as string, label: `${r.code} — ${r.name}` })}>{t('p.post.needs')}</Button>
    </span> : null} />
    <Drawer wide open={!!sel} onClose={() => { setSel(null); fte.reload(); }} title={sel ? `${t('p.post.needs')} — ${sel.label}` : ''}>
      {sel && <div className="space-y-3">
        <p className="rounded-md bg-pale/70 p-2 text-xs text-navy">ℹ {t('p.post.help')} {of(sel.id) && <b>{t('p.post.current')} : {fmt.num(of(sel.id)!.hours, 1)} h / {fte.data!.weeklyHours} h = {fmt.num(of(sel.id)!.fte, 2)} {t('p.post.fte')}</b>}</p>
        <ResourceView key={sel.id} name="staffing-requirements" fixed={{ postId: sel.id }} title={t('p.post.needs')} hideFilters />
      </div>}
    </Drawer>
  </>;
}

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="clients.view" titleKey="nav.posts" groupKey="nav.g.ops" tabs={[{ key: 'posts', label: t('nav.posts'), content: <Posts /> }]} />;
}
