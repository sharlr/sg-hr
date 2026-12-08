'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { TabbedResources } from '@/components/tabbed';
import { Button, Card, DataTable, Empty, Field, Input } from '@/components/ui';
import { RefSelect } from '@/components/resource';

function Search() {
  const { t, fmt } = useI18n();
  const [q, setQ] = useState<{ competencyId?: string; minLevel: string; certification: string }>({ minLevel: '1', certification: '' });
  const [rows, setRows] = useState<any[] | null>(null);
  return (
    <Card title={t('c.search')}>
      <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-4">
        <Field label={t('f.competencyId')}><RefSelect resource="competencies" value={q.competencyId} onChange={(v) => setQ({ ...q, competencyId: v ?? undefined })} /></Field>
        <Field label={t('f.level')}><Input type="number" min={1} max={5} value={q.minLevel} onChange={(e) => setQ({ ...q, minLevel: e.target.value })} /></Field>
        <Field label="Certification"><Input value={q.certification} onChange={(e) => setQ({ ...q, certification: e.target.value })} /></Field>
        <div className="flex items-end"><Button variant="primary" onClick={() => api.get('careers/search', q).then(setRows)}>{t('c.search')}</Button></div>
      </div>
      {rows && (!rows.length ? <Empty /> : <DataTable dense rows={rows} cols={[{ key: 'matricule', label: t('f.matricule') }, { key: 'n', label: t('f.name'), render: (r: any) => `${r.lastName} ${r.firstName}` }, { key: 'c', label: t('f.competencyId'), render: (r: any) => r.competencies.map((c: any) => `${c.competency.name} (${c.level})`).join(', ') }, { key: 'x', label: 'Certifications', render: (r: any) => r.certifications.map((c: any) => `${c.name}${c.expiresAt ? ' → ' + fmt.date(c.expiresAt) : ''}`).join(', ') }]} />)}
    </Card>
  );
}
export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="careers.view" titleKey="nav.careers" groupKey="nav.g.hr" tabs={[
    { key: 'search', label: t('c.search'), content: <Search /> },
    { key: 'ec', label: t('f.competencyId'), resource: 'employee-competencies' },
    { key: 'rev', label: t('f.rating'), resource: 'reviews' },
    { key: 'hist', label: t('c.history'), resource: 'employee-history' },
    { key: 'cat', label: 'Catalogue', resource: 'competencies' },
  ]} />;
}
