'use client';
import { useI18n } from '@/lib/i18n';
import { useFetch } from '@/lib/hooks';
import { Badge, Card, DataTable, Empty, Loading, PageHeader } from '@/components/ui';
import { Guard } from '@/components/shell';

export default function Page() {
  const { t, fmt } = useI18n();
  const live = useFetch<any[]>('gps/live');
  const sites = useFetch<any[]>('gps/sites');
  const pts = [...(sites.data ?? []).map((s) => ({ lat: s.latitude, lng: s.longitude })), ...(live.data ?? []).map((p) => ({ lat: p.lat, lng: p.lng }))];
  const minLat = Math.min(...pts.map((p) => p.lat)), maxLat = Math.max(...pts.map((p) => p.lat)), minLng = Math.min(...pts.map((p) => p.lng)), maxLng = Math.max(...pts.map((p) => p.lng));
  const X = (lng: number) => 20 + ((lng - minLng) / (maxLng - minLng || 1)) * 760, Y = (lat: number) => 380 - ((lat - minLat) / (maxLat - minLat || 1)) * 360;
  return (
    <Guard perm="gps.view">
      <PageHeader title={t('nav.gps')} subtitle="Extension produit — localisation uniquement pendant la vacation, avec consentement, géorepérage PostGIS" crumbs={[{ label: t('nav.g.field') }, { label: t('nav.gps') }]} />
      {live.loading || sites.loading ? <Loading /> : <div className="grid gap-4 xl:grid-cols-5">
        <Card title="Carte schématique / Schematic map" className="xl:col-span-3"><svg viewBox="0 0 800 400" className="w-full rounded bg-pale" role="img" aria-label="map">
          {(sites.data ?? []).map((s) => <g key={s.id}><circle cx={X(s.latitude)} cy={0} r={0} /><rect x={X(s.longitude) - 4} y={Y(s.latitude) - 4} width={8} height={8} fill="#142B4A" opacity={0.5}><title>{s.code} {s.name}</title></rect></g>)}
          {(live.data ?? []).map((p) => <circle key={p.employeeId} cx={X(p.lng)} cy={Y(p.lat)} r={6} fill={p.insideGeofence ? '#21866C' : '#B83A3A'} stroke="#fff" strokeWidth={2}><title>{p.matricule} {p.lastName} — {p.distanceM} m</title></circle>)}
        </svg><p className="mt-2 text-xs text-slate-500">■ site · <span className="text-teal-700">●</span> dans la zone · <span className="text-crit-600">●</span> hors zone</p></Card>
        <Card title={`${live.data?.length ?? 0} agents`} pad={false} className="xl:col-span-2">{!live.data?.length ? <Empty /> : <DataTable dense rows={live.data} cols={[{ key: 'm', label: t('c.employee'), render: (r: any) => `${r.matricule} ${r.lastName}` }, { key: 's', label: t('f.siteId'), render: (r: any) => r.siteCode }, { key: 'd', label: 'Distance', align: 'end', render: (r: any) => `${fmt.num(r.distanceM)} m` }, { key: 'g', label: 'Zone', render: (r: any) => r.insideGeofence ? <Badge tone="ok">OK</Badge> : <Badge tone="crit">✗</Badge> }, { key: 'at', label: t('c.time'), render: (r: any) => fmt.time(r.at) }]} />}</Card>
      </div>}
    </Guard>
  );
}
