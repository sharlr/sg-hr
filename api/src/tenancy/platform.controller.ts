import { Body, Controller, Get, Headers, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { timingSafeEqual } from 'crypto';
import { config } from '../config';
import { ControlDb } from './control-db.service';
import { ProvisioningService } from './provisioning.service';
import { forbidden } from '../common/errors';
import { parse } from '../common/validation';

const RESERVED = new Set(['login', 'api', 'dashboard', 'admin', 'attendance', 'clients', 'documents', 'gps', 'hr', 'imports', 'incidents', 'patrols', 'payroll', 'planning', 'posts', 'recruitment', 'reports', 'sites']);

const CreateTenant = z.object({
  // reserved = first URL segments of the web app (web/src/middleware.ts); a tenant with such a code could not log in at /<code>
  code: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{1,30}$/).refine((c) => !RESERVED.has(c.toLowerCase()), 'Reserved code'),
  name: z.string().min(2),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(10),
  demo: z.boolean().optional(),
});

/** Platform administration (tenant registry). Protected by PLATFORM_ADMIN_TOKEN, not by tenant users. */
@ApiTags('platform')
@Controller('platform')
export class PlatformController {
  constructor(private control: ControlDb, private prov: ProvisioningService) {}

  private check(token?: string) {
    const expected = Buffer.from(config.platformToken || '');
    const got = Buffer.from(token || '');
    if (!config.platformToken || expected.length !== got.length || !timingSafeEqual(expected, got)) throw forbidden('Invalid platform token');
  }

  @Get('tenants')
  async list(@Headers('x-platform-token') token: string) {
    this.check(token);
    return this.control.tenant.findMany({ orderBy: { createdAt: 'asc' }, include: { logs: { orderBy: { at: 'desc' }, take: 5 } } });
  }

  @Post('tenants')
  async create(@Headers('x-platform-token') token: string, @Body() body: unknown) {
    this.check(token);
    const dto = parse(CreateTenant, body);
    const t = await this.prov.provision({ ...dto, code: dto.code.toUpperCase() });
    return { id: t.id, code: t.code, dbName: t.dbName, status: t.status };
  }
}

