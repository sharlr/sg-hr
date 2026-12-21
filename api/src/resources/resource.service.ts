import { Injectable } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';
import { Prisma } from '../../generated/tenant';
import { can, Ctx, CurrentUser } from '../common/context';
import { DomainError, forbidden, notFound } from '../common/errors';
import { AuditService, diff } from '../common/audit.service';
import { parse } from '../common/validation';
import { d, ymd } from '../common/dates';
import { RESOURCE_MAP } from './registry';
import { FieldDef, ResourceDef } from './types';

export interface ListQuery {
  page?: string; pageSize?: string; q?: string; sort?: string; dir?: string;
  [k: string]: string | undefined;
}

/** Org data-scope restriction for Employee rows. Empty scope arrays = unrestricted. */
export function employeeScope(user: CurrentUser): Record<string, unknown> {
  const w: Record<string, unknown> = {};
  if (user.scope.companyIds.length) w.companyId = { in: user.scope.companyIds };
  if (user.scope.establishmentIds.length) w.establishmentId = { in: user.scope.establishmentIds };
  if (user.scope.departmentIds.length) w.departmentId = { in: user.scope.departmentIds };
  return w;
}

/** Convert Prisma values for JSON output (Decimal → number, @db.Date → YYYY-MM-DD). */
export function serialize(v: unknown, dateOnly?: Set<string>, key?: string): unknown {
  if (v === null || v === undefined) return v;
  if (Prisma.Decimal.isDecimal(v)) return Number((v as Prisma.Decimal).toString());
  if (v instanceof Date) return key && dateOnly?.has(key) ? ymd(v) : v.toISOString();
  if (Array.isArray(v)) return v.map((x) => serialize(x, dateOnly));
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) o[k] = serialize(val, dateOnly, k);
    return o;
  }
  return v;
}

/** Known @db.Date column names across the tenant schema (serialised as YYYY-MM-DD). */
export const DATE_ONLY = new Set([
  'birthDate', 'idDocExpiry', 'hireDate', 'seniorityDate', 'exitDate', 'effectiveDate', 'startDate', 'endDate', 'probationEndDate', 'newEndDate', 'date',
  'noticeDate', 'openedAt', 'dueDate', 'validFrom', 'validTo', 'effectiveFrom', 'effectiveTo', 'issuedAt', 'expiresAt', 'assessedAt',
  'weaponPermitExpiry', 'residencePermitExpiry', 'workPermitExpiry', 'drivingLicenseExpiry', 'testDate',
]);

@Injectable()
export class ResourceService {
  constructor(private audit: AuditService) {}

  def(name: string, ctx: Ctx): ResourceDef {
    const def = RESOURCE_MAP.get(name);
    if (!def) throw notFound(`Resource ${name}`);
    if (def.feature && !ctx.tenant.features.includes(def.feature)) throw new DomainError('FEATURE_DISABLED', `${def.feature} is not enabled for this tenant`, 403);
    return def;
  }

  check(ctx: Ctx, def: ResourceDef, action: string) {
    if (!can(ctx.user, `${def.module}.${action}`)) throw forbidden(`Missing permission: ${def.module}.${action}`);
  }

  private delegate(ctx: Ctx, def: ResourceDef) {
    return (ctx.db as unknown as Record<string, any>)[def.model];
  }

  visibleFields(ctx: Ctx, def: ResourceDef) {
    return def.fields.filter((f) => !f.sensitive || can(ctx.user, f.sensitive));
  }

  private scopeWhere(ctx: Ctx, def: ResourceDef) {
    const sc = employeeScope(ctx.user);
    if (!Object.keys(sc).length) return {};
    if (def.model === 'employee') return sc;
    if (def.employeeScoped) return { employee: sc };
    return {};
  }

  private buildWhere(ctx: Ctx, def: ResourceDef, q: ListQuery) {
    const and: Record<string, unknown>[] = [];
    if (def.baseWhere) and.push(def.baseWhere);
    const sc = this.scopeWhere(ctx, def);
    if (Object.keys(sc).length) and.push(sc);
    if (q.q && def.search?.length) {
      and.push({ OR: def.search.map((f) => ({ [f]: { contains: q.q, mode: 'insensitive' } })) });
    }
    for (const f of def.fields) {
      const raw = q[`f_${f.name}`];
      if (raw === undefined || raw === '') continue;
      if (f.type === 'boolean') and.push({ [f.name]: raw === 'true' });
      else if (f.type === 'int') and.push({ [f.name]: parseInt(raw, 10) });
      else if (f.type === 'date') and.push({ [f.name]: d(raw) });
      else if (f.type === 'enum' && raw.includes(',')) and.push({ [f.name]: { in: raw.split(',') } });
      else and.push({ [f.name]: raw });
    }
    if (q.from && def.sort) and.push({ [def.sort.field]: { gte: d(q.from) } });
    if (q.to && def.sort) and.push({ [def.sort.field]: { lte: d(q.to) } });
    return and.length ? { AND: and } : {};
  }

  /** Resolve display labels of reference fields with one batched query per referenced resource. */
  async attachLabels(ctx: Ctx, def: ResourceDef, rows: Record<string, unknown>[]) {
    const refs = def.fields.filter((f) => f.type === 'ref' && f.ref);
    for (const f of refs) {
      const target = RESOURCE_MAP.get(f.ref!);
      if (!target) continue;
      const ids = [...new Set(rows.map((r) => r[f.name]).filter(Boolean))] as string[];
      if (!ids.length) continue;
      const select: Record<string, boolean> = { id: true };
      target.title.forEach((t) => (select[t] = true));
      const found: Record<string, unknown>[] = await (ctx.db as unknown as Record<string, any>)[target.model].findMany({ where: { id: { in: ids } }, select });
      const m = new Map(found.map((x) => [x.id as string, target.title.map((t) => serialize(x[t], DATE_ONLY, t)).filter((v) => v !== null && v !== undefined).join(' · ')]));
      for (const r of rows) {
        const id = r[f.name] as string;
        if (id) ((r._labels ??= {}) as Record<string, unknown>)[f.name] = m.get(id) ?? id;
      }
    }
  }

  strip(ctx: Ctx, def: ResourceDef, row: Record<string, unknown>) {
    for (const f of def.fields) if (f.sensitive && !can(ctx.user, f.sensitive)) delete row[f.name];
    return row;
  }

  async list(ctx: Ctx, name: string, q: ListQuery) {
    const def = this.def(name, ctx);
    this.check(ctx, def, 'view');
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const pageSize = Math.min(500, Math.max(1, parseInt(q.pageSize || '25', 10)));
    const where = this.buildWhere(ctx, def, q);
    const sortField = q.sort && def.fields.some((f) => f.name === q.sort) ? q.sort : def.sort?.field ?? (def.fields.some((f) => f.name === 'code') ? 'code' : 'id');
    const dir = (q.dir === 'desc' || (!q.dir && !q.sort && def.sort?.dir === 'desc')) ? 'desc' : 'asc';
    const dlg = this.delegate(ctx, def);
    const [total, rows] = await Promise.all([
      dlg.count({ where }),
      dlg.findMany({ where, orderBy: [{ [sortField]: dir }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const out = (rows as Record<string, unknown>[]).map((r) => this.strip(ctx, def, serialize(r, DATE_ONLY) as Record<string, unknown>));
    await this.attachLabels(ctx, def, out);
    return { data: out, total, page, pageSize };
  }

  async get(ctx: Ctx, name: string, id: string) {
    const def = this.def(name, ctx);
    this.check(ctx, def, 'view');
    const where = { AND: [{ id }, this.buildWhere(ctx, def, {})] };
    const row = await this.delegate(ctx, def).findFirst({ where });
    if (!row) throw notFound(name);
    const out = this.strip(ctx, def, serialize(row, DATE_ONLY) as Record<string, unknown>);
    await this.attachLabels(ctx, def, [out]);
    return out;
  }

  private zodFor(f: FieldDef, partial: boolean): ZodTypeAny {
    let z0: ZodTypeAny;
    switch (f.type) {
      case 'int': z0 = z.coerce.number().int(); if (f.min !== undefined) z0 = (z0 as z.ZodNumber).min(f.min); if (f.max !== undefined) z0 = (z0 as z.ZodNumber).max(f.max); break;
      case 'decimal': case 'money': z0 = z.coerce.number(); if (f.min !== undefined) z0 = (z0 as z.ZodNumber).min(f.min); break;
      case 'percent': z0 = z.coerce.number().min(0).max(1); break;
      case 'boolean': z0 = z.boolean(); break;
      case 'date': z0 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/); break;
      case 'datetime': z0 = z.string().refine((v) => !isNaN(Date.parse(v)), 'Invalid datetime'); break;
      case 'time': z0 = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/); break;
      case 'color': z0 = z.string().regex(/^#[0-9a-fA-F]{6}$/); break;
      case 'email': z0 = z.string().email(); break;
      case 'enum': z0 = z.enum(f.options as [string, ...string[]]); break;
      case 'ref': z0 = z.string().uuid(); break;
      case 'strings': z0 = z.array(z.string().min(1)); break;
      case 'ints': z0 = z.array(z.coerce.number().int()); break;
      case 'json': z0 = z.any(); break;
      default: z0 = z.string().max(f.type === 'text' ? 10000 : 300);
    }
    if (f.required && !partial && f.type !== 'boolean') {
      if (f.type === 'string' || f.type === 'text') z0 = (z0 as z.ZodString).min(1);
      return z0;
    }
    return z0.nullable().optional();
  }

  private toDb(fields: FieldDef[], input: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    for (const f of fields) {
      if (!(f.name in input)) continue;
      let v = input[f.name];
      if (v === '' && f.type !== 'string' && f.type !== 'text') v = null;
      if (v !== null && v !== undefined) {
        if (f.type === 'date') v = d(v as string);
        else if (f.type === 'datetime') v = new Date(v as string);
      }
      data[f.name] = v;
    }
    return data;
  }

  async create(ctx: Ctx, name: string, body: Record<string, unknown>) {
    const def = this.def(name, ctx);
    if (def.create === false) throw new DomainError('NOT_ALLOWED', `Records of ${name} are created through their dedicated workflow`, 405);
    this.check(ctx, def, 'create');
    const writable = this.visibleFields(ctx, def).filter((f) => !f.readOnly);
    const shape: Record<string, ZodTypeAny> = {};
    writable.forEach((f) => (shape[f.name] = this.zodFor(f, false)));
    const input = parse(z.object(shape).strict(), body) as Record<string, unknown>;
    for (const f of writable) if (input[f.name] === undefined && f.default !== undefined) input[f.name] = f.default;
    let data = this.toDb(writable, input);
    if (def.hooks?.beforeCreate) data = await def.hooks.beforeCreate(ctx, data);
    const row = await this.delegate(ctx, def).create({ data });
    await this.audit.log(ctx, 'CREATE', def.model, row.id, null, data);
    if (def.hooks?.afterWrite) await def.hooks.afterWrite(ctx, row, null);
    return this.get(ctx, name, row.id);
  }

  async update(ctx: Ctx, name: string, id: string, body: Record<string, unknown>) {
    const def = this.def(name, ctx);
    if (def.update === false) throw new DomainError('NOT_ALLOWED', `Records of ${name} are modified through their dedicated workflow`, 405);
    this.check(ctx, def, 'update');
    const old = await this.delegate(ctx, def).findFirst({ where: { AND: [{ id }, this.buildWhere(ctx, def, {})] } });
    if (!old) throw notFound(name);
    const writable = this.visibleFields(ctx, def).filter((f) => !f.readOnly && !f.createOnly);
    const shape: Record<string, ZodTypeAny> = {};
    writable.forEach((f) => (shape[f.name] = this.zodFor(f, true)));
    // allow clients to send back read-only/create-only fields unchanged: they are ignored
    const filtered = Object.fromEntries(Object.entries(body).filter(([k]) => writable.some((f) => f.name === k)));
    const input = parse(z.object(shape), filtered) as Record<string, unknown>;
    let data = this.toDb(writable, input);
    if (def.hooks?.beforeUpdate) data = await def.hooks.beforeUpdate(ctx, old, data);
    const { o, n, changed } = diff(old, data);
    if (!changed) return this.get(ctx, name, id);
    const row = await this.delegate(ctx, def).update({ where: { id }, data });
    await this.audit.log(ctx, 'UPDATE', def.model, id, o, n);
    if (def.hooks?.afterWrite) await def.hooks.afterWrite(ctx, row, old);
    return this.get(ctx, name, id);
  }

  async remove(ctx: Ctx, name: string, id: string) {
    const def = this.def(name, ctx);
    if (!def.remove) throw new DomainError('NOT_ALLOWED', `Records of ${name} cannot be deleted (history must be retained)`, 405);
    this.check(ctx, def, 'delete');
    const old = await this.delegate(ctx, def).findFirst({ where: { AND: [{ id }, this.buildWhere(ctx, def, {})] } });
    if (!old) throw notFound(name);
    if (def.remove === 'active') await this.delegate(ctx, def).update({ where: { id }, data: { active: false } });
    else if (def.remove === 'deletedAt') await this.delegate(ctx, def).update({ where: { id }, data: { deletedAt: new Date() } });
    else await this.delegate(ctx, def).delete({ where: { id } });
    await this.audit.log(ctx, def.remove === 'hard' ? 'DELETE' : 'DEACTIVATE', def.model, id, old, null);
    return { ok: true };
  }

  /** Lightweight options for select inputs. */
  async options(ctx: Ctx, name: string, q?: string, ids?: string[]) {
    const def = this.def(name, ctx);
    // options expose only id + label; employee/candidate lists still require their module permission
    if (['employees', 'recruitment'].includes(def.module) && !can(ctx.user, `${def.module}.view`)) throw forbidden();
    const select: Record<string, boolean> = { id: true };
    def.title.forEach((t) => (select[t] = true));
    const and: Record<string, unknown>[] = [];
    if (def.baseWhere) and.push(def.baseWhere);
    if (def.fields.some((f) => f.name === 'active')) and.push({ active: true });
    const sc = this.scopeWhere(ctx, def);
    if (Object.keys(sc).length) and.push(sc);
    if (ids?.length) and.push({ id: { in: ids } });
    else if (q && def.search?.length) and.push({ OR: def.search.map((f) => ({ [f]: { contains: q, mode: 'insensitive' } })) });
    const rows: Record<string, unknown>[] = await this.delegate(ctx, def).findMany({ where: and.length ? { AND: and } : {}, select, take: 50, orderBy: { [def.title[0]]: 'asc' } });
    return rows.map((r) => ({ id: r.id, label: def.title.map((t) => serialize(r[t], DATE_ONLY, t)).join(' · ') }));
  }
}
