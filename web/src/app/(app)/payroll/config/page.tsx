'use client';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { TabbedResources } from '@/components/tabbed';
import { ResourceView } from '@/components/resource';
import { useState } from 'react';
import { Card, Select, useToast } from '@/components/ui';

function Its() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const m = useFetch<{ method: string }>('payroll/config/its-method');
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-navy">{t('p.its.method')}</span>
          <Select aria-label={t('p.its.method')} className="max-w-md" disabled={!can('payrollconfig.update')} value={m.data?.method ?? 'PROGRESSIVE'}
            options={['SLAB_AMOUNT', 'PROGRESSIVE'].map((x) => ({ value: x, label: t(`p.its.${x}`) }))}
            onChange={async (e) => { try { await api.put('payroll/config/its-method', { method: e.target.value }); toast.push(t('c.saved')); m.reload(); } catch (err) { toast.error(err); } }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {m.data?.method === 'SLAB_AMOUNT'
            ? 'Impôt = montant fixe de la tranche où se situe la base imposable (+ taux optionnel × excédent au-delà de la borne inférieure). Mettre le taux à 0 % pour un montant purement forfaitaire.'
            : 'Chaque taux (%) s’applique uniquement à la part de la base comprise dans la tranche. Le montant fixe est ignoré dans cette méthode.'}
        </p>
      </Card>
      <ResourceView name="tax-brackets" title="ITS" />
    </div>
  );
}

function Templates() {
  const { t } = useI18n();
  const [sel, setSel] = useState<{ id: string; label: string } | null>(null);
  return (
    <div className="space-y-3">
      <p className="rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.tpl.help')}</p>
      <ResourceView name="payroll-templates" title={t('p.tpl.title')} onOpen={(r) => setSel({ id: r.id as string, label: `${r.code} — ${r.name}` })} />
      {sel ? <ResourceView key={sel.id} name="payroll-template-lines" fixed={{ templateId: sel.id }} title={`${t('p.tpl.lines')} : ${sel.label}`} hideFilters /> : <p className="text-xs text-slate-500">{t('p.tpl.pick')}</p>}
    </div>
  );
}

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="payrollconfig.view" titleKey="nav.payrollConfig" groupKey="nav.g.payroll" subtitle={t('p.pay.placeholder')} tabs={[
    { key: 'rubrics', label: t('f.rubricCode'), resource: 'rubrics' },
    { key: 'params', label: t('f.parameterCode'), resource: 'payroll-parameters' },
    { key: 'tpl', label: t('p.tpl.title'), content: <Templates /> },
    { key: 'bases', label: t('p.tpl.bases'), content: <div className="space-y-3"><p className="rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {t('p.tpl.basesHelp')}</p><ResourceView name="payroll-bases" title={t('p.tpl.bases')} /></div> },
    { key: 'tax', label: 'ITS', content: <Its /> },
    { key: 'fixed', label: t('e.FIXED'), resource: 'fixed-elements' },
    { key: 'abs', label: t('tab.absences'), resource: 'absence-types' },
    { key: 'ct', label: t('f.contractTypeId'), resource: 'contract-types' },
  ]} />;
}
