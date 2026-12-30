import { Body, Controller, Get, Injectable, Param, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import PDFDocument from 'pdfkit';
import { C, can, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, daysBetweenInclusive, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { RESOURCE_MAP } from '../resources/registry';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { findCoveringContract, getSetting, nextSequence, notifyRoles } from './shared';
import { outstandingLoans } from './loans';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { leaveYears } from './leave-training';
import { averageGross } from './payroll-engine';

const Renew = z.object({ startDate: zDate.optional(), endDate: zDate.nullable().optional(), baseSalary: z.coerce.number().min(0).optional(), contractTypeId: z.string().uuid().optional(), notes: z.string().optional() });
const Amend = z.object({ effectiveDate: zDate, description: z.string().min(2), newSalary: z.coerce.number().min(0).optional(), newEndDate: zDate.optional(), newJobTitle: z.string().optional() });
const Terminate = z.object({ endDate: zDate, reason: z.string().min(2) });
const Departure = z.object({ employeeId: z.string().uuid(), reason: z.enum(['RESIGNATION', 'DISMISSAL', 'CDD_END', 'RETIREMENT', 'MUTUAL', 'DEATH', 'OTHER']), noticeDate: zDate.optional(), exitDate: zDate, notes: z.string().optional(),
  noticeDays: z.coerce.number().min(0).max(365).optional(), noticeRetainedDays: z.coerce.number().min(0).max(365).optional(), retirementAmount: z.coerce.number().min(0).optional(), otherAmount: z.coerce.number().min(0).optional() });

const Probation = z.object({ action: z.enum(['RENEW', 'CONFIRM']), until: zDate.optional(), comment: z.string().max(1000).optional() });

/** Probation periods still to be decided (renewed or confirmed) ending within `days`, or ended less than 30 days ago. */
export function probationDue(db: TenantDb, days: number, employee: Prisma.EmployeeWhereInput = {}) {
  const today = d(new Date());
  const window = { gte: addDays(today, -30), lte: addDays(today, days) };
  return db.contract.findMany({
    where: { status: 'ACTIVE', employee, OR: [{ probationStatus: null, probationEndDate: window }, { probationStatus: 'RENEWED', probationRenewedUntil: window }] },
    include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, contractType: { select: { code: true } } }, orderBy: { probationEndDate: 'asc' },
  });
}

/** Dismissal indemnity (client rule): average monthly gross × (rate1 per year for the first 5 years, rate2 for the next 5, rate3 beyond), capped at capMonths × average. */
export function severanceIndemnity(avgGross: number, years: number, rates: [number, number, number] = [0.2, 0.3, 0.4], capMonths = 12) {
  const y = Math.max(0, years);
  const months = rates[0] * Math.min(y, 5) + rates[1] * Math.min(Math.max(y - 5, 0), 5) + rates[2] * Math.max(y - 10, 0);
  return round2(Math.min(avgGross * months, avgGross * capMonths));
}

@Injectable()
export class ContractsService {
  constructor(private audit: AuditService) {
    // Hooks for the generic "contracts" resource: business validation lives server-side.
    const def = RESOURCE_MAP.get('contracts')!;
    def.hooks = {
      beforeCreate: async (ctx, data) => {
        const type = await ctx.db.contractType.findUnique({ where: { id: data.contractTypeId as string } });
        if (!type) throw new DomainError('INVALID_REFERENCE', 'Unknown contract type', 400);
        if (type.requiresEndDate && !data.endDate) throw new DomainError('END_DATE_REQUIRED', `Contract type ${type.code} requires an end date`, 400);
        const emp = await ctx.db.employee.findFirst({ where: { id: data.employeeId as string, ...employeeScope(ctx.user) } });
        if (!emp) throw notFound('Employee');
        if (emp.status === 'EXITED') throw new DomainError('EMPLOYEE_EXITED', 'Cannot create a contract for an exited employee', 409);
        if (!data.probationEndDate && type.defaultProbationDays > 0) data.probationEndDate = addDays(data.startDate as Date, type.defaultProbationDays - 1);
        data.reference = await this.nextReference(ctx);
        return data;
      },
      afterWrite: async (ctx, row, old) => {
        const today = d(new Date());
        if (row.status === 'ACTIVE' && (row.startDate as Date) <= today && (!row.endDate || (row.endDate as Date) >= today)) {
          await ctx.db.employee.update({ where: { id: row.employeeId as string }, data: { baseSalary: row.baseSalary as never } });
        }
        await ctx.db.employeeHistory.create({ data: { employeeId: row.employeeId as string, kind: old ? 'UPDATE' : 'UPDATE', effectiveDate: row.startDate as Date, newValues: { contract: row.reference as string, status: row.status as string }, reason: old ? 'Contract updated' : 'Contract created', createdBy: ctx.user.name } });
      },
    };
  }

  async nextReference(ctx: Ctx) {
    const n = await nextSequence(ctx.db, 'contract');
    return `CTR-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`;
  }

  async alerts(ctx: Ctx, days: number) {
    const today = d(new Date());
    const limit = addDays(today, days);
    const sc = employeeScope(ctx.user);
    const [expiring, probation, noContract] = await Promise.all([
      ctx.db.contract.findMany({ where: { status: 'ACTIVE', endDate: { gte: today, lte: limit }, employee: sc }, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, contractType: { select: { code: true } } }, orderBy: { endDate: 'asc' } }),
      probationDue(ctx.db, days, sc),
      this.withoutValidContract(ctx, ymd(today), ymd(today)),
    ]);
    return serialize({ expiring, probation, noContract }, DATE_ONLY);
  }

  /** Active employees without any valid contract overlapping [from,to] (payroll would block them). */
  async withoutValidContract(ctx: Ctx, from: string, to: string) {
    const start = d(from), end = d(to);
    const rows = await ctx.db.employee.findMany({
      where: {
        deletedAt: null, hireDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }], ...employeeScope(ctx.user),
        contracts: { none: { status: { in: ['ACTIVE', 'ENDED', 'TERMINATED'] }, startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }] } },
      },
      select: { id: true, matricule: true, lastName: true, firstName: true, status: true, hireDate: true },
      orderBy: { matricule: 'asc' },
    });
    return serialize(rows, DATE_ONLY);
  }

  async renew(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Renew, body);
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!c) throw notFound('Contract');
    if (!c.endDate) throw new DomainError('NOT_RENEWABLE', 'Open-ended contracts are not renewed; use an amendment', 409);
    const start = dto.startDate ? d(dto.startDate) : addDays(c.endDate, 1);
    const result = await ctx.db.$transaction(async (tx) => {
      await tx.contract.update({ where: { id }, data: { status: 'ENDED' } });
      const n = await nextSequence(tx, 'contract');
      return tx.contract.create({
        data: {
          reference: `CTR-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`, employeeId: c.employeeId, contractTypeId: dto.contractTypeId ?? c.contractTypeId,
          startDate: start, endDate: dto.endDate ? d(dto.endDate) : null, baseSalary: dto.baseSalary ?? c.baseSalary, weeklyHours: c.weeklyHours, jobTitle: c.jobTitle,
          status: 'ACTIVE', renewalOfId: c.id, notes: dto.notes,
        },
      });
    });
    await ctx.db.employeeHistory.create({ data: { employeeId: c.employeeId, kind: 'UPDATE', effectiveDate: start, oldValues: { contract: c.reference }, newValues: { contract: result.reference, renewal: true }, createdBy: ctx.user.name } });
    await this.audit.log(ctx, 'RENEW', 'contract', id, { reference: c.reference }, { reference: result.reference });
    return serialize(result, DATE_ONLY);
  }

  async amend(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Amend, body);
    if (dto.newSalary !== undefined && !can(ctx.user, 'salary.view')) throw new DomainError('FORBIDDEN', 'Remuneration requires salary.view', 403);
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!c) throw notFound('Contract');
    const a = await ctx.db.$transaction(async (tx) => {
      const am = await tx.contractAmendment.create({ data: { contractId: id, effectiveDate: d(dto.effectiveDate), description: dto.description, newSalary: dto.newSalary, newEndDate: dto.newEndDate ? d(dto.newEndDate) : undefined, newJobTitle: dto.newJobTitle, createdBy: ctx.user.name } });
      const upd: Record<string, unknown> = {};
      if (dto.newEndDate) upd.endDate = d(dto.newEndDate);
      if (dto.newJobTitle) upd.jobTitle = dto.newJobTitle;
      if (Object.keys(upd).length) await tx.contract.update({ where: { id }, data: upd });
      if (dto.newSalary !== undefined) {
        await tx.employee.update({ where: { id: c.employeeId }, data: { baseSalary: dto.newSalary } });
        await tx.employeeHistory.create({ data: { employeeId: c.employeeId, kind: 'SALARY_CHANGE', effectiveDate: d(dto.effectiveDate), oldValues: { baseSalary: c.baseSalary.toString() }, newValues: { baseSalary: dto.newSalary }, reason: dto.description, createdBy: ctx.user.name } });
      }
      return am;
    });
    await this.audit.log(ctx, 'AMEND', 'contract', id, null, dto);
    return serialize(a, DATE_ONLY);
  }

  async terminate(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Terminate, body);
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!c) throw notFound('Contract');
    if (d(dto.endDate) < c.startDate) throw new DomainError('CONSTRAINT_VIOLATION', 'End date before start date', 400);
    const u = await ctx.db.contract.update({ where: { id }, data: { status: 'TERMINATED', endDate: d(dto.endDate), notes: [c.notes, dto.reason].filter(Boolean).join('\n') } });
    await this.audit.log(ctx, 'TERMINATE', 'contract', id, { status: c.status, endDate: c.endDate }, { status: 'TERMINATED', endDate: dto.endDate }, dto.reason);
    return serialize(u, DATE_ONLY);
  }

  /** Probation decision: renew it once until a later date, or confirm the hire. */
  async probation(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Probation, body);
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!c) throw notFound('Contract');
    if (!c.probationEndDate) throw new DomainError('NO_PROBATION', 'This contract has no probation period', 409);
    if (c.probationStatus === 'CONFIRMED') throw new DomainError('INVALID_STATE', 'Probation already confirmed', 409);
    let data: Prisma.ContractUpdateInput;
    if (dto.action === 'RENEW') {
      if (c.probationStatus === 'RENEWED') throw new DomainError('ALREADY_RENEWED', 'The probation period has already been renewed once', 409);
      if (!dto.until || d(dto.until) <= c.probationEndDate) throw new DomainError('VALIDATION_FAILED', 'The renewal must end after the current probation end date', 400);
      data = { probationStatus: 'RENEWED', probationRenewedUntil: d(dto.until) };
    } else data = { probationStatus: 'CONFIRMED' };
    const u = await ctx.db.contract.update({ where: { id }, data });
    await this.audit.log(ctx, dto.action === 'RENEW' ? 'PROBATION_RENEW' : 'PROBATION_CONFIRM', 'contract', id, { probationStatus: c.probationStatus, probationRenewedUntil: c.probationRenewedUntil }, dto, dto.comment);
    return serialize(u, DATE_ONLY);
  }

  /** Letter to the employee: probation renewal (kind=renewal) or confirmation of the hire (kind=confirmation). */
  async probationLetter(ctx: Ctx, id: string, kind: string, res: Response) {
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { employee: { include: { company: true } } } });
    if (!c) throw notFound('Contract');
    const renewal = kind !== 'confirmation';
    if (renewal ? c.probationStatus !== 'RENEWED' : c.probationStatus !== 'CONFIRMED') throw new DomainError('INVALID_STATE', renewal ? 'Renew the probation period first' : 'Confirm the probation period first', 409);
    const e = c.employee, fr = (x: Date) => x.toLocaleDateString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: 'long', year: 'numeric' });
    const doc = new PDFDocument({ size: 'A4', margin: 60 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${renewal ? 'renouvellement' : 'confirmation'}-periode-essai-${e.matricule}.pdf"`);
    doc.pipe(res);
    doc.fontSize(12).fillColor('#142B4A').text(e.company.name).fontSize(9).fillColor('#555').text(e.company.address ?? '');
    doc.moveDown(2).fontSize(11).fillColor('#000').text(`${e.lastName.toUpperCase()} ${e.firstName}`, { align: 'right' }).text(`Matricule ${e.matricule}`, { align: 'right' });
    doc.moveDown().text(`Djibouti, le ${fr(new Date())}`, { align: 'right' }).moveDown(2);
    doc.font('Helvetica-Bold').text(`Objet : ${renewal ? 'Renouvellement de votre période d’essai' : 'Confirmation de votre embauche à l’issue de la période d’essai'}`).font('Helvetica').moveDown();
    doc.text(`${e.gender === 'F' ? 'Madame' : e.gender === 'M' ? 'Monsieur' : 'Madame, Monsieur'},`).moveDown();
    if (renewal) {
      doc.text(`Votre contrat de travail n° ${c.reference}, qui a pris effet le ${fr(c.startDate)}, prévoit une période d’essai prenant fin le ${fr(c.probationEndDate!)}.`, { align: 'justify' }).moveDown(0.5);
      doc.text(`Nous vous informons que nous avons décidé de renouveler cette période d’essai jusqu’au ${fr(c.probationRenewedUntil!)} inclus, conformément aux dispositions légales et contractuelles applicables.`, { align: 'justify' }).moveDown(0.5);
      doc.text('Nous vous remercions de bien vouloir nous retourner un exemplaire de ce courrier, daté et signé, précédé de la mention « Lu et approuvé, bon pour accord ».', { align: 'justify' });
    } else {
      doc.text(`Nous avons le plaisir de vous informer que votre période d’essai, arrivée à son terme le ${fr(c.probationRenewedUntil ?? c.probationEndDate!)}, est concluante.`, { align: 'justify' }).moveDown(0.5);
      doc.text(`Votre contrat de travail n° ${c.reference} se poursuit donc dans les conditions prévues.`, { align: 'justify' });
    }
    doc.moveDown().text('Nous vous prions d’agréer l’expression de nos salutations distinguées.').moveDown(3);
    doc.text('Pour l’Employeur', 70, doc.y, { continued: !!renewal }); if (renewal) doc.text('Le Salarié', { align: 'right' });
    doc.fontSize(8).fillColor('#999').text('Courrier généré automatiquement — à vérifier avant signature.', 60, 770, { align: 'center' });
    doc.end();
    await this.audit.log(ctx, 'PRINT', 'contract', id, null, { letter: renewal ? 'PROBATION_RENEWAL' : 'PROBATION_CONFIRMATION' });
  }

  async pdf(ctx: Ctx, id: string, res: Response) {
    const c = await ctx.db.contract.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { employee: { include: { company: true, establishment: true, position: true } }, contractType: true, amendments: true } });
    if (!c) throw notFound('Contract');
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${c.reference}.pdf"`);
    doc.pipe(res);
    const e = c.employee;
    doc.fontSize(9).fillColor('#888').text('Super Gestion - HR', { align: 'right' });
    doc.moveDown().fillColor('#142B4A').fontSize(18).text(`CONTRAT DE TRAVAIL – ${c.contractType.name}`, { align: 'center' });
    doc.fontSize(10).fillColor('#333').text(`Référence : ${c.reference}`, { align: 'center' }).moveDown(2);
    doc.fontSize(11).fillColor('#000').text('ENTRE LES SOUSSIGNÉS', { underline: true }).moveDown(0.5);
    doc.text(`${e.company.name}${e.company.legalForm ? ' (' + e.company.legalForm + ')' : ''}, ${e.company.address ?? ''}, ci-après « l'Employeur »,`);
    doc.moveDown(0.5).text(`ET ${e.lastName.toUpperCase()} ${e.firstName}, matricule ${e.matricule}, ci-après « le Salarié ».`).moveDown();
    const lines = [
      ['Établissement', e.establishment.name], ['Poste', c.jobTitle ?? e.position?.title ?? '—'], ['Date de début', ymd(c.startDate)], ['Date de fin', c.endDate ? ymd(c.endDate) : 'Indéterminée'],
      ['Fin de période d\'essai', c.probationEndDate ? ymd(c.probationEndDate) : '—'], ['Durée hebdomadaire', `${c.weeklyHours} h`],
      ['Rémunération mensuelle brute', can(ctx.user, 'salary.view') ? `${num(c.baseSalary).toLocaleString('fr-FR')} ${e.company.currency}` : '***'],
    ];
    lines.forEach(([k, v]) => doc.font('Helvetica-Bold').text(`${k} : `, { continued: true }).font('Helvetica').text(String(v)));
    if (c.amendments.length) {
      doc.moveDown().font('Helvetica-Bold').text('Avenants');
      c.amendments.forEach((a) => doc.font('Helvetica').text(`• ${ymd(a.effectiveDate)} — ${a.description}`));
    }
    doc.moveDown(3).text('Fait à Djibouti, en deux exemplaires.', { align: 'left' }).moveDown(2);
    doc.text("L'Employeur", 70, doc.y, { continued: true }).text('Le Salarié', { align: 'right' });
    doc.moveDown(4).fontSize(8).fillColor('#999').text('Modèle de contrat généré automatiquement — à valider par le service juridique avant signature.', 50, 760, { align: 'center' });
    doc.end();
    await this.audit.log(ctx, 'PRINT', 'contract', id);
  }

  // ── Departures / final settlement ──
  async calculateDeparture(ctx: Ctx, body: unknown) {
    const dto = parse(Departure, body);
    const emp = await ctx.db.employee.findFirst({ where: { id: dto.employeeId, ...employeeScope(ctx.user) } });
    if (!emp) throw notFound('Employee');
    if (emp.status === 'EXITED') throw new DomainError('EMPLOYEE_EXITED', 'Employee already exited', 409);
    const exit = d(dto.exitDate);
    const contract = await findCoveringContract(ctx.db, emp.id, exit, exit);
    const monthly = num(contract?.baseSalary ?? emp.baseSalary);
    const seniority = round2(daysBetweenInclusive(emp.seniorityDate ?? emp.hireDate, exit) / 365.25);
    const asOf = exit;
    const param = async (code: string, fb: number) => {
      const p = await ctx.db.payrollParameter.findFirst({ where: { code, effectiveFrom: { lte: asOf } }, orderBy: { effectiveFrom: 'desc' } });
      return p ? num(p.value) : fb;
    };
    const eligible = await getSetting<string[]>(ctx.db, 'departure.indemnityReasons', ['DISMISSAL']);
    const minYears = await param('INDEMNITY_MIN_YEARS', 1);
    const daysPerMonth = await param('DAYS_PER_MONTH', 30);
    // client rules: leave balance and dismissal indemnity on the average gross of the last 12 months (base salary without payslip history)
    const avg = (await averageGross(ctx.db, emp.id, addDays(exit, 1))) ?? monthly;
    const rates: [number, number, number] = [await param('SEVERANCE_RATE_1', 0.2), await param('SEVERANCE_RATE_2', 0.3), await param('SEVERANCE_RATE_3', 0.4)];
    const capMonths = await param('SEVERANCE_CAP_MONTHS', 12);
    const indemnity = eligible.includes(dto.reason) && seniority >= minYears ? severanceIndemnity(avg, seniority, rates, capMonths) : 0;
    // paid-leave rights still usable at exit: current year + N-1 + N-2 carry-over
    const ca = await ctx.db.leaveType.findUnique({ where: { code: 'CA' } });
    const remainingLeave = ca ? (await leaveYears(ctx.db, emp.id, ca.id, exit.getUTCFullYear())).available : 0;
    const leaveComp = round2((Math.max(0, remainingLeave) * avg) / daysPerMonth);
    // notice not worked (paid) / not given (deducted): fixed daily salary = (base + fixed bonuses) / days per month
    const fixedEls = await ctx.db.employeeFixedElement.findMany({ where: { employeeId: emp.id, startDate: { lte: exit }, OR: [{ endDate: null }, { endDate: { gte: exit } }] } });
    const tpl = emp.payrollTemplateId ? await ctx.db.payrollTemplateLine.findMany({ where: { templateId: emp.payrollTemplateId, amount: { not: null } } }) : [];
    const fixedRubrics = new Set((await ctx.db.payrollRubric.findMany({ where: { kind: 'EARNING', nature: 'FIXED' }, select: { code: true } })).map((x) => x.code));
    const own = new Set(fixedEls.map((x) => x.rubricCode));
    const fixedBonuses = [...fixedEls.filter((x) => fixedRubrics.has(x.rubricCode)), ...tpl.filter((x) => fixedRubrics.has(x.rubricCode) && !own.has(x.rubricCode))].reduce((t, x) => t + num(x.amount), 0);
    const dailyFixed = (monthly + fixedBonuses) / daysPerMonth;
    const noticeAmount = round2(dailyFixed * (dto.noticeDays ?? 0));
    const noticeRetainedAmount = round2(dailyFixed * (dto.noticeRetainedDays ?? 0));
    const retirementAmount = round2(dto.retirementAmount ?? 0), otherAmount = round2(dto.otherAmount ?? 0);
    // loans / advances / garnishments: the whole outstanding balance is deducted on the exit-month payslip (final settlement)
    const loanBalance = await outstandingLoans(ctx.db, emp.id);
    const detail = { loanBalance, loanRecovery: 'Reprise totale sur le bulletin du mois de sortie', monthlySalary: monthly, averageGross12m: avg, dailyFixedSalary: round2(dailyFixed), seniorityYears: seniority, severanceRates: rates, severanceCapMonths: capMonths, minYears, eligibleReasons: eligible, remainingLeaveDays: remainingLeave, contract: contract?.reference ?? null, payslip: 'Indemnités intégrées au bulletin du mois de sortie (exonérées d’ITS jusqu’au plafond EXIT_TAX_EXEMPTION)' };
    const dep = await ctx.db.departure.create({
      data: { employeeId: emp.id, reason: dto.reason, noticeDate: dto.noticeDate ? d(dto.noticeDate) : null, exitDate: exit, seniorityYears: seniority, indemnityAmount: indemnity, leaveCompensation: leaveComp, noticeDays: dto.noticeDays ?? null, noticeAmount, noticeRetainedDays: dto.noticeRetainedDays ?? null, noticeRetainedAmount, retirementAmount, otherAmount,
        finalSettlement: round2(indemnity + leaveComp + noticeAmount - noticeRetainedAmount + retirementAmount + otherAmount), calculationDetail: detail, notes: dto.notes },
    });
    await this.audit.log(ctx, 'CREATE', 'departure', dep.id, null, { employeeId: emp.id, reason: dto.reason, exitDate: dto.exitDate });
    return serialize(dep, DATE_ONLY);
  }

  async validateDeparture(ctx: Ctx, id: string) {
    const dep = await ctx.db.departure.findFirst({ where: { id, employee: employeeScope(ctx.user) } });
    if (!dep) throw notFound('Departure');
    if (dep.status !== 'DRAFT') throw new DomainError('INVALID_STATE', 'Departure already validated', 409);
    await ctx.db.$transaction(async (tx) => {
      await tx.departure.update({ where: { id }, data: { status: 'VALIDATED', accessDeactivated: true, validatedBy: ctx.user.name } });
      const emp = await tx.employee.update({ where: { id: dep.employeeId }, data: { status: 'EXITED', exitDate: dep.exitDate, archived: true } });
      await tx.contract.updateMany({ where: { employeeId: dep.employeeId, status: 'ACTIVE' }, data: { status: 'ENDED' } });
      await tx.contract.updateMany({ where: { employeeId: dep.employeeId, status: 'ENDED', OR: [{ endDate: null }, { endDate: { gt: dep.exitDate } }] }, data: { endDate: dep.exitDate } });
      await tx.user.updateMany({ where: { employeeId: dep.employeeId }, data: { active: false } });
      await tx.scheduleAssignment.updateMany({ where: { employeeId: dep.employeeId, date: { gt: dep.exitDate }, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED' } });
      await tx.employeeHistory.create({ data: { employeeId: dep.employeeId, kind: 'EXIT', effectiveDate: dep.exitDate, newValues: { reason: dep.reason, departureId: id }, createdBy: ctx.user.name } });
      await tx.document.updateMany({ where: { employeeId: emp.id }, data: { archived: true } });
    });
    await notifyRoles(ctx.db, ['PAYROLL_MANAGER'], 'Départ validé', `Solde de tout compte à intégrer (départ ${id.slice(0, 8)})`, `/hr/departures`);
    await this.audit.log(ctx, 'VALIDATE', 'departure', id, { status: 'DRAFT' }, { status: 'VALIDATED', accessDeactivated: true });
    return { ok: true };
  }

  async certificatePdf(ctx: Ctx, employeeId: string, kind: string, res: Response) {
    const e = await ctx.db.employee.findFirst({ where: { id: employeeId, ...employeeScope(ctx.user) }, include: { company: true, position: true } });
    if (!e) throw notFound('Employee');
    const doc = new PDFDocument({ size: 'A4', margin: 60 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="attestation-${e.matricule}.pdf"`);
    doc.pipe(res);
    doc.fontSize(16).fillColor('#142B4A').text(e.company.name, { align: 'left' }).fontSize(9).fillColor('#666').text(e.company.address ?? '').moveDown(3);
    const title = kind === 'exit' ? 'CERTIFICAT DE TRAVAIL' : 'ATTESTATION DE TRAVAIL';
    doc.fontSize(18).fillColor('#000').text(title, { align: 'center' }).moveDown(2).fontSize(11);
    const end = e.exitDate ? ` jusqu'au ${ymd(e.exitDate)}` : ' à ce jour';
    doc.text(`Nous soussignés, ${e.company.name}, attestons que M./Mme ${e.lastName.toUpperCase()} ${e.firstName}, matricule ${e.matricule}, est employé(e) au sein de notre société en qualité de ${e.position?.title ?? '—'} depuis le ${ymd(e.hireDate)}${end}.`, { align: 'justify', lineGap: 4 });
    doc.moveDown().text('Cette attestation est délivrée à l\'intéressé(e) pour servir et valoir ce que de droit.');
    doc.moveDown(3).text(`Fait à Djibouti, le ${ymd(new Date())}`, { align: 'right' }).moveDown(1).text('La Direction des Ressources Humaines', { align: 'right' });
    doc.end();
    await this.audit.log(ctx, 'ISSUE_CERTIFICATE', 'employee', employeeId, null, { kind });
  }
}

@ApiTags('contracts')
@Controller()
export class ContractsController {
  constructor(private svc: ContractsService) {}

  @Get('contracts/alerts') @Perm('contracts.view')
  alerts(@C() ctx: Ctx, @Query('days') days?: string) { return this.svc.alerts(ctx, parseInt(days || '30', 10)); }

  @Get('contracts/without-valid') @Perm('contracts.view')
  without(@C() ctx: Ctx, @Query('from') from: string, @Query('to') to: string) { return this.svc.withoutValidContract(ctx, from, to); }

  @Post('contracts/:id/renew') @Perm('contracts.create')
  renew(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.renew(ctx, id, b); }

  @Post('contracts/:id/amend') @Perm('contracts.update')
  amend(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.amend(ctx, id, b); }

  @Post('contracts/:id/terminate') @Perm('contracts.update')
  terminate(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.terminate(ctx, id, b); }

  @Post('contracts/:id/probation') @Perm('contracts.update')
  probation(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.probation(ctx, id, b); }

  @Get('contracts/:id/probation-letter') @Perm('contracts.view')
  probationLetter(@C() ctx: Ctx, @Param('id') id: string, @Query('kind') kind: string, @Res() res: Response) { return this.svc.probationLetter(ctx, id, kind, res); }

  @Get('contracts/:id/pdf') @Perm('contracts.view')
  pdf(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.pdf(ctx, id, res); }

  @Get('departures') @Perm('departures.view')
  async departures(@C() ctx: Ctx) {
    const rows = await ctx.db.departure.findMany({ where: { employee: employeeScope(ctx.user) }, orderBy: { createdAt: 'desc' }, include: { employee: { select: { matricule: true, lastName: true, firstName: true } } } });
    if (!can(ctx.user, 'salary.view')) rows.forEach((r) => { const x = r as Record<string, unknown>; x.indemnityAmount = x.leaveCompensation = x.finalSettlement = x.calculationDetail = x.noticeAmount = x.noticeRetainedAmount = x.retirementAmount = x.otherAmount = undefined; });
    return serialize(rows, DATE_ONLY);
  }

  @Post('departures') @Perm('departures.create')
  createDeparture(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.calculateDeparture(ctx, b); }

  @Post('departures/:id/validate') @Perm('departures.validate')
  validateDeparture(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.validateDeparture(ctx, id); }

  @Get('employees/:id/certificate') @Perm('hradmin.view')
  certificate(@C() ctx: Ctx, @Param('id') id: string, @Query('kind') kind: string, @Res() res: Response) { return this.svc.certificatePdf(ctx, id, kind, res); }
}
