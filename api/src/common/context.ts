import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { TenantDb, TenantInfo } from '../tenancy/tenant-clients.service';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  locale: string;
  roles: string[];
  perms: Set<string>;
  scope: { companyIds: string[]; establishmentIds: string[]; departmentIds: string[] };
  employeeId?: string | null;
}
export interface Ctx {
  tenant: TenantInfo;
  db: TenantDb;
  user: CurrentUser;
  ip?: string;
}

export const PERM_KEY = 's3_perm';
export const PUBLIC_KEY = 's3_public';
/** Require permission(s). Multiple = any of. */
export const Perm = (...perms: string[]) => SetMetadata(PERM_KEY, perms);
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const C = createParamDecorator((_: unknown, ec: ExecutionContext): Ctx => ec.switchToHttp().getRequest().ctx);

export function can(user: CurrentUser, perm: string): boolean {
  if (user.perms.has('*') || user.perms.has(perm)) return true;
  const mod = perm.split('.')[0];
  return user.perms.has(`${mod}.*`);
}
