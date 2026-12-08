import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { TenantClients } from '../tenancy/tenant-clients.service';
import { C, Ctx, Public } from '../common/context';
import { parse } from '../common/validation';
import { DomainError } from '../common/errors';
import { AuditService } from '../common/audit.service';

const Login = z.object({ tenant: z.string().min(2), email: z.string().regex(/^[^@\s]+@[^@\s]+$/).max(200), password: z.string().min(1) });
const ChangePwd = z.object({ current: z.string(), next: z.string().min(10).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/) });

/** Software editor (vendor) — fixed. */
const VENDOR_NAME = 'NEXUS RAJAN S.A.R.L';

/** Simple in-memory brute-force protection: 8 failures / 15 min per tenant+email+ip. */
const failures = new Map<string, number[]>();

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private clients: TenantClients, private jwt: JwtService, private audit: AuditService) {}

  @Public()
  @Post('login')
  async login(@Body() body: unknown, @Req() req: { ip?: string; headers: Record<string, string> }) {
    const dto = parse(Login, body);
    const key = `${dto.tenant.toUpperCase()}|${dto.email.toLowerCase()}|${req.ip}`;
    const now = Date.now();
    const recent = (failures.get(key) || []).filter((t) => now - t < 15 * 60000);
    if (recent.length >= 8) throw new DomainError('TOO_MANY_ATTEMPTS', 'Too many failed attempts, retry later', 429);

    let tenantCtx;
    try {
      tenantCtx = await this.clients.forCode(dto.tenant);
    } catch {
      failures.set(key, [...recent, now]);
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid credentials', 401);
    }
    const { db, tenant } = tenantCtx;
    const user = await db.user.findUnique({ where: { email: dto.email.toLowerCase() }, include: { roles: { include: { role: true } } } });
    const ok = !!user && user.active && (await bcrypt.compare(dto.password, user.passwordHash));
    await db.loginEvent.create({
      data: { userId: user?.id, email: dto.email.toLowerCase(), success: ok, reason: ok ? null : !user ? 'UNKNOWN_USER' : !user.active ? 'INACTIVE' : 'BAD_PASSWORD', ip: req.ip, userAgent: String(req.headers['user-agent'] || '').slice(0, 300) },
    });
    if (!ok || !user) {
      failures.set(key, [...recent, now]);
      throw new DomainError('INVALID_CREDENTIALS', 'Invalid credentials', 401);
    }
    failures.delete(key);
    await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const token = await this.jwt.signAsync({ sub: user.id, tid: tenant.code, sid: randomUUID() });
    return {
      token,
      user: { id: user.id, name: user.name, email: user.email, locale: user.locale, roles: user.roles.map((r) => r.role.code), mustChangePassword: user.mustChangePassword },
      tenant: { code: tenant.code, name: tenant.name, isDemo: tenant.isDemo, features: tenant.features },
    };
  }

  /** Public branding for the login page. The software editor (vendor) name is fixed, not tenant-editable. */
  @Public()
  @Get('branding')
  branding() {
    return { vendorName: VENDOR_NAME, version: process.env.APP_VERSION || 'dev' };
  }

  /** Public: the tenant's logo for its login page (https://host/<tenant>). 404 when unknown tenant or no logo. */
  @Public()
  @Get('logo/:tenant')
  async logo(@Param('tenant') code: string, @Res() res: Response) {
    let value: unknown;
    try {
      const { db } = await this.clients.forCode(code);
      value = (await db.setting.findUnique({ where: { key: 'tenant.logo' } }))?.value;
    } catch { /* unknown or inactive tenant: same answer as "no logo" */ }
    const m = typeof value === 'string' ? /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(value) : null;
    if (!m) throw new DomainError('NOT_FOUND', 'No logo', 404);
    res.set({ 'Content-Type': m[1], 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(m[2], 'base64'));
  }

  @Get('me')
  async me(@C() ctx: Ctx) {
    // Tenant display name: editable by the tenant admin (setting tenant.displayName), defaults to the registered tenant name
    const s = await ctx.db.setting.findUnique({ where: { key: 'tenant.displayName' } });
    const tenantName = (typeof s?.value === 'string' && s.value.trim()) || ctx.tenant.name;
    return {
      branding: { vendorName: VENDOR_NAME, tenantName, version: process.env.APP_VERSION || 'dev' },
      user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, locale: ctx.user.locale, roles: ctx.user.roles, permissions: [...ctx.user.perms], employeeId: ctx.user.employeeId },
      tenant: { code: ctx.tenant.code, name: ctx.tenant.name, isDemo: ctx.tenant.isDemo, features: ctx.tenant.features },
    };
  }

  @Post('logout')
  async logout(@C() ctx: Ctx) {
    await this.audit.log(ctx, 'LOGOUT', 'session', ctx.user.id);
    return { ok: true };
  }

  @Post('password')
  async changePassword(@C() ctx: Ctx, @Body() body: unknown) {
    const dto = parse(ChangePwd, body);
    const u = await ctx.db.user.findUniqueOrThrow({ where: { id: ctx.user.id } });
    if (!(await bcrypt.compare(dto.current, u.passwordHash))) throw new DomainError('INVALID_CREDENTIALS', 'Current password incorrect', 400);
    await ctx.db.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(dto.next, 10), mustChangePassword: false } });
    await this.audit.log(ctx, 'PASSWORD_CHANGE', 'user', u.id);
    return { ok: true };
  }

  @Post('locale')
  async setLocale(@C() ctx: Ctx, @Body() body: unknown) {
    const { locale } = parse(z.object({ locale: z.enum(['fr', 'en', 'ar']) }), body);
    await ctx.db.user.update({ where: { id: ctx.user.id }, data: { locale } });
    return { ok: true };
  }
}
