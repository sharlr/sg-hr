import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { C, can, Ctx } from '../common/context';
import { ListQuery, ResourceService } from './resource.service';
import { RESOURCES } from './registry';

/**
 * Generic, metadata-driven REST endpoints for reference & configuration data.
 * Permissions (<module>.<action>), data scope and sensitive-field filtering are enforced here, server-side.
 * Business-critical writes (employees, absences, attendance, payroll...) use dedicated domain endpoints.
 */
@ApiTags('resources')
@Controller()
export class ResourceController {
  constructor(private svc: ResourceService) {}

  @Get('meta/resources')
  meta(@C() ctx: Ctx) {
    return RESOURCES.filter((r) => !r.feature || ctx.tenant.features.includes(r.feature)).map((r) => ({
      name: r.name, module: r.module, title: r.title,
      can: {
        view: can(ctx.user, `${r.module}.view`),
        create: r.create !== false && can(ctx.user, `${r.module}.create`),
        update: r.update !== false && can(ctx.user, `${r.module}.update`),
        delete: !!r.remove && can(ctx.user, `${r.module}.delete`),
        export: can(ctx.user, `${r.module}.export`),
      },
      remove: r.remove ?? false,
      fields: this.svc.visibleFields(ctx, r).map((f) => ({ ...f })),
    }));
  }

  @Get('r/:resource')
  list(@C() ctx: Ctx, @Param('resource') res: string, @Query() q: ListQuery) {
    return this.svc.list(ctx, res, q);
  }

  @Get('r/:resource/options')
  options(@C() ctx: Ctx, @Param('resource') res: string, @Query('q') q?: string, @Query('ids') ids?: string) {
    return this.svc.options(ctx, res, q, ids ? ids.split(',') : undefined);
  }

  @Get('r/:resource/:id')
  get(@C() ctx: Ctx, @Param('resource') res: string, @Param('id') id: string) {
    return this.svc.get(ctx, res, id);
  }

  @Post('r/:resource')
  create(@C() ctx: Ctx, @Param('resource') res: string, @Body() body: Record<string, unknown>) {
    return this.svc.create(ctx, res, body);
  }

  @Patch('r/:resource/:id')
  update(@C() ctx: Ctx, @Param('resource') res: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.svc.update(ctx, res, id, body);
  }

  @Delete('r/:resource/:id')
  remove(@C() ctx: Ctx, @Param('resource') res: string, @Param('id') id: string) {
    return this.svc.remove(ctx, res, id);
  }
}
