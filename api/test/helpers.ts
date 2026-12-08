import { randomBytes } from 'crypto';
import { ControlDb } from '../src/tenancy/control-db.service';
import { TenantClients, TenantDb } from '../src/tenancy/tenant-clients.service';
import { ProvisioningService } from '../src/tenancy/provisioning.service';
import { AuditService } from '../src/common/audit.service';
import type { Ctx } from '../src/common/context';
import { EmployeesService } from '../src/modules/employees';

export interface TestTenant { code: string; dbName: string; db: TenantDb; ctx: Ctx; control: ControlDb; clients: TenantClients; prov: ProvisioningService; cleanup: () => Promise<void> }

/** Provision a brand-new, isolated tenant database for a test file. */
export async function makeTenant(): Promise<TestTenant> {
  const control = new ControlDb();
  const clients = new TenantClients(control);
  const prov = new ProvisioningService(control, clients);
  const code = `T${randomBytes(4).toString('hex').toUpperCase()}`;
  const t = await prov.provision({ code, name: `Test ${code}`, adminEmail: 'admin@test.s3', adminPassword: 'Test@123456789' });
  const db = clients.forDb(t.dbName);
  const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@test.s3' } });
  const ctx: Ctx = {
    tenant: { id: t.id, code, name: t.name, dbName: t.dbName, features: t.features, isDemo: false },
    db,
    user: { id: admin.id, name: 'Test Admin', email: admin.email, locale: 'fr', roles: ['SUPER_ADMIN'], perms: new Set(['*']), scope: { companyIds: [], establishmentIds: [], departmentIds: [] } },
    ip: '127.0.0.1',
  };
  return {
    code, dbName: t.dbName, db, ctx, control, clients, prov,
    cleanup: async () => {
      await clients.onModuleDestroy();
      await prov.dropDatabase(t.dbName);
      await control.tenantLog.deleteMany({ where: { tenantId: t.id } });
      await control.tenant.delete({ where: { id: t.id } });
      await control.$disconnect();
    },
  };
}

/** Minimal organisation + helpers to create employees and contracts. */
export async function org(tt: TestTenant) {
  const c = await tt.db.company.create({ data: { code: 'C1', name: 'Test Co' } });
  const e1 = await tt.db.establishment.create({ data: { companyId: c.id, code: 'E1', name: 'Est 1' } });
  const e2 = await tt.db.establishment.create({ data: { companyId: c.id, code: 'E2', name: 'Est 2' } });
  const d1 = await tt.db.department.create({ data: { establishmentId: e1.id, code: 'D1', name: 'Ops' } });
  const site = await tt.db.clientSite.create({ data: { code: 'S1', name: 'Site 1', client: { create: { code: 'CL1', name: 'Client 1' } } } });
  const post = await tt.db.securityPost.create({ data: { siteId: site.id, code: 'P1', name: 'Post 1' } });
  const cdi = await tt.db.contractType.findUniqueOrThrow({ where: { code: 'CDI' } });
  const svc = new EmployeesService(new AuditService());
  let n = 0;
  const employee = async (o: { withContract?: boolean; salary?: number; hire?: string; contractStart?: string; contractEnd?: string | null } = {}) => {
    n++;
    const e = await svc.create(tt.ctx, { lastName: `Nom${n}`, firstName: `Prenom${n}`, companyId: c.id, establishmentId: e1.id, departmentId: d1.id, hireDate: o.hire ?? '2025-01-01', baseSalary: o.salary ?? 100000 });
    if (o.withContract !== false) {
      await tt.db.contract.create({ data: { reference: `CTR-T-${n}-${randomBytes(2).toString('hex')}`, employeeId: e.id, contractTypeId: cdi.id, startDate: new Date((o.contractStart ?? o.hire ?? '2025-01-01') + 'T00:00:00Z'), endDate: o.contractEnd ? new Date(o.contractEnd + 'T00:00:00Z') : null, baseSalary: o.salary ?? 100000, status: 'ACTIVE' } });
    }
    return e;
  };
  return { company: c, est1: e1, est2: e2, dept: d1, post, employee, svc };
}
