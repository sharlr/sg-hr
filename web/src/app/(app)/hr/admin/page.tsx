'use client';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { TabbedResources } from '@/components/tabbed';
import { ResourceView } from '@/components/resource';
import { Button, useToast } from '@/components/ui';

function Requests() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  return <ResourceView name="hr-requests" title={`${t('e.ATTESTATION')} / ${t('e.CERTIFICATE_EMPLOYMENT')}`} extraActions={(r, reload) => r.status === 'REQUESTED' && can('hradmin.update') ? (
    <Button size="sm" variant="teal" onClick={async () => {
      try {
        await api.download(`employees/${r.employeeId}/certificate?kind=${r.type === 'CERTIFICATE_EMPLOYMENT' ? 'exit' : 'work'}`);
        await api.patch(`r/hr-requests/${r.id}`, { status: 'ISSUED' });
        toast.push(t('c.done')); reload();
      } catch (e) { toast.error(e); }
    }}>{t('e.ISSUED')}</Button>) : null} />;
}

export default function Page() {
  const { t } = useI18n();
  return <TabbedResources perm="hradmin.view" titleKey="nav.hrAdmin" groupKey="nav.g.hr" tabs={[
    { key: 'req', label: t('e.ATTESTATION'), content: <Requests /> },
    { key: 'disc', label: t('e.SUSPENSION'), resource: 'disciplinary' },
    { key: 'hist', label: `${t('e.TRANSFER')} / ${t('c.history')}`, resource: 'employee-history' },
    { key: 'onb', label: t('tab.onboarding'), resource: 'onboarding-tasks' },
  ]} />;
}
