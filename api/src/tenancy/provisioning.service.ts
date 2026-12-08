import { Injectable, Logger } from '@nestjs/common';
import { Client } from 'pg';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import { config, tenantDbUrl } from '../config';
import { ControlDb } from './control-db.service';
import { TenantClients } from './tenant-clients.service';
import { DomainError } from '../common/errors';
import { seedBaseline } from '../seed/baseline';
import { seedDemo } from '../seed/demo';

const run = promisify(execFile);
const PRISMA_BIN = path.join(process.cwd(), 'node_modules', '.bin', 'prisma');
const TENANT_SCHEMA = path.join(process.cwd(), 'prisma', 'tenant', 'schema.prisma');

/**
 * Database-per-tenant provisioning:
 *  1. CREATE DATABASE (outside any transaction, requires CREATEDB)
 *  2. prisma migrate deploy against the new database
 *  3. baseline reference data (+ optional demo data)
 *  4. register / activate the tenant in the control database
 */
@Injectable()
export class ProvisioningService {
  private readonly log = new Logger('Provisioning');

  constructor(private control: ControlDb, private clients: TenantClients) {}

  static dbNameFor(code: string) {
    if (!/^[A-Z][A-Z0-9_]{1,30}$/.test(code)) throw new DomainError('INVALID_TENANT_CODE', 'Tenant code must be 2-31 chars, A-Z, 0-9, _');
    return `${config.tenantDbPrefix}${code.toLowerCase()}`;
  }

  private adminClient() {
    return new Client({ host: config.pgHost, port: config.pgPort, user: config.pgUser, password: config.pgPassword, database: 'postgres' });
  }

  async databaseExists(dbName: string): Promise<boolean> {
    const c = this.adminClient();
    await c.connect();
    try {
      const r = await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
      return r.rowCount === 1;
    } finally {
      await c.end();
    }
  }

  async createDatabase(dbName: string) {
    if (!/^[a-z0-9_]+$/.test(dbName)) throw new Error('unsafe db name');
    if (await this.databaseExists(dbName)) return;
    const c = this.adminClient();
    await c.connect();
    try {
      await c.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8' TEMPLATE template0`);
    } finally {
      await c.end();
    }
  }

  async dropDatabase(dbName: string) {
    const c = this.adminClient();
    await c.connect();
    try {
      await c.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    } finally {
      await c.end();
    }
  }

  async migrate(dbName: string) {
    const { stdout } = await run(PRISMA_BIN, ['migrate', 'deploy', '--schema', TENANT_SCHEMA], {
      env: { ...process.env, TENANT_DATABASE_URL: tenantDbUrl(dbName).replace(/\?.*$/, '') },
      timeout: 300000,
    });
    this.log.log(`migrate ${dbName}: ${stdout.split('\n').filter((l) => /migration|applied|No pending/i.test(l)).join(' | ')}`);
  }

  async provision(opts: { code: string; name: string; adminEmail: string; adminPassword: string; demo?: boolean; features?: string[] }) {
    const code = opts.code.toUpperCase();
    const dbName = ProvisioningService.dbNameFor(code);
    let tenant = await this.control.tenant.findUnique({ where: { code } });
    if (tenant && tenant.status === 'ACTIVE') throw new DomainError('TENANT_EXISTS', `Tenant ${code} already exists`, 409);
    if (!tenant) {
      tenant = await this.control.tenant.create({
        data: { code, name: opts.name, dbName, isDemo: !!opts.demo, features: opts.features ?? ['GPS', 'PATROLS', 'INCIDENTS'] },
      });
    }
    try {
      await this.control.tenantLog.create({ data: { tenantId: tenant.id, action: 'PROVISION_START' } });
      await this.createDatabase(dbName);
      await this.migrate(dbName);
      const db = this.clients.forDb(dbName);
      await seedBaseline(db, { adminEmail: opts.adminEmail, adminPassword: opts.adminPassword });
      if (opts.demo) await seedDemo(db, { password: opts.adminPassword });
      tenant = await this.control.tenant.update({ where: { id: tenant.id }, data: { status: 'ACTIVE', schemaVersion: '0001_init' } });
      await this.control.tenantLog.create({ data: { tenantId: tenant.id, action: 'PROVISION_DONE' } });
      this.clients.invalidate(code);
      return tenant;
    } catch (e) {
      this.log.error(`Provisioning ${code} failed: ${(e as Error).message}`);
      // never leave a half-seeded tenant database behind: a retry must start from scratch
      await this.clients.closeDb(dbName);
      await this.dropDatabase(dbName).catch(() => undefined);
      await this.control.tenant.update({ where: { id: tenant.id }, data: { status: 'FAILED' } });
      await this.control.tenantLog.create({ data: { tenantId: tenant.id, action: 'PROVISION_FAILED', detail: String((e as Error).message).slice(0, 2000) } });
      throw e;
    }
  }

  /** Apply pending migrations to every active tenant (upgrade path on deploy). */
  async migrateAll() {
    const tenants = await this.control.tenant.findMany({ where: { status: 'ACTIVE' } });
    for (const t of tenants) await this.migrate(t.dbName);
  }
}
