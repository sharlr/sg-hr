import { Body, Controller, Delete, Get, Injectable, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm, Public } from '../common/context';
import { parse } from '../common/validation';
import { DomainError, forbidden, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { config } from '../config';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { ALL_PERMISSIONS, MODULES } from '../auth/permissions';
import { ControlDb } from '../tenancy/control-db.service';
import { JobsService } from '../jobs/jobs.service';
import { localDate } from '../common/dates';

const ALLOWED_MIME = /^(application\/pdf|image\/(png|jpeg|webp)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/msword|text\/plain)$/;

@Injectable()
export class DocumentsService {
  constructor(private audit: AuditService) {}

  async upload(ctx: Ctx, file: Express.Multer.File | undefined, body: Record<string, string>) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'File is required', 400);
    if (!ALLOWED_MIME.test(file.mimetype)) throw new DomainError('UNSUPPORTED_FORMAT', `File type ${file.mimetype} not allowed`, 400);
    const dto = parse(z.object({ ownerType: z.enum(['EMPLOYEE', 'CANDIDATE', 'CONTRACT', 'DEPARTURE', 'GENERAL']), ownerId: z.string().optional(), employeeId: z.string().uuid().optional(), category: z.string().min(1).max(60), title: z.string().min(1).max(200), confidential: z.enum(['true', 'false']).optional() }), body);
    if (dto.confidential === 'true' && !can(ctx.user, 'employees.sensitive')) throw forbidden('Confidential documents require employees.sensitive');
    if (dto.employeeId) { const e = await ctx.db.employee.findFirst({ where: { id: dto.employeeId, ...employeeScope(ctx.user) } }); if (!e) throw notFound('Employee'); }
    const id = randomUUID();
    const dir = path.join(config.filesDir, ctx.tenant.code);
    await fs.mkdir(dir, { recursive: true });
    const storagePath = path.join(dir, id);
    await fs.writeFile(storagePath, file.buffer, { mode: 0o600 });
    const doc = await ctx.db.document.create({ data: { id, ownerType: dto.ownerType, ownerId: dto.ownerId ?? dto.employeeId, employeeId: dto.employeeId, category: dto.category, title: dto.title, fileName: file.originalname.slice(0, 200), mimeType: file.mimetype, size: file.size, storagePath, sha256: createHash('sha256').update(file.buffer).digest('hex'), confidential: dto.confidential === 'true', createdBy: ctx.user.name } });
    await this.audit.log(ctx, 'UPLOAD', 'document', doc.id, null, { title: dto.title, category: dto.category, employeeId: dto.employeeId, size: file.size });
    return serialize(doc, DATE_ONLY);
  }

  async list(ctx: Ctx, q: { employeeId?: string; ownerType?: string; ownerId?: string; category?: string; archived?: string; q?: string }) {
    const where: Prisma.DocumentWhereInput = {
      archived: q.archived === 'true', ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.ownerType ? { ownerType: q.ownerType } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}), ...(q.category ? { category: q.category } : {}),
      ...(can(ctx.user, 'employees.sensitive') ? {} : { confidential: false }), ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    return serialize(await ctx.db.document.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300, include: { employee: { select: { matricule: true, lastName: true, firstName: true } } } }), DATE_ONLY);
  }

  async download(ctx: Ctx, id: string, res: Response) {
    const doc = await ctx.db.document.findUnique({ where: { id } });
    if (!doc) throw notFound('Document');
    if (doc.confidential && !can(ctx.user, 'employees.sensitive')) throw forbidden();
    if (doc.storagePath.startsWith('db:')) throw new DomainError('NOT_A_FILE', 'This archive entry is stored in the database', 400);
    await this.audit.log(ctx, 'DOWNLOAD', 'document', id);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.fileName)}"`);
    res.send(await fs.readFile(doc.storagePath));
  }

  async archive(ctx: Ctx, id: string) {
    const doc = await ctx.db.document.findUnique({ where: { id } });
    if (!doc) throw notFound('Document');
    await ctx.db.document.update({ where: { id }, data: { archived: true } });
    await this.audit.log(ctx, 'ARCHIVE', 'document', id, { archived: false }, { archived: true });
    return { ok: true };
  }
}

const UserDto = z.object({
  email: z.string().regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/).max(200), name: z.string().min(2).max(120), locale: z.enum(['fr', 'en', 'ar']).default('fr'), roleCodes: z.array(z.string()).min(1),
  employeeId: z.string().uuid().nullable().optional(), active: z.boolean().optional(),
  scopeCompanyIds: z.array(z.string().uuid()).default([]), scopeEstablishmentIds: z.array(z.string().uuid()).default([]), scopeDepartmentIds: z.array(z.string().uuid()).default([]),
});
const RoleDto = z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]{1,40}$/), name: z.string().min(2), description: z.string().optional(), permissions: z.array(z.string()) });

@Injectable()
export class AdminService {
  constructor(private audit: AuditService) {}

  async users(ctx: Ctx, q?: string) {
    const rows = await ctx.db.user.findMany({ where: q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}, include: { roles: { include: { role: { select: { code: true, name: true } } } }, employee: { select: { matricule: true } } }, orderBy: { name: 'asc' } });
    return serialize(rows.map(({ passwordHash: _p, ...u }) => u), DATE_ONLY);
  }

  private tempPassword() {
    return `S3-${randomBytes(6).toString('base64url')}!9a`;
  }

  async createUser(ctx: Ctx, body: unknown) {
    const dto = parse(UserDto, body);
    const roles = await ctx.db.role.findMany({ where: { code: { in: dto.roleCodes } } });
    if (roles.length !== dto.roleCodes.length) throw new DomainError('INVALID_REFERENCE', 'Unknown role', 400);
    if (roles.some((r) => r.permissions.includes('*')) && !ctx.user.perms.has('*')) throw forbidden('Only a super administrator can grant full access');
    const pwd = this.tempPassword();
    const u = await ctx.db.user.create({ data: { email: dto.email.toLowerCase(), name: dto.name, locale: dto.locale, passwordHash: await bcrypt.hash(pwd, 10), employeeId: dto.employeeId ?? null, mustChangePassword: true, scopeCompanyIds: dto.scopeCompanyIds, scopeEstablishmentIds: dto.scopeEstablishmentIds, scopeDepartmentIds: dto.scopeDepartmentIds, roles: { create: roles.map((r) => ({ roleId: r.id })) } } });
    await this.audit.log(ctx, 'CREATE', 'user', u.id, null, { ...dto });
    return { id: u.id, temporaryPassword: pwd };
  }

  async updateUser(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(UserDto.partial(), body);
    const old = await ctx.db.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!old) throw notFound('User');
    if (id === ctx.user.id && dto.active === false) throw new DomainError('SELF_LOCKOUT', 'You cannot deactivate yourself', 400);
    await ctx.db.$transaction(async (tx) => {
      if (dto.roleCodes) {
        const roles = await tx.role.findMany({ where: { code: { in: dto.roleCodes } } });
        if (roles.some((r) => r.permissions.includes('*')) && !ctx.user.perms.has('*')) throw forbidden('Only a super administrator can grant full access');
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
      }
      const { roleCodes: _r, ...rest } = dto;
      await tx.user.update({ where: { id }, data: { ...rest, email: rest.email?.toLowerCase() } });
    });
    await this.audit.log(ctx, 'UPDATE', 'user', id, { roles: old.roles.map((r) => r.role.code), active: old.active, scope: [old.scopeCompanyIds, old.scopeEstablishmentIds] }, dto);
    return { ok: true };
  }

  async resetPassword(ctx: Ctx, id: string) {
    const pwd = this.tempPassword();
    await ctx.db.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(pwd, 10), mustChangePassword: true } });
    await this.audit.log(ctx, 'RESET_PASSWORD', 'user', id);
    return { temporaryPassword: pwd };
  }

  async roles(ctx: Ctx) {
    return serialize(await ctx.db.role.findMany({ orderBy: { code: 'asc' }, include: { _count: { select: { users: true } } } }), DATE_ONLY);
  }

  async saveRole(ctx: Ctx, id: string | null, body: unknown) {
    const dto = parse(RoleDto, body);
    const bad = dto.permissions.filter((p) => p !== '*' && !ALL_PERMISSIONS.includes(p) && !MODULES.some((m) => p === `${m}.*`));
    if (bad.length) throw new DomainError('VALIDATION_FAILED', `Unknown permissions: ${bad.join(', ')}`, 400);
    if (dto.permissions.includes('*') && !ctx.user.perms.has('*')) throw forbidden();
    if (id) {
      const old = await ctx.db.role.findUnique({ where: { id } });
      if (!old) throw notFound('Role');
      if (old.code === 'SUPER_ADMIN') throw new DomainError('PROTECTED', 'The super administrator role cannot be modified', 400);
      await ctx.db.role.update({ where: { id }, data: { name: dto.name, description: dto.description, permissions: dto.permissions } });
      await this.audit.log(ctx, 'UPDATE', 'role', id, { permissions: old.permissions }, { permissions: dto.permissions });
      return { ok: true };
    }
    const r = await ctx.db.role.create({ data: dto });
    await this.audit.log(ctx, 'CREATE', 'role', r.id, null, dto);
    return r;
  }

  async auditLog(ctx: Ctx, q: { entity?: string; entityId?: string; userId?: string; action?: string; from?: string; to?: string; q?: string; page?: string }) {
    const where: Prisma.AuditEventWhereInput = {
      ...(q.entity ? { entity: q.entity } : {}), ...(q.entityId ? { entityId: q.entityId } : {}), ...(q.userId ? { userId: q.userId } : {}), ...(q.action ? { action: q.action } : {}),
      ...(q.from || q.to ? { at: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to + 'T23:59:59Z') } : {}) } } : {}),
      ...(q.q ? { OR: [{ userName: { contains: q.q, mode: 'insensitive' } }, { entity: { contains: q.q, mode: 'insensitive' } }, { action: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data] = await Promise.all([ctx.db.auditEvent.count({ where }), ctx.db.auditEvent.findMany({ where, orderBy: { at: 'desc' }, skip: (page - 1) * 50, take: 50 })]);
    return serialize({ total, page, pageSize: 50, data }, DATE_ONLY);
  }

  async settings(ctx: Ctx) {
    // tenant.logo is a large image, managed by its own upload card
    return serialize(await ctx.db.setting.findMany({ where: { NOT: [{ key: { startsWith: 'seq.' } }, { key: 'tenant.logo' }] }, orderBy: { key: 'asc' } }), DATE_ONLY);
  }

  async saveSetting(ctx: Ctx, key: string, body: unknown) {
    const { value } = parse(z.object({ value: z.any() }), body);
    if (key.startsWith('seq.') || key.startsWith('leave.accrued') || key.startsWith('leave.carried')) throw new DomainError('PROTECTED', 'System key', 400);
    const isLogo = key === 'tenant.logo';
    // logo is served publicly on the login page: only raster images (no SVG, which can carry script), max ~500 KB
    if (isLogo && value !== null && !(typeof value === 'string' && value.length <= 700_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value))) throw new DomainError('INVALID_LOGO', 'Logo must be a PNG, JPEG or WEBP image under 500 KB', 400);
    const old = await ctx.db.setting.findUnique({ where: { key } });
    await ctx.db.setting.upsert({ where: { key }, update: { value, updatedBy: ctx.user.name }, create: { key, value, updatedBy: ctx.user.name } });
    await this.audit.log(ctx, 'UPDATE', 'setting', key, isLogo ? (old?.value ? '[logo]' : null) : old?.value, isLogo ? (value ? '[logo]' : null) : value);
    return { ok: true };
  }

  async backups() {
    const dir = process.env.BACKUP_DIR || '/backups';
    try {
      const files = await fs.readdir(dir);
      const out = [];
      for (const f of files.filter((x) => x.endsWith('.dump') || x.endsWith('.sql.gz') || x.endsWith('.log'))) {
        const st = await fs.stat(path.join(dir, f));
        out.push({ file: f, size: st.size, at: st.mtime.toISOString() });
      }
      return out.sort((a, b) => b.at.localeCompare(a.at));
    } catch {
      return [];
    }
  }
}

@ApiTags('platform')
@Controller()
export class PlatformModuleController {
  constructor(private docs: DocumentsService, private admin: AdminService, private control: ControlDb, private jobs: JobsService) {}

  @Public() @Get('health')
  async health() {
    const checks: Record<string, boolean> = {};
    try { await this.control.$queryRaw`SELECT 1`; checks.controlDb = true; } catch { checks.controlDb = false; }
    try { checks.redis = await this.jobs.health(); } catch { checks.redis = false; }
    return { status: Object.values(checks).every(Boolean) ? 'ok' : 'degraded', checks, time: new Date().toISOString(), version: process.env.APP_VERSION || 'dev' };
  }

  // documents
  @Get('documents') @Perm('documents.view') list(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.docs.list(ctx, q); }
  @Post('documents') @Perm('documents.create') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  upload(@C() ctx: Ctx, @UploadedFile() file: Express.Multer.File, @Body() b: Record<string, string>) { return this.docs.upload(ctx, file, b); }
  @Get('documents/:id/download') @Perm('documents.view') download(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.docs.download(ctx, id, res); }
  @Delete('documents/:id') @Perm('documents.delete') archive(@C() ctx: Ctx, @Param('id') id: string) { return this.docs.archive(ctx, id); }

  // drop-down lists (education, languages, licences, skills, nationalities) — any signed-in user
  @Get('choices') async choices(@C() ctx: Ctx) {
    const items = await ctx.db.choiceItem.findMany({ where: { active: true }, orderBy: [{ list: 'asc' }, { sortOrder: 'asc' }, { value: 'asc' }] });
    const out: Record<string, string[]> = {};
    for (const i of items) (out[i.list] ??= []).push(i.value);
    return out;
  }

  // notifications (own)
  @Get('notifications') async notifications(@C() ctx: Ctx) {
    const [items, unread] = await Promise.all([ctx.db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: 'desc' }, take: 50 }), ctx.db.notification.count({ where: { userId: ctx.user.id, read: false } })]);
    return { items, unread };
  }
  @Post('notifications/:id/read') async read(@C() ctx: Ctx, @Param('id') id: string) { await ctx.db.notification.updateMany({ where: { id, userId: ctx.user.id }, data: { read: true } }); return { ok: true }; }
  @Post('notifications/read-all') async readAll(@C() ctx: Ctx) { await ctx.db.notification.updateMany({ where: { userId: ctx.user.id, read: false }, data: { read: true } }); return { ok: true }; }

  // global search
  @Get('search') async search(@C() ctx: Ctx, @Query('q') q: string) {
    if (!q || q.length < 2) return { employees: [], candidates: [], clients: [] };
    const ci = { contains: q, mode: 'insensitive' as const };
    const [employees, candidates, clients, sites] = await Promise.all([
      can(ctx.user, 'employees.view') ? ctx.db.employee.findMany({ where: { deletedAt: null, ...employeeScope(ctx.user), OR: [{ matricule: ci }, { lastName: ci }, { firstName: ci }, { phone: ci }] }, take: 8, select: { id: true, matricule: true, lastName: true, firstName: true, status: true } }) : [],
      can(ctx.user, 'recruitment.view') ? ctx.db.candidate.findMany({ where: { OR: [{ lastName: ci }, { firstName: ci }, { email: ci }] }, take: 5, select: { id: true, lastName: true, firstName: true, occupation: true } }) : [],
      can(ctx.user, 'clients.view') ? ctx.db.client.findMany({ where: { OR: [{ name: ci }, { code: ci }] }, take: 5, select: { id: true, code: true, name: true } }) : [],
      can(ctx.user, 'clients.view') ? ctx.db.clientSite.findMany({ where: { OR: [{ name: ci }, { code: ci }] }, take: 5, select: { id: true, code: true, name: true } }) : [],
    ]);
    return { employees, candidates, clients, sites };
  }

  // administration
  @Get('admin/users') @Perm('users.view') users(@C() ctx: Ctx, @Query('q') q?: string) { return this.admin.users(ctx, q); }
  @Post('admin/users') @Perm('users.create', 'users.manage') createUser(@C() ctx: Ctx, @Body() b: unknown) { return this.admin.createUser(ctx, b); }
  @Patch('admin/users/:id') @Perm('users.update', 'users.manage') updateUser(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.admin.updateUser(ctx, id, b); }
  @Post('admin/users/:id/reset-password') @Perm('users.update', 'users.manage') reset(@C() ctx: Ctx, @Param('id') id: string) { return this.admin.resetPassword(ctx, id); }
  @Get('admin/roles') @Perm('users.view') roles(@C() ctx: Ctx) { return this.admin.roles(ctx); }
  @Post('admin/roles') @Perm('users.create', 'users.manage') createRole(@C() ctx: Ctx, @Body() b: unknown) { return this.admin.saveRole(ctx, null, b); }
  @Put('admin/roles/:id') @Perm('users.update', 'users.manage') updateRole(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.admin.saveRole(ctx, id, b); }
  @Get('admin/permissions') @Perm('users.view') perms() { return { modules: MODULES, permissions: ALL_PERMISSIONS }; }
  @Get('admin/audit') @Perm('audit.view') audit(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.admin.auditLog(ctx, q); }
  @Get('admin/settings') @Perm('settings.view') settings(@C() ctx: Ctx) { return this.admin.settings(ctx); }
  @Put('admin/settings/:key') @Perm('settings.update') saveSetting(@C() ctx: Ctx, @Param('key') key: string, @Body() b: unknown) { return this.admin.saveSetting(ctx, key, b); }
  @Get('admin/backups') @Perm('settings.view') backups() { return this.admin.backups(); }
}

/** GPS supervision (product extension): consent-based, only during an assigned shift (time-bounded), feature-flagged per tenant. */
@ApiTags('gps')
@Controller('gps')
export class GpsController {
  constructor(private audit: AuditService) {}

  private feature(ctx: Ctx) {
    if (!ctx.tenant.features.includes('GPS')) throw new DomainError('FEATURE_DISABLED', 'GPS is not enabled for this tenant', 403);
  }

  @Post('pings') @Perm('gps.create', 'attendance.create')
  async ping(@C() ctx: Ctx, @Body() b: unknown) {
    this.feature(ctx);
    const dto = parse(z.object({ employeeId: z.string().uuid(), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().int().optional(), consentRef: z.string().min(3), at: z.string().optional() }), b);
    const at = dto.at ? new Date(dto.at) : new Date();
    const shift = await ctx.db.scheduleAssignment.findFirst({ where: { employeeId: dto.employeeId, status: { not: 'CANCELLED' }, startAt: { lte: at }, endAt: { gte: at } } });
    if (!shift) throw new DomainError('OUTSIDE_SHIFT', 'Location can only be recorded during an assigned shift', 403);
    const p = await ctx.db.gpsPing.create({ data: { employeeId: dto.employeeId, latitude: dto.latitude, longitude: dto.longitude, accuracyM: dto.accuracyM, at, shiftAssignmentId: shift.id, consentRef: dto.consentRef } });
    return { id: p.id };
  }

  /** Latest position per agent currently on shift, with PostGIS distance to the assigned site and geofence status. */
  @Get('live') @Perm('gps.view')
  async live(@C() ctx: Ctx, @Query('siteId') siteId?: string) {
    this.feature(ctx);
    const rows = await ctx.db.$queryRaw<Record<string, unknown>[]>`
      SELECT DISTINCT ON (g."employeeId") g."employeeId", e.matricule, e."lastName", e."firstName", g.latitude::float8 AS lat, g.longitude::float8 AS lng, g.at,
             s.code AS "siteCode", s.name AS "siteName", s."geofenceRadiusM" AS radius,
             ROUND(ST_Distance(g.geom, s.geom)::numeric, 0)::float8 AS "distanceM"
      FROM "GpsPing" g
      JOIN "Employee" e ON e.id = g."employeeId"
      JOIN "ScheduleAssignment" a ON a.id = g."shiftAssignmentId"
      LEFT JOIN "SecurityPost" p ON p.id = a."postId"
      LEFT JOIN "ClientSite" s ON s.id = p."siteId"
      WHERE g.at > now() - interval '12 hours' AND a."endAt" > now() - interval '1 hour'
        AND (${siteId ?? null}::text IS NULL OR s.id = ${siteId ?? null}::text)
      ORDER BY g."employeeId", g.at DESC`;
    await this.audit.log(ctx, 'VIEW', 'gpsLive', siteId ?? null);
    return rows.map((r) => ({ ...r, insideGeofence: r.distanceM !== null && (r.distanceM as number) <= (r.radius as number), localDate: localDate(r.at as Date) }));
  }

  @Get('sites') @Perm('gps.view')
  async sites(@C() ctx: Ctx) {
    this.feature(ctx);
    return serialize(await ctx.db.clientSite.findMany({ where: { active: true, latitude: { not: null } }, select: { id: true, code: true, name: true, latitude: true, longitude: true, geofenceRadiusM: true } }), DATE_ONLY);
  }
}

/** Incident reference generator hook (product extension). */
export function incidentHooks() {
  return {
    beforeCreate: async (ctx: Ctx, data: Record<string, unknown>) => ({ ...data, reference: `INC-${new Date().getUTCFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`, reportedBy: ctx.user.name }),
  };
}
