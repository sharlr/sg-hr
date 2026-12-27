import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AttendanceEvent, Prisma, ScheduleAssignment } from '../../generated/tenant';
import { C, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, localDate, localToUtc, minutesBetween, utcToLocalHm, ymd } from '../common/dates';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { getSetting } from './shared';
import type { TenantDb } from '../tenancy/tenant-clients.service';

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const EVENT_TYPES = ['ARRIVAL', 'DEPARTURE', 'LATE_ARRIVAL', 'ABSENCE_OBSERVED', 'EVACUATION'] as const;
const RecordEvent = z.object({
  employeeId: z.string().uuid(), assignmentId: z.string().uuid().nullable().optional(), observationId: z.string().uuid().nullable().optional(),
  date: zDate, type: z.enum(EVENT_TYPES), time: hm.optional(), endTime: hm.optional(), notes: z.string().max(1000).optional(),
  /** the new fact replaces what was recorded on the shift (correction) instead of adding a clocking */
  correct: z.boolean().optional(),
});
const Observation = z.object({ postId: z.string().uuid().nullable().optional(), observedAt: z.string().optional(), notes: z.string().max(2000).optional() });
const ReplacementDto = z.object({ assignmentId: z.string().uuid(), replacementEmployeeId: z.string().uuid(), start: hm.optional(), end: hm.optional(), notes: z.string().max(1000).optional(), afterEvacuation: z.boolean().optional() });
/** Facts replaced on the shift when a controller corrects it with a fact of the given type. */
const REPLACES: Record<(typeof EVENT_TYPES)[number], string[]> = {
  ARRIVAL: ['ARRIVAL', 'LATE_ARRIVAL', 'ABSENCE_OBSERVED'], LATE_ARRIVAL: ['ARRIVAL', 'LATE_ARRIVAL', 'ABSENCE_OBSERVED'],
  DEPARTURE: ['DEPARTURE', 'EVACUATION', 'ABSENCE_OBSERVED'], EVACUATION: ['DEPARTURE', 'EVACUATION', 'ABSENCE_OBSERVED'],
  ABSENCE_OBSERVED: [...EVENT_TYPES],
};
const LIVE = { notIn: ['SUPERSEDED', 'REJECTED'] };
const qualified = () => new DomainError('ALREADY_QUALIFIED', 'Déjà qualifié par les RH : la correction se fait dans « Qualification RH »', 409);
const Validate = z.object({ assignmentIds: z.array(z.string().uuid()).min(1).max(500) });
const Range = z.object({ from: zDate, to: zDate });

/** Resolve a local HH:MM to an instant, attaching it to the right calendar day for night shifts. */
function resolveTime(date: string, hhmm: string, a?: ScheduleAssignment | null): Date {
  let t = localToUtc(date, hhmm);
  if (a && t.getTime() < a.startAt.getTime() - 6 * 3600000) t = localToUtc(ymd(addDays(d(date), 1)), hhmm);
  return t;
}

export interface Comparison {
  plannedMinutes: number; arrival?: Date; departure?: Date; lateMinutes: number; earlyMinutes: number;
  absent: boolean; evacuated: boolean; evacuationEnd?: Date; workedMinutes: number; deviationMinutes: number; replaced: boolean;
  /** arrival / departure taken from the plan (no exception recorded by the controller) */
  presumedArrival: boolean; presumedDeparture: boolean;
}

/**
 * Plan vs actual for one theoretical shift. The shift itself is never modified.
 * presume=true (setting attendance.presumePresent): without an exception the agent is considered present for the planned hours —
 * the controller only records late arrival, absence, evacuation or extra hours.
 */
export function compare(a: ScheduleAssignment, events: AttendanceEvent[], replaced: boolean, toleranceMin = 5, presume = false, now = new Date()): Comparison {
  const live = events.filter((e) => e.status !== 'SUPERSEDED' && e.status !== 'REJECTED');
  const plannedMinutes = minutesBetween(a.startAt, a.endAt);
  const arrivals = live.filter((e) => (e.type === 'ARRIVAL' || e.type === 'LATE_ARRIVAL') && e.actualTime).map((e) => e.actualTime!);
  const departures = live.filter((e) => e.type === 'DEPARTURE' && e.actualTime).map((e) => e.actualTime!);
  const evac = live.find((e) => e.type === 'EVACUATION');
  const absent = live.some((e) => e.type === 'ABSENCE_OBSERVED');
  let arrival = arrivals.length ? new Date(Math.min(...arrivals.map((x) => x.getTime()))) : undefined;
  let departure = departures.length ? new Date(Math.max(...departures.map((x) => x.getTime()))) : undefined;
  if (evac?.endTime && (!departure || evac.endTime < departure)) departure = evac.endTime;
  let presumedArrival = false, presumedDeparture = false;
  if (presume && !absent) {
    if (!arrival && a.startAt <= now) { arrival = a.startAt; presumedArrival = true; }
    if (!departure && arrival && a.endAt <= now) { departure = a.endAt; presumedDeparture = true; }
  }
  const late = arrival ? minutesBetween(a.startAt, arrival) : 0;
  const early = departure ? minutesBetween(departure, a.endAt) : 0;
  const worked = arrival && departure ? minutesBetween(arrival, departure) : 0;
  return {
    plannedMinutes, arrival, departure, absent, evacuated: !!evac, evacuationEnd: evac?.endTime ?? undefined, replaced, presumedArrival, presumedDeparture,
    lateMinutes: late > toleranceMin ? late : 0, earlyMinutes: early > toleranceMin ? early : 0,
    workedMinutes: worked, deviationMinutes: worked - (absent ? 0 : plannedMinutes),
  };
}

function overlapMinutes(a1: Date, a2: Date, b1: Date, b2: Date) {
  const s = Math.max(a1.getTime(), b1.getTime()), e = Math.min(a2.getTime(), b2.getTime());
  return e > s ? Math.round((e - s) / 60000) : 0;
}

/** Minutes of [s,e] falling inside the night window (local time), e.g. 21:00–05:00. */
export function nightMinutes(s: Date, e: Date, nightStart = '21:00', nightEnd = '05:00') {
  let total = 0;
  for (let day = d(localDate(new Date(s.getTime() - 86400000))); day <= d(localDate(e)); day = addDays(day, 1)) {
    const ns = localToUtc(day, nightStart);
    let ne = localToUtc(day, nightEnd);
    if (ne <= ns) ne = localToUtc(addDays(day, 1), nightEnd);
    total += overlapMinutes(s, e, ns, ne);
  }
  return total;
}

/** Pluggable time-clock / biometric adapter boundary. Real devices must be confirmed before being declared supported. */
export interface ClockRecord { badge: string; at: string; direction: 'IN' | 'OUT' }
export interface ClockProvider { name: string; parse(payload: unknown): ClockRecord[] }
export const SimulatedClockProvider: ClockProvider = {
  name: 'SIMULATED',
  parse(payload: unknown) {
    return parse(z.object({ records: z.array(z.object({ badge: z.string(), at: z.string(), direction: z.enum(['IN', 'OUT']) })) }), payload).records;
  },
};

@Injectable()
export class AttendanceService {
  constructor(private audit: AuditService) {}

  async day(ctx: Ctx, date: string, siteId?: string, postId?: string) {
    const tolerance = await getSetting(ctx.db, 'attendance.lateToleranceMinutes', 5);
    const presume = await getSetting(ctx.db, 'attendance.presumePresent', true);
    const assigns = await ctx.db.scheduleAssignment.findMany({
      where: { date: d(date), status: { not: 'CANCELLED' }, employee: employeeScope(ctx.user), ...(postId ? { postId } : {}), ...(siteId ? { post: { siteId } } : {}) },
      include: {
        employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, post: { select: { id: true, code: true, name: true, site: { select: { id: true, code: true, name: true } } } },
        events: { where: { status: LIVE }, orderBy: { createdAt: 'asc' } }, absences: true, replacements: { where: { status: { not: 'REJECTED' } }, include: { replacementEmployee: { select: { id: true, matricule: true, lastName: true, firstName: true } } } },
      },
      orderBy: [{ postId: 'asc' }, { startAt: 'asc' }],
    });
    const rows = assigns.map((a) => {
      const cmp = compare(a, a.events, a.replacements.length > 0, tolerance, presume);
      return {
        ...a, startLocal: utcToLocalHm(a.startAt), endLocal: utcToLocalHm(a.endAt),
        comparison: { ...cmp, arrival: cmp.arrival && utcToLocalHm(cmp.arrival), departure: cmp.departure && utcToLocalHm(cmp.departure), evacuationEnd: cmp.evacuationEnd && utcToLocalHm(cmp.evacuationEnd) },
        events: a.events.map((e) => ({ ...e, timeLocal: e.actualTime && utcToLocalHm(e.actualTime), endLocal: e.endTime && utcToLocalHm(e.endTime) })),
        replacements: a.replacements.map((r) => ({ ...r, startLocal: r.actualStart && utcToLocalHm(r.actualStart), endLocal: r.actualEnd && utcToLocalHm(r.actualEnd) })),
      };
    });
    const unplanned = await ctx.db.attendanceEvent.findMany({ where: { date: d(date), assignmentId: null, status: LIVE, employee: employeeScope(ctx.user) }, include: { employee: { select: { matricule: true, lastName: true, firstName: true } } } });
    const kpi = {
      presume, planned: rows.length, controlled: rows.filter((r) => r.events.length > 0).length, present: rows.filter((r) => r.comparison.arrival).length,
      late: rows.filter((r) => r.comparison.lateMinutes > 0).length, absent: rows.filter((r) => r.comparison.absent).length, evacuated: rows.filter((r) => r.comparison.evacuated).length,
      replaced: rows.filter((r) => r.replacements.length).length, notControlled: rows.filter((r) => !r.events.length).length,
    };
    return serialize({ date, kpi, rows, unplanned: unplanned.map((e) => ({ ...e, timeLocal: e.actualTime && utcToLocalHm(e.actualTime) })) }, DATE_ONLY);
  }

  async observation(ctx: Ctx, body: unknown) {
    const dto = parse(Observation, body);
    const o = await ctx.db.controlObservation.create({ data: { controllerUserId: ctx.user.id, postId: dto.postId ?? null, observedAt: dto.observedAt ? new Date(dto.observedAt) : new Date(), notes: dto.notes } });
    await this.audit.log(ctx, 'CREATE', 'controlObservation', o.id, null, dto);
    return o;
  }

  /** Correction: live facts of the shift are superseded (kept as history) and the linked observed absence is withdrawn. */
  private async supersede(tx: Prisma.TransactionClient, assignmentId: string, types: string[]) {
    const events = await tx.attendanceEvent.findMany({ where: { assignmentId, type: { in: types }, status: LIVE } });
    if (events.some((e) => e.status === 'QUALIFIED')) throw qualified();
    await tx.attendanceEvent.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { status: 'SUPERSEDED' } });
    const absences = await tx.absence.findMany({ where: { attendanceEventId: { in: events.filter((e) => e.type === 'ABSENCE_OBSERVED').map((e) => e.id) }, status: { not: 'REJECTED' } } });
    if (absences.some((x) => x.status !== 'OBSERVED')) throw qualified();
    for (const x of absences) await tx.absence.update({ where: { id: x.id }, data: { status: 'REJECTED', dedupKey: `${x.dedupKey}#rejected#${x.id}`, notes: 'Corrigé par le contrôleur' } });
    return { absenceIds: absences.map((x) => x.id) };
  }

  private async dropReplacements(tx: Prisma.TransactionClient, where: Prisma.ReplacementWhereInput) {
    const reps = await tx.replacement.findMany({ where: { ...where, status: { not: 'REJECTED' } } });
    if (reps.some((r) => r.status !== 'RECORDED')) throw qualified();
    const ids = reps.map((r) => r.id);
    await tx.replacement.updateMany({ where: { id: { in: ids } }, data: { status: 'REJECTED' } });
    await tx.attendanceEvent.updateMany({ where: { replacementId: { in: ids } }, data: { status: 'SUPERSEDED' } });
    return ids;
  }

  /** Controller withdraws everything recorded on a shift: it goes back to "to check". */
  async reset(ctx: Ctx, assignmentId: string) {
    const a = await ctx.db.scheduleAssignment.findFirst({ where: { id: assignmentId, employee: employeeScope(ctx.user) } });
    if (!a) throw notFound('Shift');
    const replacements = await ctx.db.$transaction(async (tx) => { await this.supersede(tx, a.id, [...EVENT_TYPES]); return this.dropReplacements(tx, { assignmentId: a.id }); });
    await this.audit.log(ctx, 'RESET_CONTROL', 'scheduleAssignment', a.id, null, { replacements });
    return { ok: true };
  }

  async cancelReplacement(ctx: Ctx, id: string) {
    const r = await ctx.db.replacement.findFirst({ where: { id, status: { not: 'REJECTED' }, assignment: { employee: employeeScope(ctx.user) } } });
    if (!r) throw notFound('Replacement');
    await ctx.db.$transaction((tx) => this.dropReplacements(tx, { id }));
    await this.audit.log(ctx, 'CANCEL', 'replacement', id, { status: r.status }, { status: 'REJECTED' });
    return { ok: true };
  }

  /** Controller records a FACT. An observed absence creates an Absence row (status OBSERVED) — the shift is untouched. */
  async record(ctx: Ctx, body: unknown, source = 'CONTROLLER') {
    const dto = parse(RecordEvent, body);
    const emp = await ctx.db.employee.findFirst({ where: { id: dto.employeeId, ...employeeScope(ctx.user) } });
    if (!emp) throw notFound('Employee');
    let a: ScheduleAssignment | null = null;
    if (dto.assignmentId) {
      a = await ctx.db.scheduleAssignment.findUnique({ where: { id: dto.assignmentId } });
      if (!a || a.employeeId !== dto.employeeId) throw new DomainError('INVALID_REFERENCE', 'Shift does not belong to this employee', 400);
    }
    if (['ARRIVAL', 'DEPARTURE', 'LATE_ARRIVAL'].includes(dto.type) && !dto.time) throw new DomainError('TIME_REQUIRED', 'Actual time is required for this event', 400);
    const endTime = dto.endTime ? resolveTime(dto.date, dto.endTime, a) : null;
    let actualTime = dto.time ? resolveTime(dto.date, dto.time, a) : dto.type === 'EVACUATION' ? new Date() : null;
    // an evacuation is often recorded after the agent left
    if (dto.type === 'EVACUATION' && endTime && actualTime && actualTime > endTime) actualTime = endTime;
    const ev = await ctx.db.$transaction(async (tx) => {
      const old = dto.correct && a ? await this.supersede(tx, a.id, REPLACES[dto.type]) : { absenceIds: [] };
      // present after all, from the planned start: nobody replaced the agent
      if (dto.type === 'ARRIVAL' && old.absenceIds.length) await this.dropReplacements(tx, { assignmentId: a!.id });
      const e = await tx.attendanceEvent.create({ data: { employeeId: dto.employeeId, assignmentId: dto.assignmentId ?? null, observationId: dto.observationId ?? null, date: d(dto.date), type: dto.type, actualTime, endTime, notes: dto.notes, source, createdBy: ctx.user.name } });
      if (dto.type === 'ABSENCE_OBSERVED') {
        const key = `${dto.employeeId}|${dto.date}|${dto.assignmentId ?? 'DAY'}`;
        const existing = await tx.absence.findUnique({ where: { dedupKey: key } });
        if (existing) throw new DomainError('DUPLICATE_ABSENCE', 'An absence is already recorded for this employee and shift/day', 409, { absenceId: existing.id });
        const ab = await tx.absence.create({ data: { employeeId: dto.employeeId, date: d(dto.date), endDate: d(dto.date), hours: a ? minutesBetween(a.startAt, a.endAt) / 60 : 8, source, assignmentId: dto.assignmentId ?? null, attendanceEventId: e.id, status: 'OBSERVED', dedupKey: key, notes: dto.notes, createdBy: ctx.user.name } });
        if (old.absenceIds.length) await tx.replacement.updateMany({ where: { absenceId: { in: old.absenceIds } }, data: { absenceId: ab.id } });
      }
      return e;
    });
    await this.audit.log(ctx, 'RECORD_EVENT', 'attendanceEvent', ev.id, null, dto);
    return serialize(ev, DATE_ONLY);
  }

  /** Controller confirms presence (planned arrival) for shifts already started that have no record yet. */
  async validate(ctx: Ctx, body: unknown) {
    const { assignmentIds } = parse(Validate, body);
    const now = new Date();
    const rows = await ctx.db.scheduleAssignment.findMany({ where: { id: { in: assignmentIds }, status: { not: 'CANCELLED' }, startAt: { lte: now }, employee: employeeScope(ctx.user) }, include: { events: { where: { status: { notIn: ['SUPERSEDED', 'REJECTED'] } }, select: { id: true } } } });
    const todo = rows.filter((a) => !a.events.length);
    if (todo.length) await ctx.db.attendanceEvent.createMany({ data: todo.map((a) => ({ employeeId: a.employeeId, assignmentId: a.id, date: a.date, type: 'ARRIVAL', actualTime: a.startAt, source: 'CONTROLLER', notes: 'Présence validée par le contrôleur', createdBy: ctx.user.name })) });
    await this.audit.log(ctx, 'VALIDATE_PRESENCE', 'attendanceEvent', null, null, { validated: todo.length, requested: assignmentIds.length });
    return { validated: todo.length, skipped: assignmentIds.length - todo.length };
  }

  /** Replacement = separate linked facts: original absence is kept (created if missing), replacement presence is a new event. */
  async replace(ctx: Ctx, body: unknown) {
    const dto = parse(ReplacementDto, body);
    const a = await ctx.db.scheduleAssignment.findUnique({ where: { id: dto.assignmentId } });
    if (!a || a.status === 'CANCELLED') throw notFound('Shift');
    if (a.employeeId === dto.replacementEmployeeId) throw new DomainError('VALIDATION_FAILED', 'Replacement must be a different employee', 400);
    const date = ymd(a.date);
    const start = dto.start ? resolveTime(date, dto.start, a) : null;
    const end = dto.end ? resolveTime(date, dto.end, a) : null;
    const result = await ctx.db.$transaction(async (tx) => {
      const key = `${a.employeeId}|${date}|${a.id}`;
      let absence = await tx.absence.findUnique({ where: { dedupKey: key } });
      // after an evacuation the agent worked until the evacuation time: no absence for the whole shift
      if (!absence && !dto.afterEvacuation) {
        const ev = await tx.attendanceEvent.create({ data: { employeeId: a.employeeId, assignmentId: a.id, date: a.date, type: 'ABSENCE_OBSERVED', source: 'CONTROLLER', notes: 'Absence constatée lors du remplacement', createdBy: ctx.user.name } });
        absence = await tx.absence.create({ data: { employeeId: a.employeeId, date: a.date, endDate: a.date, hours: minutesBetween(a.startAt, a.endAt) / 60, source: 'CONTROLLER', assignmentId: a.id, attendanceEventId: ev.id, status: 'OBSERVED', dedupKey: key, createdBy: ctx.user.name } });
      }
      const rep = await tx.replacement.create({ data: { absenceId: absence?.id ?? null, assignmentId: a.id, replacementEmployeeId: dto.replacementEmployeeId, actualStart: start, actualEnd: end, notes: dto.notes, createdBy: ctx.user.name } });
      const presence = await tx.attendanceEvent.create({ data: { employeeId: dto.replacementEmployeeId, assignmentId: null, date: a.date, type: 'REPLACEMENT_PRESENCE', actualTime: start, endTime: end, source: 'CONTROLLER', replacementId: rep.id, notes: `Remplacement poste ${a.postId ?? ''}`, createdBy: ctx.user.name } });
      return { replacement: rep, absenceId: absence?.id ?? null, presenceEventId: presence.id };
    });
    await this.audit.log(ctx, 'RECORD_REPLACEMENT', 'replacement', result.replacement.id, null, dto);
    return serialize(result, DATE_ONLY);
  }

  async updateReplacement(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ replacementEmployeeId: z.string().uuid().optional(), start: hm.optional(), end: hm.optional() }), body);
    const r = await ctx.db.replacement.findUnique({ where: { id }, include: { assignment: true } });
    if (!r) throw notFound('Replacement');
    if (r.status !== 'RECORDED') throw qualified();
    const replacementEmployeeId = dto.replacementEmployeeId ?? r.replacementEmployeeId;
    if (replacementEmployeeId === r.assignment.employeeId) throw new DomainError('VALIDATION_FAILED', 'Replacement must be a different employee', 400);
    const date = ymd(r.assignment.date);
    const data = { replacementEmployeeId, actualStart: dto.start ? resolveTime(date, dto.start, r.assignment) : r.actualStart, actualEnd: dto.end ? resolveTime(date, dto.end, r.assignment) : r.actualEnd };
    await ctx.db.replacement.update({ where: { id }, data });
    await ctx.db.attendanceEvent.updateMany({ where: { replacementId: id, type: 'REPLACEMENT_PRESENCE' }, data: { employeeId: replacementEmployeeId, actualTime: data.actualStart, endTime: data.actualEnd } });
    await this.audit.log(ctx, 'UPDATE', 'replacement', id, { replacementEmployeeId: r.replacementEmployeeId, actualStart: r.actualStart, actualEnd: r.actualEnd }, data);
    return { ok: true };
  }

  async deviceImport(ctx: Ctx, providerName: string, payload: unknown) {
    const provider = [SimulatedClockProvider].find((p) => p.name === providerName.toUpperCase());
    if (!provider) throw new DomainError('UNSUPPORTED_DEVICE', `Provider ${providerName} not configured. Real devices require manufacturer/model/SDK confirmation.`, 400);
    const recs = provider.parse(payload);
    let created = 0;
    const rejected: { badge: string; reason: string }[] = [];
    for (const r of recs) {
      const at = new Date(r.at);
      const emp = await ctx.db.employee.findUnique({ where: { matricule: r.badge } });
      if (!emp) { rejected.push({ badge: r.badge, reason: 'UNKNOWN_BADGE' }); continue; }
      const deviceRef = `${provider.name}:${r.badge}:${at.toISOString()}:${r.direction}`;
      if (await ctx.db.attendanceEvent.findFirst({ where: { deviceRef } })) { rejected.push({ badge: r.badge, reason: 'DUPLICATE' }); continue; }
      const a = await ctx.db.scheduleAssignment.findFirst({ where: { employeeId: emp.id, status: { not: 'CANCELLED' }, startAt: { lte: new Date(at.getTime() + 4 * 3600000) }, endAt: { gte: new Date(at.getTime() - 4 * 3600000) } } });
      await ctx.db.attendanceEvent.create({ data: { employeeId: emp.id, assignmentId: a?.id ?? null, date: a?.date ?? d(localDate(at)), type: r.direction === 'IN' ? 'ARRIVAL' : 'DEPARTURE', actualTime: at, source: 'DEVICE', deviceRef, createdBy: `device:${provider.name}` } });
      created++;
    }
    await this.audit.log(ctx, 'DEVICE_IMPORT', 'attendanceEvent', null, null, { provider: provider.name, created, rejected: rejected.length });
    return { created, rejected };
  }

  // ── Anomaly detection ──
  async detect(ctx: Ctx, body: unknown) {
    const { from, to } = parse(Range, body);
    const now = new Date();
    const assigns = await ctx.db.scheduleAssignment.findMany({
      where: { date: { gte: d(from), lte: d(to) }, status: { not: 'CANCELLED' }, startAt: { lt: now } },
      include: { events: true, absences: { where: { status: { not: 'REJECTED' } } }, replacements: { where: { status: { not: 'REJECTED' } } }, employee: { select: { matricule: true, lastName: true } } },
    });
    const found: Prisma.ControlAnomalyCreateManyInput[] = [];
    const add = (type: string, date: Date, msg: string, employeeId?: string, assignmentId?: string, severity = 'WARNING', extra = '') =>
      found.push({ key: `${type}|${assignmentId ?? employeeId ?? ''}|${ymd(date)}${extra}`, type, date, employeeId, assignmentId, severity, message: msg });
    const staleDays = await getSetting(ctx.db, 'attendance.qualificationDelayDays', 3);
    const presume = await getSetting(ctx.db, 'attendance.presumePresent', true);
    for (const a of assigns) {
      const live = a.events.filter((e) => e.status !== 'SUPERSEDED' && e.status !== 'REJECTED');
      const who = `${a.employee.matricule} ${a.employee.lastName}`;
      // with presumed presence, a shift without any record is simply 'worked as planned'
      if (!live.length && !a.absences.length) { add('NO_CONTROL', a.date, `${who}: planned shift without any control record`, a.employeeId, a.id); continue; }
      const hasArr = live.some((e) => e.type === 'ARRIVAL' || e.type === 'LATE_ARRIVAL');
      const hasDep = live.some((e) => e.type === 'DEPARTURE' || (e.type === 'EVACUATION' && e.endTime));
      const absent = live.some((e) => e.type === 'ABSENCE_OBSERVED');
      if (!presume && hasArr && !hasDep && a.endAt < now) add('INCOMPLETE_CLOCKING', a.date, `${who}: arrival recorded without departure`, a.employeeId, a.id);
      if (!presume && !hasArr && hasDep) add('INCOMPLETE_CLOCKING', a.date, `${who}: departure recorded without arrival`, a.employeeId, a.id);
      if (absent && hasArr) add('TIME_INCONSISTENCY', a.date, `${who}: absence and arrival both recorded on the same shift`, a.employeeId, a.id, 'CRITICAL');
      const cmp = compare(a, a.events, a.replacements.length > 0);
      if (cmp.arrival && cmp.departure && cmp.departure < cmp.arrival) add('TIME_INCONSISTENCY', a.date, `${who}: departure before arrival`, a.employeeId, a.id, 'CRITICAL', '|order');
      const lateBefore = live.find((e) => e.type === 'LATE_ARRIVAL' && e.actualTime && e.actualTime <= a.startAt);
      if (lateBefore) add('TIME_INCONSISTENCY', a.date, `${who}: late arrival declared with a time before shift start`, a.employeeId, a.id, 'WARNING', '|late');
      for (const ev of live.filter((e) => e.type === 'EVACUATION' && !e.endTime)) add('EVACUATION_NO_END', a.date, `${who}: evacuation without end time`, a.employeeId, a.id, 'WARNING', `|${ev.id}`);
      for (const r of a.replacements) if (!r.actualStart || !r.actualEnd) add('REPLACEMENT_INCOMPLETE', a.date, `${who}: replacement without actual presence times`, r.replacementEmployeeId, a.id, 'WARNING', `|${r.id}`);
    }
    // replacement presence conflicting with the replacement's own shift → double assignment / time conflict
    const presences = await ctx.db.attendanceEvent.findMany({ where: { type: 'REPLACEMENT_PRESENCE', status: LIVE, date: { gte: d(from), lte: d(to) }, actualTime: { not: null }, endTime: { not: null } } });
    for (const p of presences) {
      const own = await ctx.db.scheduleAssignment.findFirst({ where: { employeeId: p.employeeId, status: { not: 'CANCELLED' }, startAt: { lt: p.endTime! }, endAt: { gt: p.actualTime! } } });
      if (own) add('DOUBLE_ASSIGNMENT', p.date, 'Replacement presence overlaps the replacement employee\'s own shift', p.employeeId, own.id, 'CRITICAL', `|${p.id}`);
    }
    const stale = await ctx.db.absence.findMany({ where: { status: 'OBSERVED', date: { gte: d(from), lte: d(to), lt: addDays(d(ymd(now)), -staleDays) } } });
    for (const ab of stale) add('ABSENCE_NOT_QUALIFIED', ab.date, `Observed absence not yet qualified by HR after ${staleDays} days (theoretical hours unchanged, no payroll effect until qualified)`, ab.employeeId, ab.assignmentId ?? undefined, 'INFO', `|${ab.id}`);

    const keys = new Set(found.map((f) => f.key));
    if (found.length) await ctx.db.controlAnomaly.createMany({ data: found, skipDuplicates: true });
    const autoResolved = await ctx.db.controlAnomaly.updateMany({ where: { date: { gte: d(from), lte: d(to) }, status: 'OPEN', key: { notIn: [...keys] } }, data: { status: 'RESOLVED', resolution: 'Auto-resolved: no longer detected', resolvedAt: new Date(), resolvedBy: 'system' } });
    await this.audit.log(ctx, 'DETECT_ANOMALIES', 'controlAnomaly', null, null, { from, to, detected: found.length, autoResolved: autoResolved.count });
    return { detected: found.length, autoResolved: autoResolved.count };
  }

  async resolveAnomaly(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ status: z.enum(['RESOLVED', 'IGNORED', 'OPEN']), resolution: z.string().min(2).max(1000) }), body);
    const a = await ctx.db.controlAnomaly.findUnique({ where: { id } });
    if (!a) throw notFound('Anomaly');
    await ctx.db.controlAnomaly.update({ where: { id }, data: { status: dto.status, resolution: dto.resolution, resolvedBy: ctx.user.name, resolvedAt: new Date() } });
    await this.audit.log(ctx, 'RESOLVE', 'controlAnomaly', id, { status: a.status }, dto);
    return { ok: true };
  }

  // ── Overtime calculation ──
  async calculateOvertime(ctx: Ctx, body: unknown) {
    const { from, to } = parse(Range, body);
    return calculateOvertime(ctx.db, from, to, async (n) => this.audit.log(ctx, 'CALCULATE_OVERTIME', 'overtime', null, null, { from, to, upserted: n }));
  }
}

/** Saturday (local calendar date) starting the week (Saturday → Friday, client rule) that contains the given YYYY-MM-DD. */
export function weekStartOf(date: string) {
  const x = d(date);
  return addDays(x, -((x.getUTCDay() + 1) % 7));
}

/** Weekly overtime split (client rule): beyond the weekly threshold, the first tier1 minutes at +25 %, the rest at +50 %. */
export function weeklyOvertimeSplit(actualMinutes: number, thresholdMinutes = 48 * 60, tier1Max = 8 * 60) {
  const excess = Math.max(0, actualMinutes - thresholdMinutes);
  const tier1 = Math.min(excess, tier1Max);
  return { excess, tier1, tier2: excess - tier1 };
}

/**
 * Overtime per employee and week (Saturday–Friday): worked time (presumed presence + recorded exceptions + replacements)
 * beyond overtime.weeklyThresholdHours (48 h). Hours worked on a public holiday (shift date) are kept apart in holidayMinutes and do not count toward the threshold. One record per employee-week (dedup W|employee|saturday); validated records are never overwritten.
 */
export async function calculateOvertime(db: TenantDb, from: string, to: string, onDone?: (n: number) => Promise<void>) {
  const threshold = (await getSetting(db, 'overtime.weeklyThresholdHours', 48)) * 60;
  const tier1Max = (await getSetting(db, 'overtime.tier1Hours', 8)) * 60;
  const minimum = await getSetting(db, 'overtime.minimumMinutes', 15);
  const presume = await getSetting(db, 'attendance.presumePresent', true);
  const wFrom = weekStartOf(from), wTo = addDays(weekStartOf(to), 6);
  const now = new Date();
  const assigns = await db.scheduleAssignment.findMany({ where: { date: { gte: wFrom, lte: wTo }, status: { not: 'CANCELLED' } }, include: { events: true } });
  const presences = await db.attendanceEvent.findMany({ where: { type: 'REPLACEMENT_PRESENCE', date: { gte: wFrom, lte: wTo }, actualTime: { not: null }, endTime: { not: null }, status: { notIn: ['SUPERSEDED', 'REJECTED'] } } });
  const hol = new Set((await db.publicHoliday.findMany({ where: { date: { gte: wFrom, lte: wTo } } })).map((h) => ymd(h.date)));
  const weeks = new Map<string, { employeeId: string; monday: Date; planned: number; actual: number; holiday: number; replacement: boolean; assignmentId?: string }>();
  const add = (g: { actual: number; holiday: number }, date: Date, minutes: number) => { if (hol.has(ymd(date))) g.holiday += minutes; else g.actual += minutes; };
  const get = (employeeId: string, date: Date) => {
    const monday = weekStartOf(ymd(date));
    const k = `${employeeId}|${ymd(monday)}`;
    if (!weeks.has(k)) weeks.set(k, { employeeId, monday, planned: 0, actual: 0, holiday: 0, replacement: false });
    return weeks.get(k)!;
  };
  for (const a of assigns) {
    const g = get(a.employeeId, a.date);
    g.planned += minutesBetween(a.startAt, a.endAt);
    g.assignmentId = g.assignmentId ?? a.id;
    const c = compare(a, a.events, false, 5, presume, now);
    if (c.arrival && c.departure && c.departure > c.arrival && !c.absent) add(g, a.date, minutesBetween(c.arrival, c.departure));
  }
  for (const e of presences) {
    const g = get(e.employeeId, e.date);
    add(g, e.date, minutesBetween(e.actualTime!, e.endTime!));
    g.replacement = true;
  }
  // records not yet submitted (legacy per-day, or weeks computed with another week start) are recomputed from scratch
  await db.overtime.deleteMany({ where: { date: { gte: wFrom, lte: wTo }, status: 'CALCULATED' } });
  let n = 0;
  for (const g of weeks.values()) {
    const dedupKey = `W|${g.employeeId}|${ymd(g.monday)}`;
    const existing = await db.overtime.findUnique({ where: { dedupKey } });
    if (existing && existing.status !== 'CALCULATED') continue; // never overwrite submitted / validated hours
    const { excess, tier1, tier2 } = weeklyOvertimeSplit(g.actual, threshold, tier1Max);
    if (excess < minimum && !g.holiday) { if (existing) await db.overtime.delete({ where: { dedupKey } }); continue; }
    const data = { employeeId: g.employeeId, date: g.monday, assignmentId: g.assignmentId ?? null, plannedMinutes: g.planned, actualMinutes: g.actual + g.holiday, excessMinutes: excess, tier1Minutes: tier1, tier2Minutes: tier2, dayMinutes: 0, nightMinutes: 0, restDayMinutes: 0, holidayMinutes: g.holiday, fromReplacement: g.replacement };
    if (existing) await db.overtime.update({ where: { dedupKey }, data });
    else await db.overtime.create({ data: { ...data, dedupKey } });
    n++;
  }
  if (onDone) await onDone(n);
  return { upserted: n };
}

@ApiTags('attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(private svc: AttendanceService) {}
  @Get('day') @Perm('attendance.view') day(@C() ctx: Ctx, @Query('date') date: string, @Query('siteId') siteId?: string, @Query('postId') postId?: string) { return this.svc.day(ctx, date, siteId, postId); }
  @Post('observations') @Perm('attendance.create') obs(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.observation(ctx, b); }
  @Post('events') @Perm('attendance.create') record(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.record(ctx, b); }
  @Post('validate') @Perm('attendance.create') validate(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.validate(ctx, b); }
  @Post('replacements') @Perm('attendance.create') replace(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.replace(ctx, b); }
  @Post('replacements/:id/times') @Perm('attendance.create') times(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.updateReplacement(ctx, id, b); }
  @Post('replacements/:id/cancel') @Perm('attendance.create') cancelRep(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.cancelReplacement(ctx, id); }
  @Post('shifts/:id/reset') @Perm('attendance.create') reset(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.reset(ctx, id); }
  @Post('device/:provider') @Perm('attendance.create') device(@C() ctx: Ctx, @Param('provider') p: string, @Body() b: unknown) { return this.svc.deviceImport(ctx, p, b); }
  @Post('anomalies/detect') @Perm('attendance.view') detect(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.detect(ctx, b); }
  @Post('anomalies/:id/resolve') @Perm('attendance.create', 'qualification.validate') resolve(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.resolveAnomaly(ctx, id, b); }
  @Post('overtime/calculate') @Perm('overtime.create', 'overtime.validate') ot(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.calculateOvertime(ctx, b); }
}
