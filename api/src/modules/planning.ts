import { Body, Controller, Get, Injectable, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, isoWeekday, localToUtc, minutesBetween, utcToLocalHm, ymd } from '../common/dates';
import { num } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { getSetting, notifyEmployees } from './shared';
import { weekStartOf } from './attendance';
import type { TenantDb } from '../tenancy/tenant-clients.service';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const CreateAssignment = z.object({
  employeeId: z.string().uuid(), postId: z.string().uuid().nullable().optional(), date: zDate,
  templateId: z.string().uuid().nullable().optional(), startTime: time.optional(), endTime: time.optional(), notes: z.string().max(500).optional(), force: z.boolean().optional(),
});
const UpdateAssignment = z.object({ employeeId: z.string().uuid().optional(), postId: z.string().uuid().nullable().optional(), startTime: time.optional(), endTime: time.optional(), notes: z.string().max(500).optional(), reason: z.string().max(500).optional(), force: z.boolean().optional() });
/** Chosen posts; null = shifts without a post; absent = everything. */
const PostIds = z.array(z.string().uuid().nullable()).min(1).optional();
const inPosts = (ids?: (string | null)[]): Prisma.ScheduleAssignmentWhereInput => (ids ? { OR: [{ postId: { in: ids.filter((x): x is string => !!x) } }, ...(ids.includes(null) ? [{ postId: null }] : [])] } : {});
const Copy = z.object({ fromStart: zDate, fromEnd: zDate, toStart: zDate, siteId: z.string().uuid().optional(), postIds: PostIds });
const Publish = z.object({ from: zDate, to: zDate, siteId: z.string().uuid().optional() });
const Cycle = z.object({ cycleId: z.string().uuid().optional(), templateId: z.string().uuid().optional(), weekdays: z.array(z.coerce.number().int().min(1).max(7)).default([1, 2, 3, 4, 5, 6]), employeeIds: z.array(z.string().uuid()).min(1), postId: z.string().uuid().nullable().optional(), from: zDate, to: zDate, offset: z.coerce.number().int().min(0).default(0), stagger: z.coerce.number().int().min(1).optional(), reliefEmployeeId: z.string().uuid().nullable().optional(), dryRun: z.boolean().optional() }).refine((v) => !!v.cycleId !== !!v.templateId, { message: 'cycleId or templateId (exactly one)' });
const CancelPlanned = z.object({ from: zDate, to: zDate, siteId: z.string().uuid().optional(), postIds: PostIds, reason: z.string().min(2).max(500) });
const Swap = z.object({ assignmentId: z.string().uuid(), toEmployeeId: z.string().uuid(), toAssignmentId: z.string().uuid().nullable().optional(), reason: z.string().max(500).optional(), force: z.boolean().optional() });

export interface Violation { code: string; message: string }

/**
 * Rotation plan: shift code worked by each agent (index) on day k. Agents start the cycle `stagger` days apart.
 * With a relief agent (who = -1), the shift left uncovered on a day (full-timers' rest day) goes to the relief —
 * e.g. H24 7/7 with 2 mornings / 2 evenings / 2 nights / 1 rest: 3 full-timers + 1 relief = 3.5 agents.
 */
export function planCycle(pattern: string[], employees: number, days: number, offset: number, stagger: number, relief: boolean) {
  const shifts: { who: number; k: number; code: string }[] = [];
  const uncovered: { k: number; code: string }[] = [];
  const codes = [...new Set(pattern.filter((c) => c !== 'REST'))];
  for (let k = 0; k < days; k++) {
    const today: string[] = [];
    for (let ei = 0; ei < employees; ei++) {
      const code = pattern[(k + offset + ei * stagger) % pattern.length];
      if (code && code !== 'REST') { shifts.push({ who: ei, k, code }); today.push(code); }
    }
    if (!relief) continue;
    const gaps = codes.filter((c) => !today.includes(c));
    if (gaps[0]) shifts.push({ who: -1, k, code: gaps[0] });
    for (const code of gaps.slice(1)) uncovered.push({ k, code });
  }
  return { shifts, uncovered };
}

/** Hours of a requirement slot (HH:MM → HH:MM, may end the next day; equal times = 24 h). */
export function slotHours(start: string, end: string) {
  const m = (x: string) => +x.slice(0, 2) * 60 + +x.slice(3, 5);
  return ((m(end) - m(start) + 1440) % 1440 || 1440) / 60;
}

@Injectable()
export class PlanningService {
  constructor(private audit: AuditService) {}

  /** Theoretical times: from a template or explicit HH:MM; end <= start means next day (night shift). */
  async resolveTimes(db: TenantDb, date: string, templateId?: string | null, start?: string, end?: string) {
    let s = start, e = end;
    if (templateId) {
      const t = await db.shiftTemplate.findUnique({ where: { id: templateId } });
      if (!t) throw new DomainError('INVALID_REFERENCE', 'Unknown shift template', 400);
      s = s ?? t.startTime; e = e ?? t.endTime;
    }
    if (!s || !e) throw new DomainError('VALIDATION_FAILED', 'Start and end times (or a template) are required', 400);
    const startAt = localToUtc(date, s);
    let endAt = localToUtc(date, e);
    if (endAt <= startAt) endAt = localToUtc(ymd(addDays(d(date), 1)), e);
    return { startAt, endAt };
  }

  /** Legal / collective-agreement working-time limits + approved leave/absence conflicts. */
  async checkConstraints(db: TenantDb, employeeId: string, date: string, startAt: Date, endAt: Date, excludeId?: string): Promise<Violation[]> {
    const v: Violation[] = [];
    const rule = await db.workTimeRule.findFirst({ where: { active: true, effectiveFrom: { lte: d(date) } }, orderBy: { effectiveFrom: 'desc' } });
    const day = d(date);
    const notMe = excludeId ? { id: { not: excludeId } } : {};
    const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { status: true, exitDate: true } });
    if (!emp) throw notFound('Employee');
    if (emp.status === 'EXITED' && emp.exitDate && emp.exitDate < day) v.push({ code: 'EMPLOYEE_EXITED', message: 'Employee has left the organisation' });
    const overlap = await db.scheduleAssignment.findFirst({ where: { employeeId, status: { not: 'CANCELLED' }, startAt: { lt: endAt }, endAt: { gt: startAt }, ...notMe } });
    if (overlap) v.push({ code: 'SHIFT_OVERLAP', message: `Overlaps an existing shift on ${ymd(overlap.date)}` });
    const leave = await db.absence.findFirst({ where: { employeeId, status: 'APPROVED', date: { lte: day }, endDate: { gte: day } } });
    if (leave) v.push({ code: 'LEAVE_CONFLICT', message: `Approved absence/leave on ${date}` });
    const pendingLeave = await db.leaveRequest.findFirst({ where: { employeeId, status: 'APPROVED', startDate: { lte: day }, endDate: { gte: day } } });
    if (pendingLeave && !leave) v.push({ code: 'LEAVE_CONFLICT', message: `Approved leave on ${date}` });
    if (rule) {
      const mins = minutesBetween(startAt, endAt);
      const sameDay = await db.scheduleAssignment.findMany({ where: { employeeId, date: day, status: { not: 'CANCELLED' }, ...notMe } });
      const dayTotal = mins + sameDay.reduce((s, a) => s + minutesBetween(a.startAt, a.endAt), 0);
      if (dayTotal > num(rule.maxDailyHours) * 60) v.push({ code: 'MAX_DAILY_HOURS', message: `Daily limit ${rule.maxDailyHours}h exceeded (${(dayTotal / 60).toFixed(1)}h)` });
      const weekStart = weekStartOf(date); // Saturday → Friday, as for the weekly overtime
      const week = await db.scheduleAssignment.findMany({ where: { employeeId, date: { gte: weekStart, lte: addDays(weekStart, 6) }, status: { not: 'CANCELLED' }, ...notMe } });
      const weekTotal = mins + week.reduce((s, a) => s + minutesBetween(a.startAt, a.endAt), 0);
      if (weekTotal > num(rule.maxWeeklyHours) * 60) v.push({ code: 'MAX_WEEKLY_HOURS', message: `Weekly limit ${rule.maxWeeklyHours}h exceeded (${(weekTotal / 60).toFixed(1)}h)` });
      const restMs = num(rule.minRestHours) * 3600000;
      const near = await db.scheduleAssignment.findFirst({
        where: { employeeId, status: { not: 'CANCELLED' }, ...notMe, OR: [{ endAt: { gt: new Date(startAt.getTime() - restMs), lte: startAt } }, { startAt: { gte: endAt, lt: new Date(endAt.getTime() + restMs) } }] },
      });
      if (near) v.push({ code: 'MIN_REST', message: `Minimum rest of ${rule.minRestHours}h between shifts not respected` });
    }
    return v;
  }

  async list(ctx: Ctx, q: { from: string; to: string; siteId?: string; postId?: string; employeeId?: string; status?: string }) {
    const where: Prisma.ScheduleAssignmentWhereInput = {
      date: { gte: d(q.from), lte: d(q.to) }, employee: employeeScope(ctx.user),
      ...(q.postId ? { postId: q.postId } : {}), ...(q.siteId ? { post: { siteId: q.siteId } } : {}), ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.status ? { status: q.status } : { status: { not: 'CANCELLED' } }),
    };
    const rows = await ctx.db.scheduleAssignment.findMany({
      where, orderBy: [{ date: 'asc' }, { startAt: 'asc' }], take: 5000,
      include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, post: { select: { id: true, code: true, name: true, site: { select: { code: true, name: true } } } }, template: { select: { code: true, color: true } } },
    });
    return serialize(rows.map((r) => ({ ...r, startLocal: utcToLocalHm(r.startAt), endLocal: utcToLocalHm(r.endAt) })), DATE_ONLY);
  }

  async create(ctx: Ctx, body: unknown) {
    const dto = parse(CreateAssignment, body);
    const { startAt, endAt } = await this.resolveTimes(ctx.db, dto.date, dto.templateId, dto.startTime, dto.endTime);
    const violations = await this.checkConstraints(ctx.db, dto.employeeId, dto.date, startAt, endAt);
    const blocking = violations.filter((x) => x.code === 'SHIFT_OVERLAP' || x.code === 'EMPLOYEE_EXITED' || !dto.force);
    if (blocking.length) throw new DomainError('PLANNING_CONSTRAINT', blocking.map((x) => x.message).join('; '), 409, violations);
    const a = await ctx.db.scheduleAssignment.create({
      data: { employeeId: dto.employeeId, postId: dto.postId ?? null, templateId: dto.templateId ?? null, date: d(dto.date), startAt, endAt, notes: dto.notes, createdBy: ctx.user.name, changes: { create: { changeType: 'CREATE', newValues: { date: dto.date, startAt, endAt, postId: dto.postId ?? null, forcedViolations: violations.map((x) => x.code) } as object, by: ctx.user.name } } },
    });
    await this.audit.log(ctx, 'CREATE', 'scheduleAssignment', a.id, null, { ...dto, warnings: violations });
    return { ...serialize(a, DATE_ONLY) as object, warnings: violations };
  }

  async update(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(UpdateAssignment, body);
    const a = await ctx.db.scheduleAssignment.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!a) throw notFound('Shift');
    if (a.status === 'CANCELLED') throw new DomainError('INVALID_STATE', 'Cancelled shift', 409);
    const date = ymd(a.date);
    const times = dto.startTime || dto.endTime ? await this.resolveTimes(ctx.db, date, null, dto.startTime ?? utcToLocalHm(a.startAt), dto.endTime ?? utcToLocalHm(a.endAt)) : { startAt: a.startAt, endAt: a.endAt };
    const employeeId = dto.employeeId ?? a.employeeId;
    const violations = await this.checkConstraints(ctx.db, employeeId, date, times.startAt, times.endAt, id);
    const blocking = violations.filter((x) => x.code === 'SHIFT_OVERLAP' || !dto.force);
    if (blocking.length) throw new DomainError('PLANNING_CONSTRAINT', blocking.map((x) => x.message).join('; '), 409, violations);
    const data = { employeeId, postId: dto.postId === undefined ? a.postId : dto.postId, startAt: times.startAt, endAt: times.endAt, notes: dto.notes ?? a.notes, version: a.version + 1 };
    const u = await ctx.db.scheduleAssignment.update({ where: { id }, data: { ...data, changes: { create: { changeType: 'UPDATE', oldValues: { employeeId: a.employeeId, postId: a.postId, startAt: a.startAt, endAt: a.endAt } as object, newValues: { ...data, reason: dto.reason } as object, by: ctx.user.name } } } });
    if (a.status === 'PUBLISHED') await notifyEmployees(ctx.db, [...new Set([a.employeeId, employeeId])], 'Planning modifié', `Votre poste du ${date} a été modifié.`, '/planning/schedule');
    await this.audit.log(ctx, 'UPDATE', 'scheduleAssignment', id, { startAt: a.startAt, endAt: a.endAt, employeeId: a.employeeId }, data, dto.reason);
    return serialize(u, DATE_ONLY);
  }

  async cancel(ctx: Ctx, id: string, reason?: string) {
    const a = await ctx.db.scheduleAssignment.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!a) throw notFound('Shift');
    const u = await ctx.db.scheduleAssignment.update({ where: { id }, data: { status: 'CANCELLED', version: a.version + 1, changes: { create: { changeType: 'CANCEL', oldValues: { status: a.status }, newValues: { status: 'CANCELLED', reason }, by: ctx.user.name } } } });
    if (a.status === 'PUBLISHED') await notifyEmployees(ctx.db, [a.employeeId], 'Poste annulé', `Votre poste du ${ymd(a.date)} est annulé.`, '/planning/schedule');
    await this.audit.log(ctx, 'CANCEL', 'scheduleAssignment', id, { status: a.status }, { status: 'CANCELLED' }, reason);
    return serialize(u, DATE_ONLY);
  }

  async history(ctx: Ctx, id: string) {
    return serialize(await ctx.db.scheduleChange.findMany({ where: { assignmentId: id }, orderBy: { at: 'asc' } }), DATE_ONLY);
  }

  async copy(ctx: Ctx, body: unknown) {
    const dto = parse(Copy, body);
    const shiftDays = Math.round((d(dto.toStart).getTime() - d(dto.fromStart).getTime()) / 86400000);
    if (shiftDays === 0) throw new DomainError('VALIDATION_FAILED', 'Target period equals source period', 400);
    const src = await ctx.db.scheduleAssignment.findMany({ where: { date: { gte: d(dto.fromStart), lte: d(dto.fromEnd) }, status: { not: 'CANCELLED' }, employee: employeeScope(ctx.user), ...inPosts(dto.postIds), ...(dto.siteId ? { post: { siteId: dto.siteId } } : {}) } });
    let created = 0;
    const skipped: { employeeId: string; date: string; reason: string }[] = [];
    for (const a of src) {
      const date = ymd(addDays(a.date, shiftDays));
      const startAt = new Date(a.startAt.getTime() + shiftDays * 86400000);
      const endAt = new Date(a.endAt.getTime() + shiftDays * 86400000);
      const v = await this.checkConstraints(ctx.db, a.employeeId, date, startAt, endAt);
      if (v.length) { skipped.push({ employeeId: a.employeeId, date, reason: v.map((x) => x.code).join(',') }); continue; }
      await ctx.db.scheduleAssignment.create({ data: { employeeId: a.employeeId, postId: a.postId, templateId: a.templateId, date: d(date), startAt, endAt, createdBy: ctx.user.name, changes: { create: { changeType: 'COPY', newValues: { copiedFrom: a.id }, by: ctx.user.name } } } });
      created++;
    }
    await this.audit.log(ctx, 'COPY', 'schedule', null, null, { ...dto, created, skipped: skipped.length });
    return { created, skipped };
  }

  async generateCycle(ctx: Ctx, body: unknown) {
    const dto = parse(Cycle, body);
    const all = await ctx.db.shiftTemplate.findMany();
    const templates = new Map(all.map((t) => [t.code, t]));
    // Fixed schedule = a one-day 'cycle' of the chosen template, restricted to the chosen ISO weekdays.
    const fixed = dto.templateId ? all.find((t) => t.id === dto.templateId) : null;
    if (dto.templateId && !fixed) throw notFound('Shift template');
    const cycle = fixed ? { code: `FIXE:${fixed.code}`, pattern: [fixed.code] } : await ctx.db.rotationCycle.findUnique({ where: { id: dto.cycleId } });
    if (!cycle || !cycle.pattern.length) throw notFound('Rotation cycle');
    const days = Math.round((d(dto.to).getTime() - d(dto.from).getTime()) / 86400000) + 1;
    const n = dto.employeeIds.length;
    const stagger = dto.stagger ?? (fixed ? 1 : Math.max(1, Math.floor(cycle.pattern.length / n)));
    const relief = !fixed && !!dto.reliefEmployeeId;
    if (relief && dto.employeeIds.includes(dto.reliefEmployeeId!)) throw new DomainError('VALIDATION_FAILED', 'The relief agent must not be one of the full-time agents', 400);
    const plan = planCycle(cycle.pattern, n, days, dto.offset, fixed ? 0 : stagger, relief);
    let created = 0;
    const skipped: { employeeId: string; date: string; reason: string }[] = [];
    const proposals: { employeeId: string; date: string; code: string; start: string; end: string; relief: boolean; violations: string[] }[] = [];
    for (const s of plan.shifts) {
      const employeeId = s.who < 0 ? dto.reliefEmployeeId! : dto.employeeIds[s.who];
      const date = ymd(addDays(d(dto.from), s.k));
      if (fixed && !dto.weekdays.includes(isoWeekday(d(date)))) continue;
      const t = templates.get(s.code);
      if (!t) { skipped.push({ employeeId, date, reason: `UNKNOWN_TEMPLATE ${s.code}` }); continue; }
      const { startAt, endAt } = await this.resolveTimes(ctx.db, date, t.id);
      const v = await this.checkConstraints(ctx.db, employeeId, date, startAt, endAt);
      if (dto.dryRun) { proposals.push({ employeeId, date, code: t.code, start: utcToLocalHm(startAt), end: utcToLocalHm(endAt), relief: s.who < 0, violations: v.map((x) => x.code) }); continue; }
      if (v.length) { skipped.push({ employeeId, date, reason: v.map((x) => x.code).join(',') }); continue; }
      await ctx.db.scheduleAssignment.create({ data: { employeeId, postId: dto.postId ?? null, templateId: t.id, date: d(date), startAt, endAt, createdBy: ctx.user.name, changes: { create: { changeType: 'CREATE', newValues: { cycle: cycle.code, relief: s.who < 0 }, by: ctx.user.name } } } });
      created++;
    }
    const uncovered = plan.uncovered.map((u) => ({ date: ymd(addDays(d(dto.from), u.k)), code: u.code }));
    if (dto.dryRun) return { proposals, uncovered, stagger };
    await this.audit.log(ctx, 'GENERATE_CYCLE', 'schedule', null, null, { cycle: cycle.code, created, skipped: skipped.length });
    return { created, skipped, uncovered };
  }

  /** Cancels the shifts still PLANNED (not published) in a period — to redo a planning without deleting shifts one by one. */
  async cancelPlanned(ctx: Ctx, body: unknown) {
    const dto = parse(CancelPlanned, body);
    const where: Prisma.ScheduleAssignmentWhereInput = { date: { gte: d(dto.from), lte: d(dto.to) }, status: 'PLANNED', employee: employeeScope(ctx.user), ...inPosts(dto.postIds), ...(dto.siteId ? { post: { siteId: dto.siteId } } : {}) };
    const rows = await ctx.db.scheduleAssignment.findMany({ where, select: { id: true } });
    await ctx.db.$transaction([
      ctx.db.scheduleAssignment.updateMany({ where: { id: { in: rows.map((x) => x.id) } }, data: { status: 'CANCELLED', version: { increment: 1 } } }),
      ctx.db.scheduleChange.createMany({ data: rows.map((x) => ({ assignmentId: x.id, changeType: 'CANCEL', oldValues: { status: 'PLANNED' }, newValues: { status: 'CANCELLED', reason: dto.reason }, by: ctx.user.name })) }),
    ]);
    await this.audit.log(ctx, 'CANCEL_PLANNED', 'schedule', null, null, { ...dto, cancelled: rows.length }, dto.reason);
    return { cancelled: rows.length };
  }

  /** Full-time equivalents needed per post = weekly hours of its requirements / weekly working hours (e.g. H24 7/7 = 168 h / 48 h = 3.5). */
  async fte(ctx: Ctx) {
    const weekly = await getSetting(ctx.db, 'overtime.weeklyThresholdHours', 48);
    const today = d(ymd(new Date()));
    const reqs = await ctx.db.staffingRequirement.findMany({ where: { active: true, validFrom: { lte: today }, OR: [{ validTo: null }, { validTo: { gte: today } }] } });
    const by = new Map<string, number>();
    for (const x of reqs) by.set(x.postId, (by.get(x.postId) ?? 0) + slotHours(x.startTime, x.endTime) * num(x.headcount) * x.weekdays.length);
    return { weeklyHours: weekly, posts: [...by].map(([postId, hours]) => ({ postId, hours: Math.round(hours * 100) / 100, fte: Math.round((hours / weekly) * 100) / 100 })) };
  }

  async publish(ctx: Ctx, body: unknown) {
    const dto = parse(Publish, body);
    const where: Prisma.ScheduleAssignmentWhereInput = { date: { gte: d(dto.from), lte: d(dto.to) }, status: 'PLANNED', employee: employeeScope(ctx.user), ...(dto.siteId ? { post: { siteId: dto.siteId } } : {}) };
    const rows = await ctx.db.scheduleAssignment.findMany({ where, select: { id: true, employeeId: true } });
    await ctx.db.scheduleAssignment.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: 'PUBLISHED' } });
    await ctx.db.scheduleChange.createMany({ data: rows.map((r) => ({ assignmentId: r.id, changeType: 'PUBLISH', newValues: { status: 'PUBLISHED' }, by: ctx.user.name })) });
    await notifyEmployees(ctx.db, [...new Set(rows.map((r) => r.employeeId))], 'Planning publié', `Votre planning du ${dto.from} au ${dto.to} est disponible.`, '/planning/schedule');
    await this.audit.log(ctx, 'PUBLISH', 'schedule', null, null, { ...dto, count: rows.length });
    return { published: rows.length };
  }

  /** Staffing requirements vs planned headcount per post / date / slot, with under/over alerts. */
  async coverage(ctx: Ctx, q: { from: string; to: string; siteId?: string; clientId?: string }) {
    const reqs = await ctx.db.staffingRequirement.findMany({
      where: { active: true, validFrom: { lte: d(q.to) }, OR: [{ validTo: null }, { validTo: { gte: d(q.from) } }], post: { active: true, ...(q.siteId ? { siteId: q.siteId } : {}), ...(q.clientId ? { site: { clientId: q.clientId } } : {}) } },
      include: { post: { select: { id: true, code: true, name: true, site: { select: { id: true, code: true, name: true, client: { select: { code: true, name: true } } } } } } },
    });
    const postIds = [...new Set(reqs.map((r) => r.postId))];
    const assigns = await ctx.db.scheduleAssignment.findMany({ where: { postId: { in: postIds }, status: { not: 'CANCELLED' }, date: { gte: addDays(d(q.from), -1), lte: d(q.to) } }, select: { postId: true, startAt: true, endAt: true, employeeId: true } });
    const out: Record<string, unknown>[] = [];
    const days = Math.round((d(q.to).getTime() - d(q.from).getTime()) / 86400000) + 1;
    for (let k = 0; k < days; k++) {
      const date = ymd(addDays(d(q.from), k));
      const wd = isoWeekday(d(date));
      for (const r of reqs) {
        if (r.validFrom > d(date) || (r.validTo && r.validTo < d(date)) || !r.weekdays.includes(wd)) continue;
        const { startAt, endAt } = await this.resolveTimes(ctx.db, date, null, r.startTime, r.endTime);
        // an agent covers the slot if their shift covers at least 50% of it
        const slot = minutesBetween(startAt, endAt);
        const planned = new Set(assigns.filter((a) => a.postId === r.postId && minutesBetween(new Date(Math.max(a.startAt.getTime(), startAt.getTime())), new Date(Math.min(a.endAt.getTime(), endAt.getTime()))) >= slot / 2).map((a) => a.employeeId)).size;
        out.push({ date, requirementId: r.id, post: r.post, slot: `${r.startTime}-${r.endTime}`, periodLabel: r.periodLabel, required: num(r.headcount), planned, gap: planned - num(r.headcount), status: planned < num(r.headcount) ? 'UNDER' : planned > num(r.headcount) ? 'OVER' : 'OK' });
      }
    }
    const summary = { slots: out.length, under: out.filter((x) => x.status === 'UNDER').length, over: out.filter((x) => x.status === 'OVER').length, required: out.reduce((s, x) => s + (x.required as number), 0), planned: out.reduce((s, x) => s + (x.planned as number), 0) };
    return { summary, rows: out };
  }

  /** Employees who can take the shift, with their own shifts of the surrounding days (to exchange one for the other). */
  async swapOptions(ctx: Ctx, id: string) {
    const a = await ctx.db.scheduleAssignment.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!a) throw notFound('Shift');
    const rows = await ctx.db.employee.findMany({
      where: { AND: [employeeScope(ctx.user)], deletedAt: null, status: 'ACTIVE', id: { not: a.employeeId } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, matricule: true, lastName: true, firstName: true, assignments: { where: { status: { not: 'CANCELLED' }, date: { gte: addDays(a.date, -7), lte: addDays(a.date, 7) } }, orderBy: { startAt: 'asc' }, select: { id: true, date: true, startAt: true, endAt: true, post: { select: { code: true } } } } },
    });
    return rows.map((e) => ({ id: e.id, label: `${e.lastName} ${e.firstName} (${e.matricule})`, shifts: e.assignments.map((s) => ({ id: s.id, date: ymd(s.date), start: utcToLocalHm(s.startAt), end: utcToLocalHm(s.endAt), post: s.post?.code ?? null, overlaps: s.startAt < a.endAt && s.endAt > a.startAt })) }));
  }

  async swaps(ctx: Ctx) {
    const rows = await ctx.db.shiftSwap.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    const emps = new Map((await ctx.db.employee.findMany({ where: { id: { in: rows.flatMap((s) => [s.fromEmployeeId, s.toEmployeeId]) } }, select: { id: true, matricule: true, lastName: true, firstName: true } })).map((e) => [e.id, `${e.lastName} ${e.firstName} (${e.matricule})`]));
    const shifts = new Map((await ctx.db.scheduleAssignment.findMany({ where: { id: { in: rows.flatMap((s) => [s.assignmentId, ...(s.toAssignmentId ? [s.toAssignmentId] : [])]) } }, include: { post: { select: { code: true } } } })).map((x) => [x.id, { date: ymd(x.date), start: utcToLocalHm(x.startAt), end: utcToLocalHm(x.endAt), post: x.post?.code ?? null }]));
    return serialize(rows.map((s) => ({ ...s, from: emps.get(s.fromEmployeeId), to: emps.get(s.toEmployeeId), shift: shifts.get(s.assignmentId) ?? null, inReturn: s.toAssignmentId ? shifts.get(s.toAssignmentId) ?? null : null })));
  }

  /** Loads both sides of a swap and refuses what can never be exchanged; returns the working-time violations. */
  private async checkSwap(ctx: Ctx, s: { assignmentId: string; toEmployeeId: string; toAssignmentId?: string | null }, force?: boolean) {
    const shift = async (id: string) => {
      const x = await ctx.db.scheduleAssignment.findFirst({ where: { id, status: { not: 'CANCELLED' }, employee: employeeScope(ctx.user) }, include: { events: { where: { status: { notIn: ['SUPERSEDED', 'REJECTED'] } }, take: 1 } } });
      if (!x) throw notFound('Shift');
      if (x.events.length) throw new DomainError('SHIFT_HAS_FACTS', `La vacation du ${ymd(x.date)} a déjà été contrôlée : elle ne peut plus être échangée`, 409);
      return x;
    };
    const a = await shift(s.assignmentId);
    const b = s.toAssignmentId ? await shift(s.toAssignmentId) : null;
    if (a.employeeId === s.toEmployeeId || (b && b.employeeId !== s.toEmployeeId)) throw new DomainError('INVALID_REFERENCE', 'The shifts do not belong to the two employees', 400);
    // each agent gives their own shift away, so it no longer counts against them
    const v = [...(await this.checkConstraints(ctx.db, s.toEmployeeId, ymd(a.date), a.startAt, a.endAt, b?.id)), ...(b ? await this.checkConstraints(ctx.db, a.employeeId, ymd(b.date), b.startAt, b.endAt, a.id) : [])];
    const blocking = v.filter((x) => x.code === 'SHIFT_OVERLAP' || x.code === 'EMPLOYEE_EXITED' || !force);
    return { a, b, v, blocking };
  }

  /** Swap request; applied at once when the user is allowed to approve it. */
  async requestSwap(ctx: Ctx, body: unknown) {
    const dto = parse(Swap, body);
    const { a, v, blocking } = await this.checkSwap(ctx, dto, dto.force);
    if (blocking.length) throw new DomainError('PLANNING_CONSTRAINT', blocking.map((x) => x.message).join('; '), 409, v);
    const s = await ctx.db.shiftSwap.create({ data: { assignmentId: a.id, fromEmployeeId: a.employeeId, toEmployeeId: dto.toEmployeeId, toAssignmentId: dto.toAssignmentId ?? null, reason: dto.reason } });
    await this.audit.log(ctx, 'CREATE', 'shiftSwap', s.id, null, dto);
    if (!can(ctx.user, 'planning.validate')) return { id: s.id, status: 'REQUESTED' };
    await this.decideSwap(ctx, s.id, true, dto.force);
    return { id: s.id, status: 'APPROVED' };
  }

  /** Approved swap: original shifts are cancelled (kept as history) and new shifts are created for the other employee. */
  async decideSwap(ctx: Ctx, id: string, approve: boolean, force?: boolean) {
    const s = await ctx.db.shiftSwap.findUnique({ where: { id } });
    if (!s || s.status !== 'REQUESTED') throw new DomainError('INVALID_STATE', 'Swap not pending', 409);
    if (!approve) {
      await ctx.db.shiftSwap.update({ where: { id }, data: { status: 'REJECTED', decidedBy: ctx.user.name } });
      return { ok: true };
    }
    const { a, b, v, blocking } = await this.checkSwap(ctx, s, force);
    if (blocking.length) throw new DomainError('PLANNING_CONSTRAINT', blocking.map((x) => x.message).join('; '), 409, v);
    if (a.employeeId !== s.fromEmployeeId) throw new DomainError('INVALID_STATE', 'The shift has been reassigned since the request', 409);
    await ctx.db.$transaction(async (tx) => {
      const moves: [typeof a, string][] = [[a, s.toEmployeeId], ...(b ? [[b, s.fromEmployeeId] as [typeof a, string]] : [])];
      // both shifts are released first: they may overlap
      for (const [x, employeeId] of moves) await tx.scheduleAssignment.update({ where: { id: x.id }, data: { status: 'CANCELLED', version: x.version + 1, changes: { create: { changeType: 'SWAP', oldValues: { employeeId: x.employeeId }, newValues: { swappedTo: employeeId, swapId: id }, by: ctx.user.name } } } });
      for (const [x, employeeId] of moves) await tx.scheduleAssignment.create({ data: { employeeId, postId: x.postId, templateId: x.templateId, date: x.date, startAt: x.startAt, endAt: x.endAt, notes: x.notes, status: x.status, createdBy: ctx.user.name, changes: { create: { changeType: 'SWAP', newValues: { swappedFrom: x.employeeId, swapId: id, forcedViolations: v.map((y) => y.code) }, by: ctx.user.name } } } });
      await tx.shiftSwap.update({ where: { id }, data: { status: 'APPROVED', decidedBy: ctx.user.name } });
    });
    await notifyEmployees(ctx.db, [s.fromEmployeeId, s.toEmployeeId], 'Échange de poste approuvé', `Poste du ${ymd(a.date)}${b ? ` contre poste du ${ymd(b.date)}` : ''}`, '/planning/schedule');
    await this.audit.log(ctx, 'APPROVE', 'shiftSwap', id);
    return { ok: true };
  }
}

@ApiTags('planning')
@Controller('planning')
export class PlanningController {
  constructor(private svc: PlanningService) {}
  @Get('assignments') @Perm('planning.view') list(@C() ctx: Ctx, @Query() q: { from: string; to: string; siteId?: string; postId?: string; employeeId?: string; status?: string }) { return this.svc.list(ctx, q); }
  @Post('assignments') @Perm('planning.create') create(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.create(ctx, b); }
  @Post('assignments/check') @Perm('planning.view') async check(@C() ctx: Ctx, @Body() b: unknown) {
    const dto = parse(CreateAssignment, b);
    const { startAt, endAt } = await this.svc.resolveTimes(ctx.db, dto.date, dto.templateId, dto.startTime, dto.endTime);
    return this.svc.checkConstraints(ctx.db, dto.employeeId, dto.date, startAt, endAt);
  }
  @Patch('assignments/:id') @Perm('planning.update') update(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.update(ctx, id, b); }
  @Post('assignments/:id/cancel') @Perm('planning.update') cancel(@C() ctx: Ctx, @Param('id') id: string, @Body() b: { reason?: string }) { return this.svc.cancel(ctx, id, b?.reason); }
  @Get('assignments/:id/history') @Perm('planning.view') history(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.history(ctx, id); }
  @Post('copy') @Perm('planning.create') copy(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.copy(ctx, b); }
  @Post('generate-cycle') @Perm('planning.create') cycle(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.generateCycle(ctx, b); }
  @Post('cancel-planned') @Perm('planning.update') cancelPlanned(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.cancelPlanned(ctx, b); }
  @Get('fte') @Perm('planning.view') fte(@C() ctx: Ctx) { return this.svc.fte(ctx); }
  @Post('publish') @Perm('planning.validate') publish(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.publish(ctx, b); }
  @Get('coverage') @Perm('planning.view') coverage(@C() ctx: Ctx, @Query() q: { from: string; to: string; siteId?: string; clientId?: string }) { return this.svc.coverage(ctx, q); }
  @Get('swaps') @Perm('planning.view') swaps(@C() ctx: Ctx) { return this.svc.swaps(ctx); }
  @Get('assignments/:id/swap-options') @Perm('planning.create') swapOptions(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.swapOptions(ctx, id); }
  @Post('swaps') @Perm('planning.create') swap(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.requestSwap(ctx, b); }
  @Post('swaps/:id/decide') @Perm('planning.validate') decide(@C() ctx: Ctx, @Param('id') id: string, @Body() b: { approve: boolean; force?: boolean }) { return this.svc.decideSwap(ctx, id, !!b?.approve, b?.force === true); }
}
