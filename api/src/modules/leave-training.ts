import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, addMonths, d, isoWeekday, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { getSetting, notifyEmployees, notifyRoles, TRAINING_LABELS, TRAININGS } from './shared';
import type { TenantDb } from '../tenancy/tenant-clients.service';

const LeaveReq = z.object({ employeeId: z.string().uuid(), leaveTypeId: z.string().uuid(), startDate: zDate, endDate: zDate, reason: z.string().max(1000).optional() });

/** Working days between two dates, excluding configured weekend days (Djibouti: Friday=5) and public holidays. */
export async function countLeaveDays(db: TenantDb, start: Date, end: Date) {
  const weekend = await getSetting<number[]>(db, 'leave.weekendDays', [5]);
  const hol = new Set((await db.publicHoliday.findMany({ where: { date: { gte: start, lte: end } } })).map((h) => ymd(h.date)));
  let n = 0;
  for (let x = start; x <= end; x = addDays(x, 1)) if (!weekend.includes(isoWeekday(x)) && !hol.has(ymd(x))) n++;
  return n;
}

/** Leave rights are kept per acquisition year; the current year and the two previous ones (N-2 carry-over) remain usable. */
export async function leaveYears(db: TenantDb | Prisma.TransactionClient, employeeId: string, leaveTypeId: string, year: number) {
  const bals = await db.leaveBalance.findMany({ where: { employeeId, leaveTypeId, year: { gte: year - 2, lte: year } }, orderBy: { year: 'asc' } });
  const years = bals.map((b) => ({ id: b.id, year: b.year, remaining: round2(num(b.entitled) + num(b.carried) - num(b.taken)) }));
  return { years, available: round2(years.reduce((s, y) => s + Math.max(0, y.remaining), 0)) };
}

/** Takes days from the oldest acquisition year first (N-2, then N-1, then N); returns the allocation per year. */
export async function consumeLeave(tx: Prisma.TransactionClient, employeeId: string, leaveTypeId: string, year: number, days: number) {
  const { years } = await leaveYears(tx, employeeId, leaveTypeId, year);
  const allocation: Record<string, number> = {};
  let left = days;
  for (const y of years) {
    if (left <= 0) break;
    const take = round2(Math.min(left, Math.max(0, y.remaining)));
    if (take <= 0) continue;
    allocation[y.year] = take; left = round2(left - take);
  }
  if (left > 0) allocation[year] = round2((allocation[year] ?? 0) + left); // over-consumption lands on the current year
  for (const [y, take] of Object.entries(allocation)) {
    const b = await tx.leaveBalance.upsert({ where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year: Number(y) } }, update: {}, create: { employeeId, leaveTypeId, year: Number(y) } });
    await tx.leaveBalance.update({ where: { id: b.id }, data: { taken: round2(num(b.taken) + take) } });
  }
  return allocation;
}

@Injectable()
export class LeaveService {
  constructor(private audit: AuditService) {}

  async balance(db: TenantDb | Prisma.TransactionClient, employeeId: string, leaveTypeId: string, year: number) {
    return db.leaveBalance.upsert({ where: { employeeId_leaveTypeId_year: { employeeId, leaveTypeId, year } }, update: {}, create: { employeeId, leaveTypeId, year } });
  }

  /** Days of a period (working days, holidays excluded) checked against the remaining balance of counted leave types. */
  private async checkedDays(db: TenantDb | Prisma.TransactionClient, employeeId: string, type: { id: string; annualDays: Prisma.Decimal; accrualPerMonth: Prisma.Decimal }, s: Date, e: Date) {
    if (e < s) throw new DomainError('CONSTRAINT_VIOLATION', 'End date before start date', 400);
    if (s.getUTCFullYear() !== e.getUTCFullYear()) throw new DomainError('VALIDATION_FAILED', 'A leave request cannot span two calendar years; split it', 400);
    const days = await countLeaveDays(db as TenantDb, s, e);
    if (days <= 0) throw new DomainError('VALIDATION_FAILED', 'No working day in the requested period', 400);
    if (num(type.annualDays) > 0 || num(type.accrualPerMonth) > 0) {
      const available = (await leaveYears(db, employeeId, type.id, s.getUTCFullYear())).available;
      if (days > available) throw new DomainError('INSUFFICIENT_BALANCE', `Insufficient balance (${available} days available, ${days} requested)`, 409, { available, days });
    }
    return days;
  }

  /** Approved leave: days taken from the balance, one absence (source LEAVE). Returns the dates the employee was planned. */
  private async applyApproval(tx: Prisma.TransactionClient, r: { id: string; employeeId: string; leaveTypeId: string; startDate: Date; endDate: Date; days: Prisma.Decimal | number; leaveType: { code: string; paid: boolean; name: string; annualDays: Prisma.Decimal; accrualPerMonth: Prisma.Decimal } }, by: string) {
    if (num(r.leaveType.annualDays) > 0 || num(r.leaveType.accrualPerMonth) > 0) {
      const allocation = await consumeLeave(tx, r.employeeId, r.leaveTypeId, r.startDate.getUTCFullYear(), num(r.days));
      await tx.leaveRequest.update({ where: { id: r.id }, data: { allocation } });
    }
    // annual leave is paid at the 12-month average gross (CONGE); maternity follows its 50 % / 0 % rule; other paid leave keeps the salary
    const absCode = r.leaveType.code === 'MAT' ? 'MATERNITE' : !r.leaveType.paid ? 'CONGE_SS' : r.leaveType.code === 'CA' ? 'CONGE' : 'ABS_JP';
    const absType = await tx.absenceType.findUnique({ where: { code: absCode } });
    const overlap = await tx.absence.findFirst({ where: { employeeId: r.employeeId, status: { not: 'REJECTED' }, date: { lte: r.endDate }, endDate: { gte: r.startDate } } });
    if (overlap) throw new DomainError('DUPLICATE_ABSENCE', `An absence already exists on ${ymd(overlap.date)} — resolve it before approving`, 409);
    await tx.absence.create({ data: { employeeId: r.employeeId, date: r.startDate, endDate: r.endDate, hours: num(r.days) * 8, source: 'LEAVE', absenceTypeId: absType?.id, status: 'APPROVED', justified: true, paid: absType?.paid ?? r.leaveType.paid, leaveRequestId: r.id, dedupKey: `LEAVE|${r.id}`, notes: r.leaveType.name, createdBy: by } });
    const shifts = await tx.scheduleAssignment.findMany({ where: { employeeId: r.employeeId, status: { not: 'CANCELLED' }, date: { gte: r.startDate, lte: r.endDate } }, orderBy: { date: 'asc' } });
    return shifts.map((x) => ymd(x.date));
  }

  /** Undo an approved leave: absence withdrawn, days given back to the balance (impossible once sent to payroll). */
  private async undoApproval(tx: Prisma.TransactionClient, r: { id: string; employeeId: string; leaveTypeId: string; startDate: Date; days: Prisma.Decimal; allocation: Prisma.JsonValue; leaveType: { annualDays: Prisma.Decimal; accrualPerMonth: Prisma.Decimal } }, note: string) {
    const ab = await tx.absence.findUnique({ where: { dedupKey: `LEAVE|${r.id}` } });
    if (ab?.transmittedAt) throw new DomainError('ALREADY_TRANSMITTED', 'Leave already transmitted to payroll; a regularisation is required', 409);
    if (ab) await tx.absence.update({ where: { id: ab.id }, data: { status: 'REJECTED', dedupKey: `LEAVE|${r.id}#${note}#${Date.now()}`, notes: note === 'cancelled' ? 'Congé annulé' : 'Congé modifié' } });
    if (num(r.leaveType.annualDays) > 0 || num(r.leaveType.accrualPerMonth) > 0) {
      const alloc = (r.allocation as Record<string, number> | null) ?? { [r.startDate.getUTCFullYear()]: num(r.days) };
      for (const [y, days] of Object.entries(alloc)) {
        const b = await this.balance(tx, r.employeeId, r.leaveTypeId, Number(y));
        await tx.leaveBalance.update({ where: { id: b.id }, data: { taken: Math.max(0, round2(num(b.taken) - days)) } });
      }
    }
  }

  /** What a request would give: working days, remaining balance and the dates the employee is already planned. */
  async preview(ctx: Ctx, q: { employeeId?: string; leaveTypeId?: string; startDate?: string; endDate?: string }) {
    const dto = parse(z.object({ employeeId: z.string().uuid(), leaveTypeId: z.string().uuid().optional(), startDate: zDate, endDate: zDate }), q);
    if (ctx.user.employeeId !== dto.employeeId && !can(ctx.user, 'leave.view')) throw new DomainError('FORBIDDEN', 'Missing permission: leave.view', 403);
    const s = d(dto.startDate), e = d(dto.endDate);
    const type = dto.leaveTypeId ? await ctx.db.leaveType.findUnique({ where: { id: dto.leaveTypeId } }) : await ctx.db.leaveType.findUnique({ where: { code: 'CA' } });
    const counted = !!type && (num(type.annualDays) > 0 || num(type.accrualPerMonth) > 0);
    const days = e >= s ? await countLeaveDays(ctx.db, s, e) : 0;
    const available = counted ? (await leaveYears(ctx.db, dto.employeeId, type!.id, s.getUTCFullYear())).available : null;
    const planned = e >= s ? (await ctx.db.scheduleAssignment.findMany({ where: { employeeId: dto.employeeId, status: { not: 'CANCELLED' }, date: { gte: s, lte: e } }, orderBy: { date: 'asc' } })).map((x) => ymd(x.date)) : [];
    return { days, available, planned };
  }

  /** The planner / HR adjusts the dates before validating, or changes an approved leave (balance and absence follow). */
  async update(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ startDate: zDate, endDate: zDate, reason: z.string().max(1000).optional(), comment: z.string().max(1000).optional() }), body);
    const r = await ctx.db.leaveRequest.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { leaveType: true, employee: true } });
    if (!r) throw notFound('Leave request');
    if (r.status !== 'REQUESTED' && r.status !== 'APPROVED') throw new DomainError('INVALID_STATE', 'Only a pending or approved leave can be changed', 409);
    if (r.status === 'APPROVED' && r.employeeId === ctx.user.employeeId) throw new DomainError('SELF_APPROVAL', 'You cannot approve your own leave', 403);
    const s = d(dto.startDate), e = d(dto.endDate);
    const overlap = await ctx.db.leaveRequest.findFirst({ where: { id: { not: id }, employeeId: r.employeeId, status: { in: ['REQUESTED', 'APPROVED'] }, startDate: { lte: e }, endDate: { gte: s } } });
    if (overlap) throw new DomainError('LEAVE_OVERLAP', 'Overlapping leave request exists', 409);
    let conflicts: string[] = [];
    await ctx.db.$transaction(async (tx) => {
      if (r.status === 'APPROVED') await this.undoApproval(tx, r, 'changed');
      const days = await this.checkedDays(tx, r.employeeId, r.leaveType, s, e);
      const u = await tx.leaveRequest.update({ where: { id }, data: { startDate: s, endDate: e, days, allocation: Prisma.DbNull, ...(dto.reason !== undefined ? { reason: dto.reason } : {}) } });
      if (r.status === 'APPROVED') conflicts = await this.applyApproval(tx, { ...u, leaveType: r.leaveType }, ctx.user.name);
    });
    if (conflicts.length) await notifyRoles(ctx.db, ['PLANNER'], 'Congé modifié sur postes planifiés', `${r.employee.matricule}: ${conflicts.join(', ')} — remplacement à prévoir`, '/planning/schedule', 'warning');
    await notifyEmployees(ctx.db, [r.employeeId], 'Congé modifié', `${dto.startDate} → ${dto.endDate}`, '/hr/leave');
    await this.audit.log(ctx, 'UPDATE', 'leaveRequest', id, { startDate: ymd(r.startDate), endDate: ymd(r.endDate), days: num(r.days) }, { ...dto, planningConflicts: conflicts }, dto.comment);
    return { ok: true, planningConflicts: conflicts };
  }

  async request(ctx: Ctx, body: unknown) {
    const dto = parse(LeaveReq, body);
    const isSelf = ctx.user.employeeId === dto.employeeId;
    if (!isSelf && !ctx.user.perms.has('*') && !ctx.user.perms.has('leave.create') && !ctx.user.perms.has('leave.*')) throw new DomainError('FORBIDDEN', 'Missing permission: leave.create', 403);
    const emp = await ctx.db.employee.findFirst({ where: { id: dto.employeeId, ...(isSelf ? {} : employeeScope(ctx.user)) } });
    if (!emp) throw notFound('Employee');
    const type = await ctx.db.leaveType.findUnique({ where: { id: dto.leaveTypeId } });
    if (!type || !type.active) throw new DomainError('INVALID_REFERENCE', 'Unknown leave type', 400);
    const s = d(dto.startDate), e = d(dto.endDate);
    if (e < s) throw new DomainError('CONSTRAINT_VIOLATION', 'End date before start date', 400);
    const overlap = await ctx.db.leaveRequest.findFirst({ where: { employeeId: dto.employeeId, status: { in: ['REQUESTED', 'APPROVED'] }, startDate: { lte: e }, endDate: { gte: s } } });
    if (overlap) throw new DomainError('LEAVE_OVERLAP', 'Overlapping leave request exists', 409);
    const days = await this.checkedDays(ctx.db, dto.employeeId, type, s, e);
    const r = await ctx.db.leaveRequest.create({ data: { employeeId: dto.employeeId, leaveTypeId: type.id, startDate: s, endDate: e, days, reason: dto.reason, createdBy: ctx.user.name } });
    await notifyRoles(ctx.db, ['HR_MANAGER', 'HR_OFFICER', 'MANAGER'], 'Demande de congé', `${emp.matricule} ${emp.lastName} — ${type.name} ${dto.startDate} → ${dto.endDate} (${days} j)`, '/hr/leave');
    await this.audit.log(ctx, 'CREATE', 'leaveRequest', r.id, null, { ...dto, days });
    return serialize(r, DATE_ONLY);
  }

  /** Approval: updates balance, creates ONE approved absence (source LEAVE) — the payroll interface uses it when unpaid. */
  async decide(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ approve: z.boolean(), comment: z.string().max(1000).optional() }), body);
    const r = await ctx.db.leaveRequest.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { leaveType: true, employee: true } });
    if (!r) throw notFound('Leave request');
    if (r.status !== 'REQUESTED') throw new DomainError('INVALID_STATE', 'Request already decided', 409);
    if (r.employeeId === ctx.user.employeeId) throw new DomainError('SELF_APPROVAL', 'You cannot approve your own leave', 403);
    let conflicts: string[] = [];
    await ctx.db.$transaction(async (tx) => {
      await tx.leaveRequest.update({ where: { id }, data: { status: dto.approve ? 'APPROVED' : 'REJECTED', decidedBy: ctx.user.name, decidedAt: new Date() } });
      if (dto.approve) conflicts = await this.applyApproval(tx, r, ctx.user.name);
    });
    if (conflicts.length) await notifyRoles(ctx.db, ['PLANNER'], 'Congé approuvé sur postes planifiés', `${r.employee.matricule}: ${conflicts.join(', ')} — remplacement à prévoir`, '/planning/schedule', 'warning');
    await notifyEmployees(ctx.db, [r.employeeId], `Congé ${dto.approve ? 'approuvé' : 'refusé'}`, `${ymd(r.startDate)} → ${ymd(r.endDate)}`, '/hr/leave');
    await this.audit.log(ctx, dto.approve ? 'APPROVE' : 'REJECT', 'leaveRequest', id, { status: 'REQUESTED' }, { status: dto.approve ? 'APPROVED' : 'REJECTED', planningConflicts: conflicts }, dto.comment);
    return { ok: true, planningConflicts: conflicts };
  }

  async cancel(ctx: Ctx, id: string) {
    const r = await ctx.db.leaveRequest.findUnique({ where: { id }, include: { leaveType: true } });
    if (!r) throw notFound('Leave request');
    if (r.status === 'CANCELLED' || r.status === 'REJECTED') throw new DomainError('INVALID_STATE', 'Nothing to cancel', 409);
    await ctx.db.$transaction(async (tx) => {
      if (r.status === 'APPROVED') await this.undoApproval(tx, r, 'cancelled');
      await tx.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED', decidedBy: ctx.user.name, decidedAt: new Date() } });
    });
    await this.audit.log(ctx, 'CANCEL', 'leaveRequest', id, { status: r.status }, { status: 'CANCELLED' });
    return { ok: true };
  }

  async list(ctx: Ctx, q: { status?: string; employeeId?: string; page?: string }) {
    const where: Prisma.LeaveRequestWhereInput = { employee: employeeScope(ctx.user), ...(q.status ? { status: q.status } : {}), ...(q.employeeId ? { employeeId: q.employeeId } : {}) };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data] = await Promise.all([
      ctx.db.leaveRequest.count({ where }),
      ctx.db.leaveRequest.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 50, take: 50, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, leaveType: { select: { code: true, name: true, paid: true } } } }),
    ]);
    // pending requests show the dates the employee is planned, so the planner can arrange a replacement before validating
    const planned = await Promise.all(data.map((x) => x.status === 'REQUESTED' ? ctx.db.scheduleAssignment.findMany({ where: { employeeId: x.employeeId, status: { not: 'CANCELLED' }, date: { gte: x.startDate, lte: x.endDate } }, select: { date: true }, orderBy: { date: 'asc' } }) : []));
    return serialize({ total, page, pageSize: 50, data: data.map((x, i) => ({ ...x, planned: planned[i].map((p) => ymd(p.date)) })) }, DATE_ONLY);
  }

  /** Per employee: earned / taken / remaining for N and N-1, and the N-2 carry-over (reliquat), for the annual paid leave. */
  async summary(ctx: Ctx, q: { year?: string; employeeId?: string; q?: string }) {
    const year = parseInt(q.year || String(new Date().getUTCFullYear()), 10);
    const type = await ctx.db.leaveType.findFirst({ where: { active: true, paid: true, exceptional: false, accrualPerMonth: { gt: 0 } }, orderBy: { code: 'asc' } });
    if (!type) return { year, leaveType: null, rows: [] };
    const emps = await ctx.db.employee.findMany({
      where: { deletedAt: null, status: { not: 'EXITED' }, ...employeeScope(ctx.user), ...(q.employeeId ? { id: q.employeeId } : {}), ...(q.q ? { OR: [{ matricule: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } }, { firstName: { contains: q.q, mode: 'insensitive' } }] } : {}) },
      select: { id: true, matricule: true, lastName: true, firstName: true, leaveDaysPerMonth: true }, orderBy: { matricule: 'asc' }, take: 500,
    });
    const bals = await ctx.db.leaveBalance.findMany({ where: { leaveTypeId: type.id, employeeId: { in: emps.map((e) => e.id) }, year: { gte: year - 2, lte: year } } });
    const rows = emps.map((e) => {
      const by = (y: number) => { const b = bals.find((x) => x.employeeId === e.id && x.year === y); const earned = b ? round2(num(b.entitled) + num(b.carried)) : 0; const taken = b ? num(b.taken) : 0; return { earned, taken, remaining: round2(earned - taken) }; };
      const n = by(year), n1 = by(year - 1), n2 = by(year - 2);
      return { ...e, perMonth: e.leaveDaysPerMonth !== null ? num(e.leaveDaysPerMonth) : num(type.accrualPerMonth), n, n1, n2Remaining: Math.max(0, n2.remaining), total: round2(Math.max(0, n2.remaining) + Math.max(0, n1.remaining) + Math.max(0, n.remaining)) };
    });
    return serialize({ year, leaveType: { code: type.code, name: type.name, accrualPerMonth: num(type.accrualPerMonth) }, rows }, DATE_ONLY);
  }

  /** Monthly accrual, idempotent per month (guard key in settings). */
  async accrue(ctx: Ctx, body: unknown) {
    const { year, month } = parse(z.object({ year: z.coerce.number().int().min(2000), month: z.coerce.number().int().min(1).max(12) }), body);
    const guard = `leave.accrued.${year}-${String(month).padStart(2, '0')}`;
    if (await ctx.db.setting.findUnique({ where: { key: guard } })) throw new DomainError('ALREADY_DONE', `Accrual for ${year}-${month} already processed`, 409);
    const types = await ctx.db.leaveType.findMany({ where: { active: true, accrualPerMonth: { gt: 0 } } });
    const monthEnd = addDays(d(`${year}-${String(month).padStart(2, '0')}-01`), 31);
    const emps = await ctx.db.employee.findMany({ where: { deletedAt: null, status: { not: 'EXITED' }, hireDate: { lte: monthEnd } }, select: { id: true, leaveDaysPerMonth: true } });
    let n = 0;
    for (const t of types) for (const e of emps) {
      const b = await this.balance(ctx.db, e.id, t.id, year);
      // the employee's own monthly entitlement (if set) overrides the leave type's for the annual paid leave
      const perMonth = e.leaveDaysPerMonth !== null && t.paid && !t.exceptional ? num(e.leaveDaysPerMonth) : num(t.accrualPerMonth);
      await ctx.db.leaveBalance.update({ where: { id: b.id }, data: { entitled: round2(num(b.entitled) + perMonth) } });
      n++;
    }
    await ctx.db.setting.create({ data: { key: guard, value: { by: ctx.user.name, at: new Date().toISOString(), balances: n } } });
    await this.audit.log(ctx, 'ACCRUE', 'leaveBalance', null, null, { year, month, balances: n });
    return { updated: n };
  }

}

const FAILED = 'Non admis';
type SessionFull = Prisma.TrainingSessionGetPayload<{ include: { provider: true } }>;

/** Effect of a validated session on one person (certification, training need, candidate training date), undone when corrected to absent / failed. Returns 1 when a certification is issued. */
async function applyResult(tx: Prisma.TransactionClient, s: SessionFull, a: { employeeId: string | null; candidateId: string | null }, passed: boolean) {
  const certName = s.certificationName || (s.kind && TRAINING_LABELS[s.kind]);
  if (a.employeeId) {
    if (passed) await tx.trainingNeed.updateMany({ where: { employeeId: a.employeeId, topic: s.kind ? TRAINING_LABELS[s.kind] : { contains: s.title.split(' ')[0], mode: 'insensitive' }, status: { in: ['APPROVED', 'PLANNED'] } }, data: { status: 'DONE' } });
    if (!certName) return 0;
    const cert = { employeeId: a.employeeId, name: certName, issuedAt: s.endDate };
    const has = await tx.certification.findFirst({ where: cert });
    if (!passed) { if (has) await tx.certification.deleteMany({ where: cert }); return 0; }
    if (has) return 0;
    await tx.certification.create({ data: { ...cert, issuer: s.provider?.name, expiresAt: s.validityMonths ? addMonths(s.endDate, s.validityMonths) : null } });
    return 1;
  }
  if (a.candidateId && s.kind) {
    const at = ymd(s.endDate);
    for (const app of await tx.application.findMany({ where: { candidateId: a.candidateId, status: { notIn: ['REJECTED', 'HIRED'] } } })) {
      const tr = (app.trainings ?? {}) as Record<string, string | null>;
      if (passed ? tr[s.kind] === at : tr[s.kind] !== at) continue;
      await tx.application.update({ where: { id: app.id }, data: { trainings: { ...tr, [s.kind]: passed ? at : null } } });
    }
  }
  return 0;
}
/** A validated session stays correctable by training managers (training.validate). */
const closedFor = (ctx: Ctx, status: string) => status === 'CANCELLED' || (status === 'COMPLETED' && !can(ctx.user, 'training.validate'));

@Injectable()
export class TrainingService {
  constructor(private audit: AuditService) {}

  async enrol(ctx: Ctx, sessionId: string, body: unknown) {
    const dto = parse(z.object({ employeeIds: z.array(z.string().uuid()).default([]), candidateIds: z.array(z.string().uuid()).default([]) }).refine((v) => v.employeeIds.length + v.candidateIds.length > 0, { message: 'Nobody to enrol' }), body);
    const s = await ctx.db.trainingSession.findUnique({ where: { id: sessionId }, include: { _count: { select: { attendance: true } } } });
    if (!s) throw notFound('Session');
    if (closedFor(ctx, s.status)) throw new DomainError('INVALID_STATE', 'Session closed', 409);
    if (s._count.attendance + dto.employeeIds.length + dto.candidateIds.length > s.capacity) throw new DomainError('CAPACITY_EXCEEDED', `Capacity ${s.capacity} exceeded`, 409);
    const r = await ctx.db.trainingAttendance.createMany({ data: [...dto.employeeIds.map((employeeId) => ({ sessionId, employeeId })), ...dto.candidateIds.map((candidateId) => ({ sessionId, candidateId }))], skipDuplicates: true });
    await notifyEmployees(ctx.db, dto.employeeIds, 'Convocation formation', `${s.title} — ${ymd(s.startDate)}`, '/hr/training');
    await this.audit.log(ctx, 'ENROL', 'trainingSession', sessionId, null, { count: r.count });
    return { enrolled: r.count };
  }

  async mark(ctx: Ctx, sessionId: string, body: unknown) {
    const dto = parse(z.object({ attendanceId: z.string().uuid(), attended: z.boolean(), result: z.string().max(200).nullable().optional() }), body);
    const s = await ctx.db.trainingSession.findUnique({ where: { id: sessionId }, include: { provider: true } });
    if (!s) throw notFound('Session');
    if (closedFor(ctx, s.status)) throw new DomainError('INVALID_STATE', 'Session already completed', 409);
    const issued = await ctx.db.$transaction(async (tx) => {
      const a = await tx.trainingAttendance.update({ where: { id: dto.attendanceId, sessionId }, data: { attended: dto.attended, result: dto.result } });
      return s.status === 'COMPLETED' ? applyResult(tx, s, a, a.attended && a.result !== FAILED) : 0;
    });
    await this.audit.log(ctx, s.status === 'COMPLETED' ? 'CORRECT_ATTENDANCE' : 'ATTENDANCE', 'trainingSession', sessionId, null, dto);
    return { ok: true, certificationsIssued: issued };
  }

  /**
   * Completing a session validates it for everyone present and not marked « Non admis »: employees get the certification (with expiry),
   * candidates get the training date on their application (turned into a certification if they are hired).
   */
  async complete(ctx: Ctx, sessionId: string) {
    const s = await ctx.db.trainingSession.findUnique({ where: { id: sessionId }, include: { attendance: true, provider: true } });
    if (!s) throw notFound('Session');
    if (s.status === 'COMPLETED') throw new DomainError('INVALID_STATE', 'Session already completed', 409);
    let issued = 0;
    await ctx.db.$transaction(async (tx) => {
      await tx.trainingSession.update({ where: { id: sessionId }, data: { status: 'COMPLETED' } });
      for (const a of s.attendance) if (a.attended && a.result !== FAILED) issued += await applyResult(tx, s, a, true);
    });
    await this.audit.log(ctx, 'COMPLETE', 'trainingSession', sessionId, null, { certificationsIssued: issued });
    return { certificationsIssued: issued };
  }

  /** Follow-up of the mandatory trainings: candidates at the training step and employees hired before completing them. */
  async pending(ctx: Ctx) {
    const inSession = { where: { session: { kind: { not: null }, status: { in: ['PLANNED', 'ONGOING'] } } }, select: { session: { select: { id: true, kind: true, startDate: true } } } };
    const person = { id: true, lastName: true, firstName: true, phone: true };
    const [apps, needs] = await Promise.all([
      ctx.db.application.findMany({ where: { status: 'TRAINING' }, select: { trainings: true, candidate: { select: { ...person, trainingAttendance: inSession } } }, orderBy: { updatedAt: 'desc' } }),
      ctx.db.trainingNeed.findMany({ where: { topic: { in: Object.values(TRAINING_LABELS) }, status: { in: ['REQUESTED', 'APPROVED', 'PLANNED'] }, employee: { ...employeeScope(ctx.user), status: { not: 'EXITED' } } }, select: { topic: true, employee: { select: { ...person, matricule: true, trainingAttendance: inSession } } }, orderBy: { createdAt: 'desc' } }),
    ]);
    type P = { session: { id: string; kind: string | null; startDate: Date } }[];
    const kinds = (doneAt: (k: string) => string | null | undefined, at: P) => Object.fromEntries(TRAININGS.map((k) => {
      const date = doneAt(k);
      const s = at.find((x) => x.session.kind === k)?.session;
      return [k, date !== undefined && date !== null ? { status: 'DONE', date: date || null } : s ? { status: 'PLANNED', date: ymd(s.startDate), sessionId: s.id } : { status: 'TODO' }];
    }));
    const emps = new Map(needs.map((n) => [n.employee!.id, n.employee!]));
    return [
      ...apps.map(({ candidate: { trainingAttendance, ...c }, trainings }) => ({ type: 'CANDIDATE', ...c, kinds: kinds((k) => ((trainings ?? {}) as Record<string, string | null>)[k] || null, trainingAttendance) })),
      ...[...emps.values()].map(({ trainingAttendance, ...e }) => ({ type: 'EMPLOYEE', ...e, kinds: kinds((k) => (needs.some((n) => n.employee!.id === e.id && n.topic === TRAINING_LABELS[k]) ? null : ''), trainingAttendance) })),
    ];
  }

  async expiring(ctx: Ctx, days: number) {
    const today = d(new Date());
    const rows = await ctx.db.certification.findMany({ where: { expiresAt: { lte: addDays(today, days) }, employee: { ...employeeScope(ctx.user), status: { not: 'EXITED' } } }, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } } }, orderBy: { expiresAt: 'asc' } });
    return serialize(rows.map((r) => ({ ...r, expired: r.expiresAt! < today })), DATE_ONLY);
  }

  async decideNeed(ctx: Ctx, id: string, body: unknown) {
    const { approve } = parse(z.object({ approve: z.boolean() }), body);
    const n = await ctx.db.trainingNeed.findUnique({ where: { id } });
    if (!n || n.status !== 'REQUESTED') throw new DomainError('INVALID_STATE', 'Need not pending', 409);
    await ctx.db.trainingNeed.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED' } });
    await this.audit.log(ctx, approve ? 'APPROVE' : 'REJECT', 'trainingNeed', id);
    return { ok: true };
  }

  async sessionDetail(ctx: Ctx, id: string) {
    const s = await ctx.db.trainingSession.findUnique({ where: { id }, include: { provider: true, attendance: { include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, candidate: { select: { id: true, lastName: true, firstName: true } } } } } });
    if (!s) throw notFound('Session');
    return serialize(s, DATE_ONLY);
  }

  /** Search employees by competency (and minimum level) or certification. */
  async searchSkills(ctx: Ctx, q: { competencyId?: string; minLevel?: string; certification?: string }) {
    const where: Prisma.EmployeeWhereInput = { deletedAt: null, status: { not: 'EXITED' }, ...employeeScope(ctx.user) };
    if (q.competencyId) where.competencies = { some: { competencyId: q.competencyId, level: { gte: parseInt(q.minLevel || '1', 10) } } };
    if (q.certification) where.certifications = { some: { name: { contains: q.certification, mode: 'insensitive' }, OR: [{ expiresAt: null }, { expiresAt: { gte: d(new Date()) } }] } };
    const rows = await ctx.db.employee.findMany({ where, take: 200, orderBy: { matricule: 'asc' }, select: { id: true, matricule: true, lastName: true, firstName: true, competencies: { include: { competency: { select: { name: true } } } }, certifications: { select: { name: true, expiresAt: true } } } });
    return serialize(rows, DATE_ONLY);
  }
}

@ApiTags('leave', 'training')
@Controller()
export class LeaveTrainingController {
  constructor(private leave: LeaveService, private training: TrainingService) {}
  @Get('leave/requests') @Perm('leave.view') list(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.leave.list(ctx, q); }
  @Post('leave/requests') request(@C() ctx: Ctx, @Body() b: unknown) { return this.leave.request(ctx, b); }
  @Post('leave/requests/:id/decide') @Perm('leave.validate') decide(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.leave.decide(ctx, id, b); }
  @Get('leave/preview') preview(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.leave.preview(ctx, q); }
  @Post('leave/requests/:id/update') @Perm('leave.validate') update(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.leave.update(ctx, id, b); }
  @Post('leave/requests/:id/cancel') @Perm('leave.update') cancel(@C() ctx: Ctx, @Param('id') id: string) { return this.leave.cancel(ctx, id); }
  @Post('leave/accrue') @Perm('leave.validate') accrue(@C() ctx: Ctx, @Body() b: unknown) { return this.leave.accrue(ctx, b); }
  @Get('leave/summary') @Perm('leave.view') summary(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.leave.summary(ctx, q); }

  @Get('training/pending') @Perm('training.view') pending(@C() ctx: Ctx) { return this.training.pending(ctx); }
  @Get('training/sessions/:id') @Perm('training.view') session(@C() ctx: Ctx, @Param('id') id: string) { return this.training.sessionDetail(ctx, id); }
  @Post('training/sessions/:id/enrol') @Perm('training.update') enrol(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.training.enrol(ctx, id, b); }
  @Post('training/sessions/:id/attendance') @Perm('training.update') mark(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.training.mark(ctx, id, b); }
  @Post('training/sessions/:id/complete') @Perm('training.validate', 'training.update') complete(@C() ctx: Ctx, @Param('id') id: string) { return this.training.complete(ctx, id); }
  @Post('training/needs/:id/decide') @Perm('training.validate') need(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.training.decideNeed(ctx, id, b); }
  @Get('training/expiring') @Perm('training.view') expiring(@C() ctx: Ctx, @Query('days') days?: string) { return this.training.expiring(ctx, parseInt(days || '60', 10)); }
  @Get('careers/search') @Perm('careers.view') search(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.training.searchSkills(ctx, q); }
}
