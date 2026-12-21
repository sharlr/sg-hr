import { Body, Controller, Get, Injectable, Param, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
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
import { leaveYears } from './leave-training';

const Renew = z.object({ startDate: zDate.optional(), endDate: zDate.nullable().optional(), baseSalary: z.coerce.number().min(0).optional(), contractTypeId: z.string().uuid().optional(), notes: z.string().optional() });
const Amend = z.object({ effectiveDate: zDate, description: z.string().min(2), newSalary: z.coerce.number().min(0).optional(), newEndDate: zDate.optional(), newJobTitle: z.string().optional() });
const Terminate = z.object({ endDate: zDate, reason: z.string().min(2) });
const Departure = z.object({ employeeId: z.string().uuid(), reason: z.enum(['RESIGNATION', 'DISMISSAL', 'CDD_END', 'RETIREMENT', 'MUTUAL', 'DEATH', 'OTHER']), noticeDate: zDate.optional(), exitDate: zDate, notes: z.string().optional() });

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
      ctx.db.contract.findMany({ where: { status: 'ACTIVE', probationEndDate: { gte: today, lte: limit }, employee: sc }, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, contractType: { select: { code: true } } }, orderBy: { probationEndDate: 'asc' } }),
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
    const eligible = await getSetting<string[]>(ctx.db, 'departure.indemnityReasons', ['DISMISSAL', 'RETIREMENT', 'MUTUAL']);
    const daysPerYear = await param('INDEMNITY_DAYS_PER_YEAR', 0);
    const minYears = await param('INDEMNITY_MIN_YEARS', 1);
    const daysPerMonth = await param('DAYS_PER_MONTH', 30);
    const daily = monthly / daysPerMonth;
    const indemnity = eligible.includes(dto.reason) && seniority >= minYears ? round2(daily * daysPerYear * seniority) : 0;
    // paid-leave rights still usable at exit: current year + N-1 + N-2 carry-over
    const ca = await ctx.db.leaveType.findUnique({ where: { code: 'CA' } });
    const remainingLeave = ca ? (await leaveYears(ctx.db, emp.id, ca.id, exit.getUTCFullYear())).available : 0;
    const leaveComp = round2(Math.max(0, remainingLeave) * daily);
    // loans / advances / garnishments: the whole outstanding balance is deducted on the exit-month payslip (final settlement)
    const loanBalance = await outstandingLoans(ctx.db, emp.id);
    const detail = { loanBalance, loanRecovery: 'Reprise totale sur le bulletin du mois de sortie', monthlySalary: monthly, dailySalary: round2(daily), seniorityYears: seniority, indemnityDaysPerYear: daysPerYear, minYears, eligibleReasons: eligible, remainingLeaveDays: remainingLeave, contract: contract?.reference ?? null, rulesStatus: 'Parameters to be validated by a Djibouti labour-law specialist' };
    const dep = await ctx.db.departure.create({
      data: { employeeId: emp.id, reason: dto.reason, noticeDate: dto.noticeDate ? d(dto.noticeDate) : null, exitDate: exit, seniorityYears: seniority, indemnityAmount: indemnity, leaveCompensation: leaveComp, finalSettlement: round2(indemnity + leaveComp), calculationDetail: detail, notes: dto.notes },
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

  @Get('contracts/:id/pdf') @Perm('contracts.view')
  pdf(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.pdf(ctx, id, res); }

  @Get('departures') @Perm('departures.view')
  async departures(@C() ctx: Ctx) {
    const rows = await ctx.db.departure.findMany({ where: { employee: employeeScope(ctx.user) }, orderBy: { createdAt: 'desc' }, include: { employee: { select: { matricule: true, lastName: true, firstName: true } } } });
    if (!can(ctx.user, 'salary.view')) rows.forEach((r) => { const x = r as Record<string, unknown>; x.indemnityAmount = x.leaveCompensation = x.finalSettlement = x.calculationDetail = undefined; });
    return serialize(rows, DATE_ONLY);
  }

  @Post('departures') @Perm('departures.create')
  createDeparture(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.calculateDeparture(ctx, b); }

  @Post('departures/:id/validate') @Perm('departures.validate')
  validateDeparture(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.validateDeparture(ctx, id); }

  @Get('employees/:id/certificate') @Perm('hradmin.view')
  certificate(@C() ctx: Ctx, @Param('id') id: string, @Query('kind') kind: string, @Res() res: Response) { return this.svc.certificatePdf(ctx, id, kind, res); }
}
