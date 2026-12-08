'use client';
import { useEffect, useRef } from 'react';
import type { Map as LMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useI18n } from '@/lib/i18n';
import { useFetch } from '@/lib/hooks';
import { Badge, Card, DataTable, Empty, Loading, PageHeader } from '@/components/ui';
import { Guard } from '@/components/shell';

/** Djibouti city, used when there is nothing to show yet. */
const DJIBOUTI: [number, number] = [11.588, 43.145];

/** OpenStreetMap map: sites with their geofence circle, agents green (inside) / red (outside). */
function GpsMap({ sites, live }: { sites: any[]; live: any[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !el.current) return;
      map.current?.remove();
      const m = L.map(el.current, { scrollWheelZoom: true }).setView(DJIBOUTI, 12);
      map.current = m;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
      const pts: [number, number][] = [];
      for (const s of sites) {
        if (s.latitude == null || s.longitude == null) continue;
        const p: [number, number] = [Number(s.latitude), Number(s.longitude)];
        pts.push(p);
        L.circle(p, { radius: s.geofenceRadiusM ?? 150, color: '#142B4A', weight: 1, fillOpacity: 0.08 }).addTo(m);
        L.circleMarker(p, { radius: 4, color: '#142B4A', fillColor: '#142B4A', fillOpacity: 0.8, weight: 1 }).bindTooltip(`${s.code} — ${s.name}`).addTo(m);
      }
      for (const a of live) {
        const p: [number, number] = [a.lat, a.lng];
        pts.push(p);
        const c = a.insideGeofence ? '#21866C' : '#B83A3A';
        L.circleMarker(p, { radius: 7, color: '#fff', weight: 2, fillColor: c, fillOpacity: 1 }).bindTooltip(`${a.matricule} ${a.lastName} — ${a.siteCode} — ${a.distanceM} m`).addTo(m);
      }
      // focus on the city where most activity is; other towns stay reachable by zooming out
      const city = pts.filter(([lat, lng]) => Math.abs(lat - DJIBOUTI[0]) < 0.1 && Math.abs(lng - DJIBOUTI[1]) < 0.15);
      if (city.length > 1) m.fitBounds(L.latLngBounds(city), { padding: [30, 30] });
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, [sites, live]);
  return <div ref={el} className="z-0 h-[460px] w-full rounded" role="region" aria-label="Carte GPS" />;
}

export default function Page() {
  const { t, fmt } = useI18n();
  const live = useFetch<any[]>('gps/live');
  const sites = useFetch<any[]>('gps/sites');
  return (
    <Guard perm="gps.view">
      <PageHeader title={t('nav.gps')} subtitle="Extension produit — localisation uniquement pendant la vacation, avec consentement, géorepérage PostGIS" crumbs={[{ label: t('nav.g.field') }, { label: t('nav.gps') }]} />
      {live.loading || sites.loading ? <Loading /> : <div className="grid gap-4 xl:grid-cols-5">
        <Card title="Carte — Djibouti" className="xl:col-span-3">
          <GpsMap sites={sites.data ?? []} live={live.data ?? []} />
          <p className="mt-2 text-xs text-slate-500"><span className="text-navy">●</span> site (cercle = zone autorisée) · <span className="text-teal-700">●</span> agent dans la zone · <span className="text-crit-600">●</span> agent hors zone</p>
        </Card>
        <Card title={`${live.data?.length ?? 0} agents`} pad={false} className="xl:col-span-2">{!live.data?.length ? <Empty /> : <DataTable dense rows={live.data} cols={[{ key: 'm', label: t('c.employee'), render: (r: any) => `${r.matricule} ${r.lastName}` }, { key: 's', label: t('f.siteId'), render: (r: any) => r.siteCode }, { key: 'd', label: 'Distance', align: 'end', render: (r: any) => `${fmt.num(r.distanceM)} m` }, { key: 'g', label: 'Zone', render: (r: any) => r.insideGeofence ? <Badge tone="ok">OK</Badge> : <Badge tone="crit">✗</Badge> }, { key: 'at', label: t('c.time'), render: (r: any) => fmt.time(r.at) }]} />}</Card>
      </div>}
    </Guard>
  );
}
