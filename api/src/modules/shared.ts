import { Prisma } from '../../generated/tenant';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import type { CurrentUser } from '../common/context';
import { employeeScope } from '../resources/resource.service';
import { d } from '../common/dates';

/** Notify all active users having one of the given roles. */
export async function notifyRoles(db: TenantDb, roleCodes: string[], title: string, body?: string, link?: string, level = 'info') {
  const users = await db.user.findMany({ where: { active: true, roles: { some: { role: { code: { in: roleCodes } } } } }, select: { id: true } });
  if (users.length) await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, title, body, link, level })) });
}
export async function notifyEmployees(db: TenantDb, employeeIds: string[], title: string, body?: string, link?: string) {
  const users = await db.user.findMany({ where: { active: true, employeeId: { in: employeeIds } }, select: { id: true } });
  if (users.length) await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, title, body, link })) });
}

/** Mandatory hiring trainings (formation de base, équipements de protection, premiers secours). */
export const TRAININGS = ['BASE', 'EPI', 'PS'] as const;
export const TRAINING_LABELS: Record<string, string> = { BASE: 'Formation de base', EPI: 'EPI — Équipements de protection individuelle', PS: 'PS — Premiers secours' };

export async function getSetting<T>(db: TenantDb, key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  return (s?.value as T) ?? fallback;
}

export interface PopulationFilter {
  asOf: string; // YYYY-MM-DD
  companyId?: string;
  establishmentId?: string;
  departmentId?: string;
  positionId?: string;
  categoryId?: string;
}

/**
 * THE shared headcount population rule (used by dashboards, extracts, drill-downs and payroll reconciliation).
 * An employee belongs to the population "as of D" iff:
 *   - the record is not soft-deleted (deletedAt IS NULL), and
 *   - hireDate <= D, and
 *   - exitDate IS NULL or exitDate >= D   (the exit day itself is still counted), and
 *   - the requesting user's organisational data scope includes the employee, and
 *   - the optional company / establishment / department / position / category filters match.
 * Status SUSPENDED employees are counted (they remain employed). Duplicates are impossible (one row per matricule).
 */
export function populationWhere(user: CurrentUser | null, f: PopulationFilter): Prisma.EmployeeWhereInput {
  const asOf = d(f.asOf);
  const and: Prisma.EmployeeWhereInput[] = [
    { deletedAt: null },
    { hireDate: { lte: asOf } },
    { OR: [{ exitDate: null }, { exitDate: { gte: asOf } }] },
  ];
  if (user) and.push(employeeScope(user) as Prisma.EmployeeWhereInput);
  if (f.companyId) and.push({ companyId: f.companyId });
  if (f.establishmentId) and.push({ establishmentId: f.establishmentId });
  if (f.departmentId) and.push({ departmentId: f.departmentId });
  if (f.positionId) and.push({ positionId: f.positionId });
  if (f.categoryId) and.push({ categoryId: f.categoryId });
  return { AND: and };
}

/** Valid contract overlapping [start,end] (non-draft). Payroll requires one; planning/attendance do not. */
export async function findCoveringContract(db: TenantDb | Prisma.TransactionClient, employeeId: string, start: Date, end: Date) {
  return db.contract.findFirst({
    where: {
      employeeId, status: { in: ['ACTIVE', 'ENDED', 'TERMINATED'] },
      startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }],
    },
    orderBy: { startDate: 'desc' },
    include: { contractType: true, amendments: { orderBy: { effectiveDate: 'asc' } } },
  });
}

export async function nextSequence(db: TenantDb | Prisma.TransactionClient, key: string): Promise<number> {
  // Row-level lock on the setting row serialises concurrent generators.
  const rows = await (db as TenantDb).$queryRaw<{ value: number }[]>`
    INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES (${'seq.' + key}, '1'::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = to_jsonb(("Setting"."value")::text::int + 1), "updatedAt" = now()
    RETURNING ("value")::text::int AS value`;
  return rows[0].value;
}
