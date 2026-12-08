import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { config } from '../config';
import { ControlDb } from './control-db.service';
import { ProvisioningService } from './provisioning.service';

/** On API start: migrate existing tenants and make sure the DEMO tenant exists (idempotent). */
@Injectable()
export class BootstrapService implements OnApplicationBootstrap {
  private readonly log = new Logger('Bootstrap');
  constructor(private control: ControlDb, private prov: ProvisioningService) {}

  async onApplicationBootstrap() {
    if (config.role !== 'api') return;
    await this.prov.migrateAll();
    if (!config.demoTenant) return;
    const demo = await this.control.tenant.findUnique({ where: { code: 'DEMO' } });
    if (demo?.status === 'ACTIVE') return;
    this.log.log('Provisioning DEMO tenant (synthetic data)...');
    await this.prov.provision({
      code: 'DEMO', name: 'Démo – Sécurité Djibouti (données fictives)', demo: true,
      adminEmail: 'admin@demo.s3', adminPassword: config.demoPassword,
    });
    this.log.log('DEMO tenant ready.');
  }
}
