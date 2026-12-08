import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { TenantClients } from '../tenancy/tenant-clients.service';
import { can, CurrentUser, PERM_KEY, PUBLIC_KEY } from '../common/context';
import { DomainError, forbidden } from '../common/errors';

interface Cached { user: CurrentUser; at: number }

/**
 * Global guard. Tenant identity comes ONLY from the signed JWT (claim `tid`),
 * never from a client-supplied header. Permissions are enforced server-side.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private cache = new Map<string, Cached>();
  constructor(private reflector: Reflector, private jwt: JwtService, private clients: TenantClients) {}

  async canActivate(ec: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [ec.getHandler(), ec.getClass()]);
    const req = ec.switchToHttp().getRequest();
    if (isPublic) return true;
    if (req.path?.startsWith('/api/platform') || req.path?.startsWith('/platform')) return true; // platform token checked in controller

    const header: string = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new DomainError('UNAUTHENTICATED', 'Authentication required', 401);
    let payload: { sub: string; tid: string; sid: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new DomainError('UNAUTHENTICATED', 'Invalid or expired session', 401);
    }
    const { db, tenant } = await this.clients.forCode(payload.tid);
    const key = `${tenant.code}:${payload.sub}`;
    let cached = this.cache.get(key);
    if (!cached || Date.now() - cached.at > 15000) {
      const u = await db.user.findUnique({ where: { id: payload.sub }, include: { roles: { include: { role: true } } } });
      if (!u || !u.active) throw new DomainError('UNAUTHENTICATED', 'User inactive', 401);
      const perms = new Set<string>(u.roles.flatMap((r) => r.role.permissions));
      cached = {
        at: Date.now(),
        user: {
          id: u.id, name: u.name, email: u.email, locale: u.locale, roles: u.roles.map((r) => r.role.code), perms,
          scope: { companyIds: u.scopeCompanyIds, establishmentIds: u.scopeEstablishmentIds, departmentIds: u.scopeDepartmentIds },
          employeeId: u.employeeId,
        },
      };
      this.cache.set(key, cached);
    }
    req.ctx = { tenant, db, user: cached.user, ip: req.ip };

    const required = this.reflector.getAllAndOverride<string[]>(PERM_KEY, [ec.getHandler(), ec.getClass()]);
    if (required?.length && !required.some((p) => can(cached!.user, p))) {
      await db.auditEvent.create({
        data: { userId: cached.user.id, userName: cached.user.name, action: 'ACCESS_DENIED', entity: 'route', entityId: `${req.method} ${req.path}`, newValues: { required }, ip: req.ip },
      }).catch(() => undefined);
      throw forbidden(`Missing permission: ${required.join(' | ')}`);
    }
    return true;
  }

  invalidate(tenantCode: string, userId: string) {
    this.cache.delete(`${tenantCode}:${userId}`);
  }
}
