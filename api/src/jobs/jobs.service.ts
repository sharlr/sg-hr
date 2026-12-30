import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';
import { TenantClients } from '../tenancy/tenant-clients.service';
import { calculatePeriod } from '../modules/payroll-engine';
import { applyImport } from '../modules/imports-apply';
import { ControlDb } from '../tenancy/control-db.service';
import { relocateDemoSites, simulateDemoGps } from '../seed/demo-geo';
import { expiringDocuments } from '../modules/employees';
import { probationDue } from '../modules/contracts';
import { ymd } from '../common/dates';
import { notifyRoles } from '../modules/shared';

export interface TenantJob { tenant: string; userName: string; [k: string]: unknown }

/**
 * Background processing (bulk imports, payroll calculation). Every job carries its tenant code,
 * so the worker always opens the right tenant database. Bounded retries with exponential backoff.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Jobs');
  private connection!: IORedis;
  queues: Record<string, Queue> = {};
  private workers: Worker[] = [];

  private demoTimer?: NodeJS.Timeout;
  private alertTimer?: NodeJS.Timeout;

  constructor(private clients: TenantClients, private control: ControlDb) {}

  onModuleInit() {
    this.connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
    for (const name of ['payroll', 'imports']) this.queues[name] = new Queue(name, { connection: this.connection, prefix: 's3' });
    if (config.role === 'worker' || process.env.RUN_WORKERS_INLINE === 'true') this.startWorkers();
  }

  async enqueue(queue: 'payroll' | 'imports', name: string, data: TenantJob, jobId?: string) {
    return this.queues[queue].add(name, data, { jobId, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 500, removeOnFail: 1000 });
  }

  private startWorkers() {
    const mk = (name: string, fn: (job: Job<TenantJob>) => Promise<unknown>) => {
      const w = new Worker(name, fn, { connection: this.connection, prefix: 's3', concurrency: 2 });
      w.on('failed', (job, err) => this.log.error(`${name}/${job?.name} failed: ${err.message}`));
      w.on('completed', (job) => this.log.log(`${name}/${job.name} done (${job.data.tenant})`));
      this.workers.push(w);
    };
    mk('payroll', async (job) => {
      const { db } = await this.clients.forCode(job.data.tenant);
      const runId = job.data.runId as string;
      await db.payrollRun.update({ where: { id: runId }, data: { status: 'RUNNING' } });
      try {
        const stats = await calculatePeriod(db, job.data.periodId as string, job.data.userName, async (pct) => { await job.updateProgress(pct); });
        await db.payrollRun.update({ where: { id: runId }, data: { status: 'DONE', stats, finishedAt: new Date() } });
        await db.auditEvent.create({ data: { userName: job.data.userName, action: 'CALCULATE', entity: 'payrollPeriod', entityId: job.data.periodId as string, newValues: stats } });
        return stats;
      } catch (e) {
        await db.payrollRun.update({ where: { id: runId }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 2000), finishedAt: new Date() } });
        throw e;
      }
    });
    mk('imports', async (job) => {
      const { db } = await this.clients.forCode(job.data.tenant);
      return applyImport(db, job.data.jobId as string, job.data.userName, (job.data.rowIds as string[] | undefined) ?? undefined, job.data.perms as string[]);
    });
    this.log.log('Workers started (payroll, imports)');
    this.startDemoGps();
    this.startDocumentAlerts();
  }

  /** Once a day per organisation: notify HR of identity / permit documents expired or expiring within 30 days, and of probation periods to renew or confirm. */
  private startDocumentAlerts() {
    const tick = async () => {
      const today = new Date().toISOString().slice(0, 10);
      for (const t of await this.control.tenant.findMany({ where: { status: 'ACTIVE' } }).catch(() => [])) {
        try {
          const db = this.clients.forDb(t.dbName);
          const last = await db.setting.findUnique({ where: { key: 'alerts.documents.lastRun' } });
          if (last?.value === today) continue;
          const docs = await expiringDocuments(db, 30, { sensitive: true });
          if (docs.length) await notifyRoles(db, ['HR_MANAGER', 'HR_OFFICER'], `${docs.length} document(s) expiré(s) ou à renouveler sous 30 jours`, docs.slice(0, 5).map((x) => `${x.employee.matricule} ${x.kind} ${x.expiresAt}`).join(' · '), '/hr/overview', docs.some((x) => x.expired) ? 'warning' : 'info');
          const prob = await probationDue(db, 15);
          if (prob.length) await notifyRoles(db, ['HR_MANAGER', 'HR_OFFICER'], `${prob.length} période(s) d’essai à renouveler ou à valider`, prob.slice(0, 5).map((c) => `${c.employee.matricule} ${c.employee.lastName} : ${ymd((c.probationRenewedUntil ?? c.probationEndDate)!)}`).join(' · '), '/hr/contracts', 'warning');
          await db.setting.upsert({ where: { key: 'alerts.documents.lastRun' }, update: { value: today }, create: { key: 'alerts.documents.lastRun', value: today } });
        } catch (e) { this.log.warn(`document alerts ${t.code}: ${(e as Error).message}`); }
      }
    };
    setTimeout(() => void tick(), 120000).unref(); // first run after start-up, once the API has applied migrations
    this.alertTimer = setInterval(tick, 3600000);
  }

  /** DEMO tenants only: put sites on real Djibouti places once, then keep live GPS positions fresh every 5 minutes. */
  private startDemoGps() {
    let relocated = false;
    const tick = async () => {
      try {
        for (const t of await this.control.tenant.findMany({ where: { isDemo: true, status: 'ACTIVE' } })) {
          const db = this.clients.forDb(t.dbName);
          if (!relocated) await relocateDemoSites(db);
          await simulateDemoGps(db);
        }
        relocated = true;
      } catch (e) { this.log.warn(`demo GPS: ${(e as Error).message}`); }
    };
    void tick();
    this.demoTimer = setInterval(tick, 5 * 60000);
  }

  async health() {
    return (await this.connection.ping()) === 'PONG';
  }

  async onModuleDestroy() {
    clearInterval(this.demoTimer);
    clearInterval(this.alertTimer);
    await Promise.all(this.workers.map((w) => w.close()));
    await Promise.all(Object.values(this.queues).map((q) => q.close()));
    await this.connection?.quit();
  }
}
