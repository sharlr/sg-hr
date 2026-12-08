import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '../../generated/control';

/** Platform registry database (tenants only — no business data). */
@Injectable()
export class ControlDb extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ datasources: { db: { url: process.env.CONTROL_DATABASE_URL } } });
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
