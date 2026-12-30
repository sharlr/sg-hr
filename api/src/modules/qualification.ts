import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, daysBetweenInclusive, minutesBetween, utcToLocalHm, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { compare } from './attendance';
import { averageGross, paramMap } from './payroll-engine';

const Decision = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']), absenceTypeId: z.string().uuid().optional(), justified: z.boolean().optional(), paid: z.boolean().optional(),
  hours: z.coerce.number().min(0).max(24 * 31).optional(), category: z.string().max(60).optional(), comment: z.string().max(2000).optional(),
});
const OvertimeDecision = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), validatedMinutes: z.coerce.number().int().min(0).optional(), treatment: z.enum(['PAYABLE', 'RECOVERABLE']).optional(), comment: z.string().max(2000).optional() });
const Correction = z.object({ time: z.string().regex(/^\d{2}:\d{2}$/).optional(), endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), type: z.enum(['ARRIVAL', 'DEPARTURE', 'LATE_ARRIVAL', 'ABSENCE_OBSERVED', 'EVACUATION']).optional(), reason: z.string().min(3).max(1000) });
export const ManualAbsence = z.object({
  employeeId: z.string().uuid(), date: zDate, endDate: zDate.optional(), hours: z.coerce.number().min(0.25).max(24 * 31).optional(),
  absenceTypeId: z.string().uuid(), justified: z.boolean().optional(), paid: z.boolean().optional(), notes: z.string().max(2000).optional(),
});

@Injectable()
export class QualificationService {
  constructor(private audit: AuditService) {}

  async queue(ctx: Ctx, q: { from?: string; to?: string }) {
    const range = q.from && q.to ? { gte: d(q.from), lte: d(q.to) } : undefined;
    const sc = employeeScope(ctx.user);
    const emp = { select: { id: true, matricule: true, lastName: true, firstName: true } };
    const [absences, evacuations, replacements, overtime, corrections] = await Promise.all([
      ctx.db.absence.findMany({ where: { status: 'OBSERVED', ...(range ? { date: range } : {}), employee: sc }, include: { employee: emp, assignment: { select: { startAt: true, endAt: true, post: { select: { code: true, name: true } } } }, replacements: { include: { replacementEmployee: emp } } }, orderBy: { date: 'asc' }, take: 500 }),
      ctx.db.attendanceEvent.findMany({ where: { type: 'EVACUATION', status: 'RECORDED', ...(range ? { date: range } : {}), employee: sc }, include: { employee: emp, assignment: { select: { startAt: true, endAt: true } } }, orderBy: { date: 'asc' }, take: 500 }),
      ctx.db.replacement.findMany({ where: { status: 'RECORDED', ...(range ? { assignment: { date: range } } : {}) }, include: { replacementEmployee: emp, assignment: { select: { date: true, startAt: true, endAt: true, employee: emp, post: { select: { code: true, name: true } } } } }, take: 500 }),
      ctx.db.overtime.findMany({ where: { status: { in: ['CALCULATED', 'SUBMITTED'] }, ...(range ? { date: range } : {}), employee: sc }, include: { employee: emp }, orderBy: { date: 'asc' }, take: 500 }),
      ctx.db.attendanceEvent.count({ where: { status: 'SUPERSEDED', ...(range ? { date: range } : {}) } }),
    ]);
    const hm = (x?: Date | null) => (x ? utcToLocalHm(x) : null);
    return serialize({
      counts: { absences: absences.length, evacuations: evacuations.length, replacements: replacements.length, overtime: overtime.length, correctedEvents: corrections },
      absences: absences.map((a) => ({ ...a, shift: a.assignment ? `${hm(a.assignment.startAt)}–${hm(a.assignment.endAt)}` : null })),
      evacuations: evacuations.map((e) => ({ ...e, timeLocal: hm(e.actualTime), endLocal: hm(e.endTime), shift: e.assignment ? `${hm(e.assignment.startAt)}–${hm(e.assignment.endAt)}` : null, lostMinutes: e.assignment && e.endTime ? minutesBetween(e.endTime, e.assignment.endAt) : null })),
      replacements: replacements.map((r) => ({ ...r, startLocal: hm(r.actualStart), endLocal: hm(r.actualEnd) })),
      overtime,
    }, DATE_ONLY);
  }

  private async record(db: TenantDb | Prisma.TransactionClient, ctx: Ctx, targetType: string, targetId: string, dto: { decision: string; category?: string; justified?: boolean; paid?: boolean; comment?: string }) {
    await db.hrQualification.create({ data: { targetType, targetId, decision: dto.decision, category: dto.category, justified: dto.justified, paid: dto.paid, comment: dto.comment, by: ctx.user.name } });
  }

  /** HR qualifies an absence (type, justified/paid). Original facts are kept; history in HrQualification. */
  async qualifyAbsence(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Decision, body);
    const ab = await ctx.db.absence.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!ab) throw notFound('Absence');
    if (ab.transmittedAt) throw new DomainError('ALREADY_TRANSMITTED', 'Absence already transmitted to payroll; record a regularisation instead', 409);
    let data: Prisma.AbsenceUpdateInput;
    if (dto.decision === 'APPROVED') {
      if (!dto.absenceTypeId) throw new DomainError('VALIDATION_FAILED', 'Absence type is required', 400);
      const t = await ctx.db.absenceType.findUnique({ where: { id: dto.absenceTypeId } });
      if (!t) throw new DomainError('INVALID_REFERENCE', 'Unknown absence type', 400);
      data = { status: 'APPROVED', absenceType: { connect: { id: t.id } }, justified: dto.justified ?? t.justified, paid: dto.paid ?? t.paid, hours: dto.hours ?? ab.hours };
    } else {
      data = { status: 'REJECTED', dedupKey: `${ab.dedupKey}#rejected#${ab.id}` };
    }
    await ctx.db.$transaction(async (tx) => {
      await tx.absence.update({ where: { id }, data });
      await this.record(tx, ctx, 'ABSENCE', id, { ...dto, category: dto.category ?? dto.absenceTypeId });
      if (ab.attendanceEventId) await tx.attendanceEvent.update({ where: { id: ab.attendanceEventId }, data: { status: dto.decision === 'APPROVED' ? 'QUALIFIED' : 'REJECTED' } });
    });
    await this.audit.log(ctx, 'QUALIFY', 'absence', id, { status: ab.status, justified: ab.justified, paid: ab.paid }, dto, dto.comment);
    return { ok: true };
  }

  /** Evacuation qualification. If not paid, the lost hours become an approved unpaid absence (deduction source). */
  async qualifyEvacuation(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Decision, body);
    const ev = await ctx.db.attendanceEvent.findFirst({ where: { id, type: 'EVACUATION', employee: employeeScope(ctx.user) }, include: { assignment: true } });
    if (!ev) throw notFound('Evacuation');
    if (ev.status !== 'RECORDED') throw new DomainError('INVALID_STATE', 'Evacuation already qualified', 409);
    if (dto.decision === 'APPROVED' && !ev.endTime) throw new DomainError('EVACUATION_NO_END', 'Complete the evacuation end time before qualifying', 409);
    await ctx.db.$transaction(async (tx) => {
      await tx.attendanceEvent.update({ where: { id }, data: { status: dto.decision === 'APPROVED' ? 'QUALIFIED' : 'REJECTED' } });
      await this.record(tx, ctx, 'EVACUATION', id, dto);
      if (dto.decision === 'APPROVED' && dto.paid === false && ev.assignment && ev.endTime) {
        const lost = dto.hours ?? round2(minutesBetween(ev.endTime, ev.assignment.endAt) / 60);
        if (lost > 0) {
          const type = dto.absenceTypeId ? await tx.absenceType.findUnique({ where: { id: dto.absenceTypeId } }) : await tx.absenceType.findUnique({ where: { code: 'EVAC_NP' } });
          await tx.absence.create({ data: { employeeId: ev.employeeId, date: ev.date, endDate: ev.date, hours: lost, source: 'CONTROLLER', assignmentId: ev.assignmentId, absenceTypeId: type?.id, status: 'APPROVED', justified: dto.justified ?? false, paid: false, dedupKey: `EVAC|${ev.id}`, notes: `Évacuation qualifiée non payée (${lost} h)`, createdBy: ctx.user.name } });
        }
      }
    });
    await this.audit.log(ctx, 'QUALIFY', 'evacuation', id, { status: ev.status }, dto, dto.comment);
    return { ok: true };
  }

  async verifyReplacement(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Decision, body);
    const r = await ctx.db.replacement.findUnique({ where: { id } });
    if (!r) throw notFound('Replacement');
    if (dto.decision === 'APPROVED' && (!r.actualStart || !r.actualEnd)) throw new DomainError('REPLACEMENT_INCOMPLETE', 'Replacement presence times are incomplete', 409);
    await ctx.db.$transaction(async (tx) => {
      await tx.replacement.update({ where: { id }, data: { status: dto.decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED', verifiedBy: ctx.user.name } });
      await tx.attendanceEvent.updateMany({ where: { replacementId: id }, data: { status: dto.decision === 'APPROVED' ? 'QUALIFIED' : 'REJECTED' } });
      await this.record(tx, ctx, 'REPLACEMENT', id, dto);
    });
    await this.audit.log(ctx, 'VERIFY', 'replacement', id, { status: r.status }, dto, dto.comment);
    return { ok: true };
  }

  async submitOvertime(ctx: Ctx, id: string) {
    const o = await ctx.db.overtime.findUnique({ where: { id } });
    if (!o || o.status !== 'CALCULATED') throw new DomainError('INVALID_STATE', 'Only calculated overtime can be submitted', 409);
    await ctx.db.overtime.update({ where: { id }, data: { status: 'SUBMITTED' } });
    await this.audit.log(ctx, 'SUBMIT', 'overtime', id);
    return { ok: true };
  }

  async decideOvertime(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(OvertimeDecision, body);
    const o = await ctx.db.overtime.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!o) throw notFound('Overtime');
    if (o.transmittedAt) throw new DomainError('ALREADY_TRANSMITTED', 'Overtime already transmitted to payroll', 409);
    if (dto.validatedMinutes !== undefined && dto.validatedMinutes > o.excessMinutes) throw new DomainError('VALIDATION_FAILED', 'Validated minutes cannot exceed calculated excess', 400);
    await ctx.db.$transaction(async (tx) => {
      await tx.overtime.update({ where: { id }, data: { status: dto.decision === 'APPROVED' ? 'VALIDATED' : 'REJECTED', validatedMinutes: dto.decision === 'APPROVED' ? dto.validatedMinutes ?? o.excessMinutes : 0, treatment: dto.treatment ?? o.treatment } });
      await this.record(tx, ctx, 'OVERTIME', id, { decision: dto.decision, category: dto.treatment, comment: dto.comment });
    });
    await this.audit.log(ctx, 'VALIDATE', 'overtime', id, { status: o.status }, dto, dto.comment);
    return { ok: true };
  }

  /** HR correction of a controller fact: a new event supersedes the old one; nothing is deleted. */
  async correctEvent(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Correction, body);
    const ev = await ctx.db.attendanceEvent.findUnique({ where: { id }, include: { assignment: true } });
    if (!ev) throw notFound('Event');
    if (ev.status === 'SUPERSEDED') throw new DomainError('INVALID_STATE', 'Event already corrected', 409);
    const date = ymd(ev.date);
    const { localToUtc, addDays } = await import('../common/dates');
    const at = (hhmm?: string, fallback?: Date | null) => {
      if (!hhmm) return fallback ?? null;
      let t = localToUtc(date, hhmm);
      if (ev.assignment && t.getTime() < ev.assignment.startAt.getTime() - 6 * 3600000) t = localToUtc(ymd(addDays(ev.date, 1)), hhmm);
      return t;
    };
    const created = await ctx.db.$transaction(async (tx) => {
      const n = await tx.attendanceEvent.create({ data: { employeeId: ev.employeeId, assignmentId: ev.assignmentId, observationId: ev.observationId, date: ev.date, type: dto.type ?? ev.type, actualTime: at(dto.time, ev.actualTime), endTime: at(dto.endTime, ev.endTime), source: 'HR', replacementId: ev.replacementId, notes: `Correction RH: ${dto.reason}`, createdBy: ctx.user.name } });
      await tx.attendanceEvent.update({ where: { id }, data: { status: 'SUPERSEDED', supersededById: n.id } });
      if (ev.type === 'ABSENCE_OBSERVED' && (dto.type ?? ev.type) !== 'ABSENCE_OBSERVED') {
        const ab = await tx.absence.findUnique({ where: { attendanceEventId: id } });
        if (ab && ab.status === 'OBSERVED') await tx.absence.update({ where: { id: ab.id }, data: { status: 'REJECTED', dedupKey: `${ab.dedupKey}#rejected#${ab.id}`, notes: `Corrected: ${dto.reason}` } });
      }
      await this.record(tx, ctx, 'EVENT', id, { decision: 'QUALIFIED', category: 'CORRECTION', comment: dto.reason });
      return n;
    });
    await this.audit.log(ctx, 'CORRECT', 'attendanceEvent', id, { type: ev.type, actualTime: ev.actualTime, endTime: ev.endTime }, { newEventId: created.id, ...dto }, dto.reason);
    return serialize(created, DATE_ONLY);
  }

  /** HR manual absence: works without any schedule or attendance control. Duplicates are refused. */
  async manualAbsence(ctx: Ctx, body: unknown) {
    const dto = parse(ManualAbsence, body);
    const emp = await ctx.db.employee.findFirst({ where: { id: dto.employeeId, ...employeeScope(ctx.user) } });
    if (!emp) throw notFound('Employee');
    const start = d(dto.date), end = d(dto.endDate ?? dto.date);
    if (end < start) throw new DomainError('CONSTRAINT_VIOLATION', 'End date before start date', 400);
    const overlap = await ctx.db.absence.findFirst({ where: { employeeId: dto.employeeId, status: { not: 'REJECTED' }, date: { lte: end }, endDate: { gte: start } } });
    if (overlap) throw new DomainError('DUPLICATE_ABSENCE', `An absence already exists on ${ymd(overlap.date)} for this employee`, 409, { absenceId: overlap.id });
    const t = await ctx.db.absenceType.findUnique({ where: { id: dto.absenceTypeId } });
    if (!t) throw new DomainError('INVALID_REFERENCE', 'Unknown absence type', 400);
    const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    const ab = await ctx.db.$transaction(async (tx) => {
      const a = await tx.absence.create({ data: { employeeId: dto.employeeId, date: start, endDate: end, hours: dto.hours ?? days * 8, source: 'HR_MANUAL', absenceTypeId: t.id, status: 'APPROVED', justified: dto.justified ?? t.justified, paid: dto.paid ?? t.paid, dedupKey: `${dto.employeeId}|${dto.date}|DAY`, notes: dto.notes, createdBy: ctx.user.name } });
      await tx.hrQualification.create({ data: { targetType: 'ABSENCE', targetId: a.id, decision: 'APPROVED', category: t.code, justified: a.justified, paid: a.paid, comment: 'Saisie manuelle RH', by: ctx.user.name } });
      return a;
    });
    await this.audit.log(ctx, 'CREATE_MANUAL', 'absence', ab.id, null, dto);
    return serialize(ab, DATE_ONLY);
  }

  async absences(ctx: Ctx, q: { from?: string; to?: string; status?: string; employeeId?: string; source?: string; page?: string }) {
    const where: Prisma.AbsenceWhereInput = {
      employee: employeeScope(ctx.user), ...(q.from && q.to ? { date: { gte: d(q.from), lte: d(q.to) } } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.source ? { source: q.source } : {}),
    };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data] = await Promise.all([
      ctx.db.absence.count({ where }),
      ctx.db.absence.findMany({ where, orderBy: [{ date: 'desc' }], skip: (page - 1) * 50, take: 50, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, absenceType: { select: { code: true, name: true } }, replacements: { include: { replacementEmployee: { select: { matricule: true, lastName: true, firstName: true } } } }, assignment: { select: { startAt: true, endAt: true, status: true, post: { select: { code: true, name: true } } } } } }),
    ]);
    return serialize({ total, page, pageSize: 50, data: data.map((a) => ({ ...a, shift: a.assignment ? `${utcToLocalHm(a.assignment.startAt)}–${utcToLocalHm(a.assignment.endAt)}` : null })) }, DATE_ONLY);
  }

  async overtimeList(ctx: Ctx, q: { from?: string; to?: string; status?: string; page?: string }) {
    const where: Prisma.OvertimeWhereInput = { employee: employeeScope(ctx.user), ...(q.from && q.to ? { date: { gte: d(q.from), lte: d(q.to) } } : {}), ...(q.status ? { status: q.status } : {}) };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data, sums] = await Promise.all([
      ctx.db.overtime.count({ where }),
      ctx.db.overtime.findMany({ where, orderBy: { date: 'desc' }, skip: (page - 1) * 50, take: 50, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } } } }),
      ctx.db.overtime.groupBy({ by: ['status'], where, _sum: { excessMinutes: true, validatedMinutes: true, dayMinutes: true, nightMinutes: true, restDayMinutes: true, holidayMinutes: true, tier1Minutes: true, tier2Minutes: true }, _count: true }),
    ]);
    return serialize({ total, page, pageSize: 50, data, sums }, DATE_ONLY);
  }

  async history(ctx: Ctx, targetType: string, targetId: string) {
    return serialize(await ctx.db.hrQualification.findMany({ where: { targetType, targetId }, orderBy: { at: 'asc' } }), DATE_ONLY);
  }

  /** Transmit HR-approved items of the period to payroll. Idempotent (unique idempotencyKey). */
  async transmit(ctx: Ctx, periodId: string) {
    const r = await transmitToPayroll(ctx.db, periodId, ctx.user.name);
    await this.audit.log(ctx, 'TRANSMIT_TO_PAYROLL', 'payrollPeriod', periodId, null, r);
    return r;
  }
}

/**
 * Payroll interface. ONLY:
 *  - absences with status APPROVED and paid=false  → deduction (+ allowance of the absence type); only the part inside the period
 *  - paid leave (absence type CONGE) → leave days deducted and paid at the average gross of the last 12 months
 *  - recorded late arrivals (shift without absence) → lateness deduction
 *  - overtime with status VALIDATED and treatment PAYABLE → overtime variables per bucket
 *  - validated departures leaving in the period → end-of-contract indemnities
 * Each produces a variable with a deterministic idempotencyKey; re-running never duplicates.
 */
export async function transmitToPayroll(db: TenantDb, periodId: string, by: string) {
  const period = await db.payrollPeriod.findUnique({ where: { id: periodId } });
  if (!period) throw notFound('Payroll period');
  if (period.status === 'CLOSED') throw new DomainError('PAYROLL_PERIOD_LOCKED', 'The payroll period is closed', 423);
  const absences = await db.absence.findMany({ where: { status: 'APPROVED', date: { lte: period.endDate }, endDate: { gte: period.startDate }, OR: [{ paid: false }, { absenceType: { code: 'CONGE' } }] }, include: { absenceType: true } });
  const overtime = await db.overtime.findMany({ where: { status: 'VALIDATED', treatment: 'PAYABLE', date: { gte: period.startDate, lte: period.endDate } } });
  const vars: Prisma.PayrollVariableCreateManyInput[] = [];
  const v = (employeeId: string, rubricCode: string, source: string, sourceRef: string, key: string, q: { quantity?: number; amount?: number }) =>
    vars.push({ periodId, employeeId, rubricCode, ...q, source, sourceRef, status: 'APPROVED', approvedBy: by, approvedAt: new Date(), idempotencyKey: key, createdBy: by });
  const params = await paramMap(db, period.endDate);
  const daysPerMonth = params.get('DAYS_PER_MONTH', 30), hoursPerMonth = params.get('HOURS_PER_MONTH', 208);
  const periodDays = daysBetweenInclusive(period.startDate, period.endDate);
  // calendar days of the period → hours of the hourly rubrics, so that a whole month deducts exactly one month of salary
  const dayHours = (days: number) => round2((Math.min(days >= periodDays ? daysPerMonth : days, daysPerMonth) * hoursPerMonth) / daysPerMonth);
  const avg = new Map<string, number | null>();
  for (const a of absences) {
    const code = a.absenceType?.code;
    const from = a.date > period.startDate ? a.date : period.startDate, to = a.endDate < period.endDate ? a.endDate : period.endDate;
    const days = daysBetweenInclusive(from, to);
    // an absence inside one period keeps its historical keys; a longer one gets one set of keys per period
    const sfx = a.date >= period.startDate && a.endDate <= period.endDate ? '' : `:${period.code}`;
    // a one-day absence keeps its hours (partial absences); several days (or leave) count in calendar days
    const hours = a.date.getTime() === a.endDate.getTime() && code !== 'CONGE' ? num(a.hours) : dayHours(days);
    if (code === 'CONGE') {
      if (!avg.has(a.employeeId)) avg.set(a.employeeId, await averageGross(db, a.employeeId, period.startDate));
      const g = avg.get(a.employeeId);
      if (g === null || g === undefined) continue; // no payslip history yet: the salary simply continues during the leave
      const q = Math.min(days >= periodDays ? daysPerMonth : days, daysPerMonth);
      v(a.employeeId, 'ABS_CP', 'ABSENCE', a.id, `ABS:${a.id}${sfx}`, { quantity: hours });
      v(a.employeeId, 'IND_CP', 'ABSENCE', a.id, `CP:${a.id}${sfx}`, { amount: round2((q * g) / daysPerMonth) });
      continue;
    }
    v(a.employeeId, a.absenceType?.payrollRubricCode || 'ABS_NP', 'ABSENCE', a.id, `ABS:${a.id}${sfx}`, { quantity: hours });
    // allowance of the absence type (sickness, work accident, maternity) on the same hours
    let indemnity = hours;
    if (code === 'MATERNITE') { // first MATERNITY_PAID_DAYS days at 50 %, then 0 %
      const lastPaid = addDays(a.date, params.get('MATERNITY_PAID_DAYS', 98) - 1);
      const paidDays = lastPaid < from ? 0 : daysBetweenInclusive(from, lastPaid < to ? lastPaid : to);
      indemnity = paidDays === days ? hours : dayHours(paidDays);
    }
    if (a.absenceType?.indemnityRubricCode && indemnity > 0) v(a.employeeId, a.absenceType.indemnityRubricCode, 'ABSENCE', a.id, `IND:${a.id}${sfx}`, { quantity: indemnity });
  }
  // lateness: minutes after the planned start, unless the shift already carries an absence (replaced agent)
  const lates = await db.attendanceEvent.findMany({ where: { type: 'LATE_ARRIVAL', status: { notIn: ['SUPERSEDED', 'REJECTED'] }, assignmentId: { not: null }, date: { gte: period.startDate, lte: period.endDate } }, include: { assignment: { include: { events: true, absences: { where: { status: { not: 'REJECTED' } }, select: { id: true } } } } } });
  const lateDone = new Set<string>();
  for (const e of lates) {
    const a = e.assignment;
    if (!a || a.status === 'CANCELLED' || a.absences.length || lateDone.has(a.id)) continue;
    lateDone.add(a.id);
    const late = compare(a, a.events, false).lateMinutes;
    if (late > 0) v(a.employeeId, 'RETARD', 'LATENESS', a.id, `LATE:${a.id}`, { quantity: round2(late / 60) });
  }
  // final settlement on the exit payslip
  const departures = await db.departure.findMany({ where: { status: 'VALIDATED', exitDate: { gte: period.startDate, lte: period.endDate } } });
  for (const dp of departures) {
    const parts: [string, Prisma.Decimal][] = [['IND_CP_SOLDE', dp.leaveCompensation], ['IND_LIC', dp.indemnityAmount], ['IND_PREAVIS', dp.noticeAmount], ['RET_PREAVIS', dp.noticeRetainedAmount], ['IND_RETRAITE', dp.retirementAmount], ['IND_AUTRE', dp.otherAmount]];
    for (const [code, amount] of parts) if (num(amount) > 0) v(dp.employeeId, code, 'DEPARTURE', dp.id, `DEP:${dp.id}:${code}`, { amount: num(amount) });
  }
  for (const o of overtime) {
    const ratio = o.excessMinutes ? (o.validatedMinutes ?? o.excessMinutes) / o.excessMinutes : 0;
    const buckets: [string, number][] = [['HS_25', o.tier1Minutes], ['HS_50', o.tier2Minutes], ['HS_JOUR', o.dayMinutes], ['HS_NUIT', o.nightMinutes], ['HS_REPOS', o.restDayMinutes], ['HS_FERIE', o.holidayMinutes]];
    for (const [code, mins] of buckets) {
      const hours = round2((code === 'HS_FERIE' ? mins : mins * ratio) / 60); // holiday hours are not overtime: not scaled by the validated excess
      if (hours > 0) vars.push({ periodId, employeeId: o.employeeId, rubricCode: code, quantity: hours, source: 'OVERTIME', sourceRef: o.id, status: 'APPROVED', approvedBy: by, approvedAt: new Date(), idempotencyKey: `OT:${o.id}:${code}`, createdBy: by });
    }
  }
  const res = await db.payrollVariable.createMany({ data: vars, skipDuplicates: true });
  const now = new Date();
  await db.absence.updateMany({ where: { id: { in: absences.map((a) => a.id) }, transmittedAt: null }, data: { transmittedAt: now } });
  await db.overtime.updateMany({ where: { id: { in: overtime.map((o) => o.id) }, transmittedAt: null }, data: { transmittedAt: now } });
  return { candidates: vars.length, created: res.count, skippedDuplicates: vars.length - res.count };
}

@ApiTags('qualification')
@Controller()
export class QualificationController {
  constructor(private svc: QualificationService) {}
  @Get('qualification/queue') @Perm('qualification.view') queue(@C() ctx: Ctx, @Query() q: { from?: string; to?: string }) { return this.svc.queue(ctx, q); }
  @Post('qualification/absences/:id') @Perm('qualification.validate') qa(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.qualifyAbsence(ctx, id, b); }
  @Post('qualification/evacuations/:id') @Perm('qualification.validate') qe(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.qualifyEvacuation(ctx, id, b); }
  @Post('qualification/replacements/:id') @Perm('qualification.validate') qr(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.verifyReplacement(ctx, id, b); }
  @Post('qualification/events/:id/correct') @Perm('qualification.validate') corr(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.correctEvent(ctx, id, b); }
  @Get('qualification/history/:type/:id') @Perm('qualification.view') hist(@C() ctx: Ctx, @Param('type') t: string, @Param('id') id: string) { return this.svc.history(ctx, t, id); }
  @Post('qualification/transmit/:periodId') @Perm('qualification.validate') transmit(@C() ctx: Ctx, @Param('periodId') id: string) { return this.svc.transmit(ctx, id); }
  @Get('absences') @Perm('qualification.view', 'leave.view') absences(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.svc.absences(ctx, q); }
  @Post('absences/manual') @Perm('qualification.create') manual(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.manualAbsence(ctx, b); }
  @Get('overtime') @Perm('overtime.view') ot(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.svc.overtimeList(ctx, q); }
  @Post('overtime/:id/submit') @Perm('overtime.create', 'overtime.validate') submit(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.submitOvertime(ctx, id); }
  @Post('overtime/:id/decide') @Perm('overtime.validate') decide(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.decideOvertime(ctx, id, b); }
}
