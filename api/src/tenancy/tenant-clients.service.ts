import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '../../generated/tenant';
import { tenantDbUrl } from '../config';
import { ControlDb } from './control-db.service';
import { DomainError } from '../common/errors';

export type TenantDb = PrismaClient;
export interface TenantInfo { id: string; code: string; name: string; dbName: string; features: string[]; isDemo: boolean }

/**
 * One PrismaClient per tenant database, cached, with a small connection limit
 * so that 50+ tenants stay within PostgreSQL max_connections.
 */
@Injectable()
export class TenantClients implements OnModuleDestroy {
  private readonly log = new Logger('TenantClients');
  private clients = new Map<string, PrismaClient>();
  private tenants = new Map<string, { info: TenantInfo; at: number }>();

  constructor(private control: ControlDb) {}

  async getTenant(code: string): Promise<TenantInfo> {
    const key = code.toUpperCase();
    const cached = this.tenants.get(key);
    if (cached && Date.now() - cached.at < 30000) return cached.info;
    const t = await this.control.tenant.findUnique({ where: { code: key } });
    if (!t) throw new DomainError('TENANT_NOT_FOUND', `Unknown tenant ${code}`, 404);
    if (t.status !== 'ACTIVE') throw new DomainError('TENANT_INACTIVE', `Tenant ${code} is ${t.status}`, 403);
    const info = { id: t.id, code: t.code, name: t.name, dbName: t.dbName, features: t.features, isDemo: t.isDemo };
    this.tenants.set(key, { info, at: Date.now() });
    return info;
  }

  forDb(dbName: string): PrismaClient {
    let c = this.clients.get(dbName);
    if (!c) {
      c = new PrismaClient({ datasources: { db: { url: tenantDbUrl(dbName) } }, transactionOptions: { maxWait: 20000, timeout: 120000 } });
      this.clients.set(dbName, c);
      this.log.log(`Opened tenant client for ${dbName}`);
    }
    return c;
  }

  async forCode(code: string): Promise<{ db: PrismaClient; tenant: TenantInfo }> {
    const tenant = await this.getTenant(code);
    return { db: this.forDb(tenant.dbName), tenant };
  }

  async closeDb(dbName: string) {
    const c = this.clients.get(dbName);
    if (c) { this.clients.delete(dbName); await c.$disconnect().catch(() => undefined); }
  }

  invalidate(code: string) {
    this.tenants.delete(code.toUpperCase());
  }

  async onModuleDestroy() {
    await Promise.all([...this.clients.values()].map((c) => c.$disconnect()));
  }
}
