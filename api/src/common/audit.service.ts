import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/tenant';
import type { Ctx } from './context';

const SECRET_KEYS = /password|hash|token|secret/i;
function clean(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (v instanceof Date) return v.toISOString();
  if (Prisma.Decimal.isDecimal(v)) return (v as Prisma.Decimal).toString();
  if (Array.isArray(v)) return v.map(clean);
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) o[k] = SECRET_KEYS.test(k) ? '***' : clean(val);
    return o;
  }
  return v;
}

/** Diff two flat records, returning only changed keys. */
export function diff(oldV: Record<string, unknown>, newV: Record<string, unknown>) {
  const o: Record<string, unknown> = {};
  const n: Record<string, unknown> = {};
  for (const k of Object.keys(newV)) {
    const a = JSON.stringify(clean(oldV?.[k]));
    const b = JSON.stringify(clean(newV[k]));
    if (a !== b) { o[k] = clean(oldV?.[k]); n[k] = clean(newV[k]); }
  }
  return { o, n, changed: Object.keys(n).length > 0 };
}

/** Append-only audit trail (DB trigger forbids update/delete of audit rows). */
@Injectable()
export class AuditService {
  async log(ctx: Ctx, action: string, entity: string, entityId: string | null, oldValues?: unknown, newValues?: unknown, reason?: string) {
    await ctx.db.auditEvent.create({
      data: {
        userId: ctx.user?.id, userName: ctx.user?.name, action, entity, entityId: entityId ?? undefined,
        oldValues: (clean(oldValues) as object) ?? undefined, newValues: (clean(newValues) as object) ?? undefined,
        reason, ip: ctx.ip,
      },
    });
  }
}
