import type { TenantDb } from '../tenancy/tenant-clients.service';

/** Real places in Djibouti (on land) used to locate the synthetic DEMO client sites. [label, city, lat, lng] */
const PLACES: [string, string, number, number][] = [
  ['Plateau du Serpent', 'Djibouti', 11.5962, 43.1392],
  ['Centre-ville (Place Mahmoud Harbi)', 'Djibouti', 11.5925, 43.1455],
  ['Héron', 'Djibouti', 11.5880, 43.1530],
  ['Quartier 4', 'Djibouti', 11.5800, 43.1450],
  ['Arhiba', 'Djibouti', 11.5835, 43.1335],
  ['Gabode', 'Djibouti', 11.5780, 43.1560],
  ['Ambouli', 'Djibouti', 11.5700, 43.1400],
  ['Haramous', 'Djibouti', 11.5740, 43.1720],
  ['Aéroport international', 'Djibouti', 11.5480, 43.1560],
  ['Balbala', 'Djibouti', 11.5600, 43.1150],
  ['Hayableh', 'Djibouti', 11.5560, 43.1000],
  ['PK12', 'Djibouti', 11.5320, 43.0950],
  ['Doraleh (zone portuaire)', 'Djibouti', 11.5800, 43.0700],
  ['Ali Sabieh', 'Ali Sabieh', 11.1560, 42.7120],
  ['Arta', 'Arta', 11.5260, 42.8480],
  ['Tadjourah', 'Tadjourah', 11.7900, 42.8800],
  ['Dikhil', 'Dikhil', 11.1050, 42.3700],
  ['Obock', 'Obock', 11.9680, 43.2830],
];

/** Deterministic location for the i-th demo site: a real place plus a small offset (≤ ~130 m) so sites do not overlap. */
export function demoSitePlace(i: number) {
  const [label, city, lat, lng] = PLACES[i % PLACES.length];
  return { label, city, latitude: +(lat + (((i * 37) % 7) - 3) * 0.0004).toFixed(6), longitude: +(lng + (((i * 53) % 7) - 3) * 0.0004).toFixed(6) };
}

/** Idempotent: moves existing DEMO sites onto real Djibouti places (older DEMO databases used a random box, partly at sea). */
export async function relocateDemoSites(db: TenantDb) {
  const sites = await db.clientSite.findMany({ orderBy: { code: 'asc' }, select: { id: true } });
  for (const [i, s] of sites.entries()) {
    const p = demoSitePlace(i);
    await db.clientSite.update({ where: { id: s.id }, data: { city: p.city, latitude: p.latitude, longitude: p.longitude } });
  }
}

const DEMO_CONSENT = 'CONSENT-DEMO-2026';

/** DEMO only: synthetic GPS pings for agents currently on shift (1 in 6 placed outside the geofence), keeps 2 days of history. */
export async function simulateDemoGps(db: TenantDb, now = new Date()) {
  const onShift = await db.scheduleAssignment.findMany({
    where: { startAt: { lte: now }, endAt: { gte: now }, status: { in: ['PUBLISHED', 'PLANNED'] }, postId: { not: null } },
    select: { id: true, employeeId: true, post: { select: { site: { select: { latitude: true, longitude: true } } } } },
    orderBy: { employeeId: 'asc' }, take: 25,
  });
  const data = onShift.flatMap((a, i) => {
    const s = a.post?.site;
    if (!s?.latitude || !s.longitude) return [];
    const far = i % 6 === 0, jitter = (Math.random() - 0.5) * 0.0004;
    return [{ employeeId: a.employeeId, latitude: +(Number(s.latitude) + (far ? 0.004 : 0.0004) + jitter).toFixed(6), longitude: +(Number(s.longitude) + (far ? 0.003 : 0.0003) + jitter).toFixed(6), accuracyM: 15, at: now, shiftAssignmentId: a.id, consentRef: DEMO_CONSENT }];
  });
  if (data.length) await db.gpsPing.createMany({ data });
  await db.gpsPing.deleteMany({ where: { consentRef: DEMO_CONSENT, at: { lt: new Date(now.getTime() - 2 * 86400000) } } });
  return data.length;
}
