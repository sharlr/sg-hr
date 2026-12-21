import { Body, Controller, Get, Injectable, Param, Post, Put, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm } from '../common/context';
import { parse } from '../common/validation';
import { DomainError, forbidden, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { JobsService } from '../jobs/jobs.service';
import { getSetting, notifyRoles } from './shared';
import { transmitToPayroll } from './qualification';
import { carryOverVariables } from './payroll-engine';
import { recordLoanRepayments, undoLoanRepayments } from './loans';

const NewPeriod = z.object({ code: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), companyId: z.string().uuid().nullable().optional() });
const PAYMENT_LABELS: Record<string, string> = { TRANSFER: 'Virement', CASH: 'Espèces', CHECK: 'Chèque', MOBILE: 'Paiement mobile' };
const ManualVar = z.object({ employeeId: z.string().uuid(), rubricCode: z.string().min(1), quantity: z.coerce.number().nullable().optional(), amount: z.coerce.number().nullable().optional(), source: z.enum(['MANUAL', 'ADJUSTMENT', 'ARREAR']).default('MANUAL'), forPeriodCode: z.string().regex(/^\d{4}-\d{2}$/).optional() });

@Injectable()
export class PayrollService {
  constructor(private audit: AuditService, private jobs: JobsService) {}

  private salary(ctx: Ctx) {
    if (!can(ctx.user, 'salary.view')) throw forbidden('Payroll amounts require salary.view');
  }

  async period(ctx: Ctx, id: string) {
    const p = await ctx.db.payrollPeriod.findUnique({ where: { id } });
    if (!p) throw notFound('Payroll period');
    return p;
  }

  async assertEditable(ctx: Ctx, periodId: string) {
    const p = await this.period(ctx, periodId);
    if (p.status === 'CLOSED') throw new DomainError('PAYROLL_PERIOD_LOCKED', 'The payroll period is closed. An authorised, audited reopen is required.', 423);
    if (p.status === 'APPROVED') throw new DomainError('INVALID_STATE', 'Period approved: changes require the approval to be withdrawn (reopen)', 409);
    return p;
  }

  async periods(ctx: Ctx) {
    const rows = await ctx.db.payrollPeriod.findMany({ orderBy: { startDate: 'desc' }, include: { _count: { select: { payslips: true, variables: true, anomalies: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } } } } } });
    return serialize(rows, DATE_ONLY);
  }

  async createPeriod(ctx: Ctx, body: unknown) {
    const dto = parse(NewPeriod, body);
    const [y, m] = dto.code.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1)), end = new Date(Date.UTC(y, m, 0));
    const p = await ctx.db.payrollPeriod.create({ data: { code: dto.code, companyId: dto.companyId ?? null, startDate: start, endDate: end } });
    await carryOverVariables(ctx.db, p.id);
    await this.audit.log(ctx, 'CREATE', 'payrollPeriod', p.id, null, dto);
    return serialize(p, DATE_ONLY);
  }

  async summary(ctx: Ctx, id: string) {
    const p = await this.period(ctx, id);
    const steps = await getSetting<string[]>(ctx.db, 'payroll.approvalSteps', ['PAYROLL_REVIEW', 'HR_REVIEW', 'FINAL_APPROVAL']);
    const [events, anomalies, runs, varStats, slipAgg] = await Promise.all([
      ctx.db.payrollPeriodEvent.findMany({ where: { periodId: id }, orderBy: { at: 'asc' } }),
      ctx.db.payrollAnomaly.groupBy({ by: ['type', 'severity', 'status'], where: { periodId: id }, _count: true }),
      ctx.db.payrollRun.findMany({ where: { periodId: id }, orderBy: { startedAt: 'desc' }, take: 5 }),
      ctx.db.payrollVariable.groupBy({ by: ['status', 'source'], where: { periodId: id }, _count: true }),
      ctx.db.payslip.aggregate({ where: { periodId: id }, _sum: { gross: true, net: true, employeeContrib: true, employerContrib: true, incomeTax: true, otherDeductions: true }, _count: true }),
    ]);
    const lastReopen = [...events].reverse().find((e) => e.action === 'REOPEN' || e.action === 'CALCULATE');
    const since = lastReopen?.at ?? new Date(0);
    const approvedSteps = events.filter((e) => e.action === 'APPROVE_STEP' && e.at >= since).map((e) => e.step);
    const totals = can(ctx.user, 'salary.view') ? slipAgg._sum : null;
    return serialize({ period: p, steps: steps.map((s) => ({ step: s, done: approvedSteps.includes(s), event: events.find((e) => e.action === 'APPROVE_STEP' && e.step === s && e.at >= since) })), events, anomalies, runs, variables: varStats, payslipCount: slipAgg._count, totals }, DATE_ONLY);
  }

  async variables(ctx: Ctx, periodId: string, q: { status?: string; source?: string; employeeId?: string; page?: string }) {
    this.salary(ctx);
    const where: Prisma.PayrollVariableWhereInput = { periodId, employee: employeeScope(ctx.user), ...(q.status ? { status: q.status } : {}), ...(q.source ? { source: q.source } : {}), ...(q.employeeId ? { employeeId: q.employeeId } : {}) };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data] = await Promise.all([
      ctx.db.payrollVariable.count({ where }),
      ctx.db.payrollVariable.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (page - 1) * 50, take: 50, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } } } }),
    ]);
    return serialize({ total, page, pageSize: 50, data }, DATE_ONLY);
  }

  async addVariable(ctx: Ctx, periodId: string, body: unknown) {
    this.salary(ctx);
    const dto = parse(ManualVar, body);
    await this.assertEditable(ctx, periodId);
    const r = await ctx.db.payrollRubric.findUnique({ where: { code: dto.rubricCode } });
    if (!r || !r.active) throw new DomainError('UNKNOWN_RUBRIC', 'Unknown rubric', 400);
    if (r.source === 'SYSTEM') throw new DomainError('SYSTEM_RUBRIC', 'System rubrics are calculated, not entered', 400);
    if (dto.quantity == null && dto.amount == null) throw new DomainError('VALIDATION_FAILED', 'Quantity or amount required', 400);
    const v = await ctx.db.payrollVariable.create({ data: { periodId, employeeId: dto.employeeId, rubricCode: r.code, quantity: dto.quantity, amount: dto.amount, source: dto.source, forPeriodCode: dto.forPeriodCode, status: r.requiresApproval ? 'PENDING' : 'APPROVED', idempotencyKey: `MAN:${randomUUID()}`, createdBy: ctx.user.name } });
    await this.audit.log(ctx, 'CREATE', 'payrollVariable', v.id, null, dto);
    return serialize(v, DATE_ONLY);
  }

  async decideVariables(ctx: Ctx, periodId: string, body: unknown) {
    this.salary(ctx);
    const dto = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(5000), approve: z.boolean() }), body);
    await this.assertEditable(ctx, periodId);
    const r = await ctx.db.payrollVariable.updateMany({ where: { id: { in: dto.ids }, periodId, status: 'PENDING' }, data: { status: dto.approve ? 'APPROVED' : 'REJECTED', approvedBy: ctx.user.name, approvedAt: new Date() } });
    await this.audit.log(ctx, dto.approve ? 'APPROVE' : 'REJECT', 'payrollVariable', null, null, { periodId, count: r.count, ids: dto.ids.slice(0, 100) });
    return { updated: r.count };
  }

  async calculate(ctx: Ctx, periodId: string) {
    const p = await this.assertEditable(ctx, periodId);
    const running = await ctx.db.payrollRun.findFirst({ where: { periodId, status: { in: ['QUEUED', 'RUNNING'] } } });
    if (running) throw new DomainError('ALREADY_RUNNING', 'A calculation is already in progress for this period', 409);
    const run = await ctx.db.payrollRun.create({ data: { periodId, startedBy: ctx.user.name } });
    const job = await this.jobs.enqueue('payroll', 'calculate', { tenant: ctx.tenant.code, userName: ctx.user.name, periodId, runId: run.id }, `calc-${ctx.tenant.code}-${run.id}`);
    await ctx.db.payrollRun.update({ where: { id: run.id }, data: { jobId: job.id } });
    await this.audit.log(ctx, 'CALCULATE_REQUEST', 'payrollPeriod', periodId, null, { period: p.code, runId: run.id });
    return { runId: run.id, jobId: job.id, status: 'QUEUED' };
  }

  async run(ctx: Ctx, runId: string) {
    const r = await ctx.db.payrollRun.findUnique({ where: { id: runId } });
    if (!r) throw notFound('Run');
    let progress = 0;
    if (r.jobId) { const j = await this.jobs.queues.payroll.getJob(r.jobId); progress = (j?.progress as number) || 0; }
    return serialize({ ...r, progress: r.status === 'DONE' ? 100 : progress }, DATE_ONLY);
  }

  async anomalies(ctx: Ctx, periodId: string, q: { status?: string; type?: string; severity?: string }) {
    const rows = await ctx.db.payrollAnomaly.findMany({ where: { periodId, ...(q.status ? { status: q.status } : {}), ...(q.type ? { type: q.type } : {}), ...(q.severity ? { severity: q.severity } : {}) }, orderBy: [{ severity: 'asc' }, { type: 'asc' }], take: 2000 });
    const emps = await ctx.db.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId).filter(Boolean) as string[] } }, select: { id: true, matricule: true, lastName: true, firstName: true } });
    const m = new Map(emps.map((e) => [e.id, e]));
    const salary = can(ctx.user, 'salary.view');
    return serialize(rows.map((r) => ({ ...r, details: salary ? r.details : null, message: salary ? r.message : r.message.replace(/-?\d[\d\s.,]*\d/g, '***'), employee: r.employeeId ? m.get(r.employeeId) : null })), DATE_ONLY);
  }

  async updateAnomaly(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ACCEPTED']), assignee: z.string().max(100).optional(), resolution: z.string().max(2000).optional() }), body);
    const a = await ctx.db.payrollAnomaly.findUnique({ where: { id } });
    if (!a) throw notFound('Anomaly');
    if (['RESOLVED', 'ACCEPTED'].includes(dto.status) && !dto.resolution) throw new DomainError('VALIDATION_FAILED', 'A resolution / justification is required', 400);
    await ctx.db.payrollAnomaly.update({ where: { id }, data: { status: dto.status, assignee: dto.assignee ?? a.assignee, resolution: dto.resolution ?? a.resolution, resolvedBy: ['RESOLVED', 'ACCEPTED'].includes(dto.status) ? ctx.user.name : null, resolvedAt: ['RESOLVED', 'ACCEPTED'].includes(dto.status) ? new Date() : null } });
    await this.audit.log(ctx, 'UPDATE', 'payrollAnomaly', id, { status: a.status, assignee: a.assignee }, dto);
    return { ok: true };
  }

  /** Multi-step approval workflow (steps configurable). Blocked while CRITICAL anomalies are open. */
  async approve(ctx: Ctx, periodId: string, body: unknown) {
    const dto = parse(z.object({ step: z.string(), comment: z.string().max(2000).optional() }), body);
    const p = await this.period(ctx, periodId);
    if (p.status !== 'CALCULATED' && p.status !== 'REOPENED') throw new DomainError('INVALID_STATE', 'The period must be calculated before approval', 409);
    if (p.status === 'REOPENED') throw new DomainError('RECALCULATE_REQUIRED', 'Recalculate the reopened period before approval', 409);
    const critical = await ctx.db.payrollAnomaly.count({ where: { periodId, severity: 'CRITICAL', status: { in: ['OPEN', 'IN_PROGRESS'] } } });
    if (critical) throw new DomainError('OPEN_CRITICAL_ANOMALIES', `${critical} critical anomalies must be resolved or accepted first`, 409);
    const pending = await ctx.db.payrollVariable.count({ where: { periodId, status: 'PENDING' } });
    if (pending) throw new DomainError('PENDING_VARIABLES', `${pending} variables are still pending approval`, 409);
    const summary = await this.summary(ctx, periodId) as { steps: { step: string; done: boolean }[] };
    const steps = summary.steps;
    const idx = steps.findIndex((s) => s.step === dto.step);
    if (idx < 0) throw new DomainError('VALIDATION_FAILED', 'Unknown approval step', 400);
    if (steps[idx].done) throw new DomainError('ALREADY_DONE', 'Step already approved', 409);
    if (steps.slice(0, idx).some((s) => !s.done)) throw new DomainError('OUT_OF_ORDER', 'Previous approval steps are not complete', 409);
    const lastCalc = await ctx.db.payrollPeriodEvent.findFirst({ where: { periodId, action: 'CALCULATE' }, orderBy: { at: 'desc' } });
    const sameUserSteps = await ctx.db.payrollPeriodEvent.count({ where: { periodId, action: 'APPROVE_STEP', by: ctx.user.name, at: { gte: lastCalc?.at ?? new Date(0) } } });
    const segregation = await getSetting(ctx.db, 'payroll.segregationOfDuties', false);
    if (segregation && sameUserSteps > 0) throw new DomainError('SEGREGATION_OF_DUTIES', 'The same user cannot approve two steps', 403);
    await ctx.db.payrollPeriodEvent.create({ data: { periodId, action: 'APPROVE_STEP', step: dto.step, reason: dto.comment, by: ctx.user.name } });
    const allDone = steps.every((s, i) => s.done || i === idx);
    if (allDone) {
      await ctx.db.payrollPeriod.update({ where: { id: periodId }, data: { status: 'APPROVED' } });
      await ctx.db.payrollPeriodEvent.create({ data: { periodId, action: 'APPROVE', by: ctx.user.name } });
    }
    await this.audit.log(ctx, 'APPROVE_STEP', 'payrollPeriod', periodId, null, { step: dto.step, final: allDone }, dto.comment);
    return { ok: true, approved: allDone };
  }

  /** Close & lock: payslips become FINAL, then the DB trigger forbids any further change to the period's payroll data. */
  async close(ctx: Ctx, periodId: string) {
    const p = await this.period(ctx, periodId);
    if (p.status !== 'APPROVED') throw new DomainError('INVALID_STATE', 'Only an approved period can be closed', 409);
    const slips = await ctx.db.payslip.aggregate({ where: { periodId }, _sum: { gross: true, net: true, employerContrib: true, incomeTax: true }, _count: true });
    await ctx.db.$transaction(async (tx) => {
      await recordLoanRepayments(tx, periodId, p.endDate);
      await tx.payslip.updateMany({ where: { periodId }, data: { status: 'FINAL' } });
      await tx.payrollPeriod.update({ where: { id: periodId }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: ctx.user.name } });
      await tx.payrollPeriodEvent.create({ data: { periodId, action: 'CLOSE', by: ctx.user.name } });
    });
    await ctx.db.document.create({ data: { ownerType: 'PAYROLL_PERIOD', ownerId: periodId, category: 'PAYROLL_ARCHIVE', title: `Archive paie ${p.code}`, fileName: `archive-${p.code}.json`, mimeType: 'application/json', size: 0, storagePath: `db:payroll-period:${periodId}`, sha256: '-', confidential: true, createdBy: ctx.user.name } });
    await notifyRoles(ctx.db, ['PAYROLL_MANAGER', 'HR_MANAGER'], `Paie ${p.code} clôturée`, `${slips._count} bulletins verrouillés`, '/payroll/closing');
    await this.audit.log(ctx, 'CLOSE', 'payrollPeriod', periodId, { status: p.status }, { status: 'CLOSED', payslips: slips._count, totals: slips._sum });
    return { ok: true };
  }

  /** Controlled reopen: requires payroll.reopen + a written reason; fully audited. */
  async reopen(ctx: Ctx, periodId: string, body: unknown) {
    const dto = parse(z.object({ reason: z.string().min(10).max(2000) }), body);
    const p = await this.period(ctx, periodId);
    if (p.status !== 'CLOSED' && p.status !== 'APPROVED') throw new DomainError('INVALID_STATE', 'Only an approved or closed period can be reopened', 409);
    await ctx.db.$transaction(async (tx) => {
      await tx.payrollPeriod.update({ where: { id: periodId }, data: { status: 'REOPENED' } });
      await undoLoanRepayments(tx, periodId);
      await tx.payrollPeriodEvent.create({ data: { periodId, action: 'REOPEN', reason: dto.reason, by: ctx.user.name } });
      await tx.payslip.updateMany({ where: { periodId }, data: { status: 'DRAFT' } });
    });
    await notifyRoles(ctx.db, ['SUPER_ADMIN', 'PAYROLL_MANAGER', 'HR_MANAGER', 'AUDITOR'], `Réouverture de la paie ${p.code}`, `Par ${ctx.user.name}: ${dto.reason}`, '/payroll/closing', 'warning');
    await this.audit.log(ctx, 'REOPEN', 'payrollPeriod', periodId, { status: p.status }, { status: 'REOPENED' }, dto.reason);
    return { ok: true };
  }

  async payslips(ctx: Ctx, q: { periodId?: string; employeeId?: string; q?: string; page?: string }) {
    this.salary(ctx);
    const where: Prisma.PayslipWhereInput = {
      ...(q.periodId ? { periodId: q.periodId } : {}), ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      employee: { ...employeeScope(ctx.user), ...(q.q ? { OR: [{ matricule: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } }] } : {}) },
    };
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const [total, data] = await Promise.all([
      ctx.db.payslip.count({ where }),
      ctx.db.payslip.findMany({ where, orderBy: [{ employee: { matricule: 'asc' } }], skip: (page - 1) * 50, take: 50, include: { employee: { select: { id: true, matricule: true, lastName: true, firstName: true } }, period: { select: { code: true, status: true } } } }),
    ]);
    return serialize({ total, page, pageSize: 50, data }, DATE_ONLY);
  }

  async payslip(ctx: Ctx, id: string) {
    this.salary(ctx);
    const s = await ctx.db.payslip.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { lines: { orderBy: { order: 'asc' } }, employee: { include: { company: true, establishment: true, position: true, category: true } }, period: true, contract: { include: { contractType: true } } } });
    if (!s) throw notFound('Payslip');
    return { ...s, cumuls: await this.cumuls(ctx, s.employeeId, s.period.startDate) };
  }

  /** Year-to-date payroll totals (cumuls de paie) of an employee: payslips of the same calendar year up to the given period. */
  async cumuls(ctx: Ctx, employeeId: string, upTo: Date) {
    const yearStart = new Date(Date.UTC(upTo.getUTCFullYear(), 0, 1));
    const a = await ctx.db.payslip.aggregate({ where: { employeeId, period: { startDate: { gte: yearStart, lte: upTo } } }, _sum: { gross: true, socialBase: true, employeeContrib: true, employerContrib: true, taxableBase: true, incomeTax: true, otherDeductions: true, net: true, workedDays: true }, _count: true });
    const z = (v: unknown) => round2(num(v));
    return { year: upTo.getUTCFullYear(), months: a._count, gross: z(a._sum.gross), socialBase: z(a._sum.socialBase), employeeContrib: z(a._sum.employeeContrib), employerContrib: z(a._sum.employerContrib), taxableBase: z(a._sum.taxableBase), incomeTax: z(a._sum.incomeTax), otherDeductions: z(a._sum.otherDeductions), net: z(a._sum.net), workedDays: z(a._sum.workedDays) };
  }

  async payslipPdf(ctx: Ctx, id: string, res: Response) {
    const s = await this.payslip(ctx, id);
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="bulletin-${s.period.code}-${s.employee.matricule}.pdf"`);
    doc.pipe(res);
    const e = s.employee, cur = e.company.currency;
    const fmt = (n: unknown) => num(n).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    doc.rect(40, 40, 515, 60).fill('#142B4A');
    doc.fillColor('#fff').fontSize(16).text('BULLETIN DE PAIE', 55, 52).fontSize(10).text(`Période ${s.period.code} — ${ymd(s.period.startDate)} au ${ymd(s.period.endDate)}`, 55, 75);
    doc.fontSize(8).text(s.status === 'FINAL' ? 'DÉFINITIF' : 'PROVISOIRE', 470, 52);
    doc.fillColor('#000').fontSize(9);
    doc.text(`${e.company.name}`, 40, 115).text(`${e.establishment.name}`).text(`N° CNSS employeur : ${e.company.socialSecurityNo ?? '—'}`);
    doc.text(`${e.lastName.toUpperCase()} ${e.firstName}`, 320, 115).text(`Matricule : ${e.matricule}`, 320).text(`Emploi : ${e.position?.title ?? '—'}  Catégorie : ${e.category?.code ?? '—'}`, 320).text(`Contrat : ${s.contract.contractType.code} ${s.contract.reference}  Entrée : ${ymd(e.hireDate)}`, 320).text(`Ancienneté depuis : ${ymd(e.seniorityDate ?? e.hireDate)}${e.paymentMethod ? `  Paiement : ${PAYMENT_LABELS[e.paymentMethod]}` : ''}`, 320);
    let y = 185;
    const cols = [40, 250, 320, 390, 470];
    doc.rect(40, y, 515, 18).fill('#EAF0F5').fillColor('#142B4A').fontSize(8);
    ['Rubrique', 'Base / Qté', 'Taux', 'Montant', 'Part patronale'].forEach((h, i) => doc.text(h, cols[i] + 4, y + 5));
    y += 22;
    doc.fillColor('#000');
    for (const l of s.lines) {
      doc.text(`${l.rubricCode}  ${l.label}`, cols[0] + 4, y, { width: 200 });
      doc.text(l.quantity !== null ? fmt(l.quantity) : l.base !== null ? fmt(l.base) : '', cols[1] + 4, y);
      doc.text(l.rate !== null ? String(num(l.rate) < 1 ? (num(l.rate) * 100).toFixed(2) + ' %' : fmt(l.rate)) : '', cols[2] + 4, y);
      doc.text(num(l.amount) !== 0 ? fmt(l.amount) : '', cols[3] + 4, y);
      doc.text(l.employerAmount !== null ? fmt(l.employerAmount) : '', cols[4] + 4, y);
      y += 15;
      if (y > 700) { doc.addPage(); y = 60; }
    }
    y += 10;
    doc.moveTo(40, y).lineTo(555, y).strokeColor('#ccc').stroke();
    y += 10;
    const tot: [string, unknown][] = [['Salaire brut', s.gross], ['Base CNSS', s.socialBase], ['Cotisations salariales', s.employeeContrib], ['Base imposable', s.taxableBase], ['Impôt (ITS)', s.incomeTax], ['Autres retenues', s.otherDeductions], ['Charges patronales', s.employerContrib]];
    tot.forEach(([k, v]) => { doc.fontSize(9).text(k, 320, y).text(`${fmt(v)} ${cur}`, 450, y, { width: 100, align: 'right' }); y += 14; });
    doc.rect(310, y + 4, 245, 24).fill('#21866C').fillColor('#fff').fontSize(12).text('NET À PAYER', 320, y + 10).text(`${fmt(s.net)} ${cur}`, 430, y + 10, { width: 120, align: 'right' });
    const c = s.cumuls;
    y += 40;
    doc.fillColor('#142B4A').fontSize(9).text(`Cumuls ${c.year} (${c.months} mois)`, 40, y);
    y += 14;
    const cum: [string, unknown][] = [['Brut', c.gross], ['Base CNSS', c.socialBase], ['CNSS salariale', c.employeeContrib], ['Base imposable', c.taxableBase], ['ITS', c.incomeTax], ['Net', c.net], ['Jours', c.workedDays]];
    doc.fillColor('#000').fontSize(8);
    cum.forEach(([k, v], i) => { const x = 40 + (i % 4) * 130, yy = y + Math.floor(i / 4) * 14; doc.text(`${k} : ${fmt(v)}`, x, yy, { width: 125 }); });
    doc.fillColor('#888').fontSize(7).text('Document généré par Super Gestion - HR. Paramètres légaux configurables, à valider par un spécialiste de la paie à Djibouti.', 40, 780, { align: 'center', width: 515 });
    doc.end();
    await this.audit.log(ctx, 'DOWNLOAD', 'payslip', id);
  }

  async journal(ctx: Ctx, periodId: string, res: Response) {
    this.salary(ctx);
    const p = await this.period(ctx, periodId);
    const slips = await ctx.db.payslip.findMany({ where: { periodId }, include: { employee: { select: { matricule: true, lastName: true, firstName: true } }, lines: true }, orderBy: { employee: { matricule: 'asc' } } });
    const codes = [...new Set(slips.flatMap((s) => s.lines.map((l) => l.rubricCode)))];
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Journal ${p.code}`);
    ws.addRow(['Matricule', 'Nom', 'Prénom', 'Jours', ...codes, 'Brut', 'Cotis. sal.', 'ITS', 'Retenues', 'Net', 'Charges pat.']).font = { bold: true };
    for (const s of slips) {
      const byCode = new Map(s.lines.map((l) => [l.rubricCode, num(l.amount) || num(l.employerAmount)]));
      ws.addRow([s.employee.matricule, s.employee.lastName, s.employee.firstName, num(s.workedDays), ...codes.map((c) => byCode.get(c) ?? null), num(s.gross), num(s.employeeContrib), num(s.incomeTax), num(s.otherDeductions), num(s.net), num(s.employerContrib)]);
    }
    ws.columns.forEach((c) => (c.width = 14));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="journal-paie-${p.code}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
    await this.audit.log(ctx, 'EXPORT', 'payrollJournal', periodId);
  }

  async bankTransfer(ctx: Ctx, periodId: string) {
    this.salary(ctx);
    const p = await this.period(ctx, periodId);
    if (!['APPROVED', 'CLOSED'].includes(p.status)) throw new DomainError('INVALID_STATE', 'Bank transfers require an approved or closed period', 409);
    const all = await ctx.db.payslip.findMany({ where: { periodId, net: { gt: 0 } }, include: { employee: { select: { matricule: true, lastName: true, firstName: true, bankName: true, bankAccount: true, paymentMethod: true } } }, orderBy: { employee: { matricule: 'asc' } } });
    // employees paid in cash, by cheque or mobile money are not part of the bank file
    const slips = all.filter((s) => (s.employee.paymentMethod ?? 'TRANSFER') === 'TRANSFER');
    const missing = slips.filter((s) => !s.employee.bankAccount).map((s) => s.employee.matricule);
    const ok = slips.filter((s) => s.employee.bankAccount);
    const lines = ['reference;matricule;beneficiaire;banque;compte;montant;devise;libelle'];
    const ref = `VIR-${p.code}-${Date.now().toString(36).toUpperCase()}`;
    for (const s of ok) lines.push([ref, s.employee.matricule, `${s.employee.lastName} ${s.employee.firstName}`, s.employee.bankName ?? '', s.employee.bankAccount, num(s.net).toFixed(2), 'DJF', `SALAIRE ${p.code}`].join(';'));
    const total = round2(ok.reduce((t, s) => t + num(s.net), 0));
    const b = await ctx.db.bankTransferBatch.create({ data: { periodId, reference: ref, format: 'CSV_GENERIC (format bancaire à confirmer)', count: ok.length, totalAmount: total, content: lines.join('\n'), createdBy: ctx.user.name } });
    await this.audit.log(ctx, 'GENERATE', 'bankTransferBatch', b.id, null, { periodId, count: ok.length, total, missingBankAccount: missing });
    return { id: b.id, reference: ref, count: ok.length, total, missingBankAccount: missing, otherMethods: all.length - slips.length };
  }

  async declarations(ctx: Ctx, periodId: string) {
    this.salary(ctx);
    const p = await this.period(ctx, periodId);
    if (!['APPROVED', 'CLOSED'].includes(p.status)) throw new DomainError('INVALID_STATE', 'Declarations require an approved or closed period', 409);
    const slips = await ctx.db.payslip.findMany({ where: { periodId }, include: { employee: { select: { matricule: true, lastName: true, firstName: true, idDocNumber: true } } } });
    const cnss = { employees: slips.map((s) => ({ matricule: s.employee.matricule, name: `${s.employee.lastName} ${s.employee.firstName}`, base: num(s.socialBase), employee: num(s.employeeContrib), employer: num(s.employerContrib) })) };
    const its = { employees: slips.map((s) => ({ matricule: s.employee.matricule, name: `${s.employee.lastName} ${s.employee.firstName}`, taxable: num(s.taxableBase), tax: num(s.incomeTax) })) };
    const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));
    const out = [];
    for (const [type, content, base, amount] of [
      ['CNSS', cnss, sum(cnss.employees.map((x) => x.base)), sum(cnss.employees.map((x) => x.employee + x.employer))],
      ['ITS', its, sum(its.employees.map((x) => x.taxable)), sum(its.employees.map((x) => x.tax))],
    ] as const) {
      const r = await ctx.db.statutoryDeclaration.upsert({ where: { periodId_type: { periodId, type } }, update: { totalBase: base, totalAmount: amount, employeeCount: slips.length, content: { ...content, formatStatus: 'Format officiel à confirmer avec l\'administration' } as object, createdBy: ctx.user.name }, create: { periodId, type, totalBase: base, totalAmount: amount, employeeCount: slips.length, content: { ...content, formatStatus: 'Format officiel à confirmer avec l\'administration' } as object, createdBy: ctx.user.name } });
      out.push({ id: r.id, type, base, amount, count: slips.length });
    }
    await this.audit.log(ctx, 'GENERATE', 'statutoryDeclaration', periodId, null, out);
    return out;
  }

  async listTransfers(ctx: Ctx) {
    this.salary(ctx);
    return serialize(await ctx.db.bankTransferBatch.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, reference: true, format: true, count: true, totalAmount: true, status: true, createdAt: true, createdBy: true, period: { select: { code: true } } } }), DATE_ONLY);
  }
  async listDeclarations(ctx: Ctx) {
    this.salary(ctx);
    return serialize(await ctx.db.statutoryDeclaration.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, type: true, totalBase: true, totalAmount: true, employeeCount: true, status: true, createdAt: true, period: { select: { code: true } } } }), DATE_ONLY);
  }
  async transferFile(ctx: Ctx, id: string, res: Response) {
    this.salary(ctx);
    const b = await ctx.db.bankTransferBatch.findUnique({ where: { id } });
    if (!b) throw notFound('Batch');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${b.reference}.csv"`);
    res.send('﻿' + b.content);
    await this.audit.log(ctx, 'DOWNLOAD', 'bankTransferBatch', id);
  }
  async declarationFile(ctx: Ctx, id: string, res: Response) {
    this.salary(ctx);
    const dcl = await ctx.db.statutoryDeclaration.findUnique({ where: { id }, include: { period: true } });
    if (!dcl) throw notFound('Declaration');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`${dcl.type} ${dcl.period.code}`);
    const rows = (dcl.content as { employees: Record<string, unknown>[] }).employees;
    if (rows.length) { ws.addRow(Object.keys(rows[0])).font = { bold: true }; rows.forEach((r) => ws.addRow(Object.values(r))); }
    ws.addRow([]); ws.addRow(['TOTAL base', num(dcl.totalBase), 'TOTAL', num(dcl.totalAmount)]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="declaration-${dcl.type}-${dcl.period.code}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
    await this.audit.log(ctx, 'DOWNLOAD', 'statutoryDeclaration', id);
  }
}

@ApiTags('payroll')
@Controller('payroll')
export class PayrollController {
  constructor(private svc: PayrollService, private audit: AuditService) {}
  @Get('periods') @Perm('payroll.view') periods(@C() ctx: Ctx) { return this.svc.periods(ctx); }
  @Get('config/its-method') @Perm('payrollconfig.view') async itsMethod(@C() ctx: Ctx) { return { method: await getSetting(ctx.db, 'payroll.itsMethod', 'PROGRESSIVE') }; }
  @Put('config/its-method') @Perm('payrollconfig.update') async setItsMethod(@C() ctx: Ctx, @Body() b: unknown) {
    const { method } = parse(z.object({ method: z.enum(['PROGRESSIVE', 'SLAB_AMOUNT']) }), b);
    const old = await getSetting(ctx.db, 'payroll.itsMethod', 'PROGRESSIVE');
    await ctx.db.setting.upsert({ where: { key: 'payroll.itsMethod' }, update: { value: method, updatedBy: ctx.user.name }, create: { key: 'payroll.itsMethod', value: method, updatedBy: ctx.user.name } });
    await this.audit.log(ctx, 'UPDATE', 'setting', 'payroll.itsMethod', old, method);
    return { method };
  }
  @Post('periods') @Perm('payroll.create') createPeriod(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.createPeriod(ctx, b); }
  @Get('periods/:id/summary') @Perm('payroll.view') summary(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.summary(ctx, id); }
  @Get('periods/:id/variables') @Perm('payroll.view') variables(@C() ctx: Ctx, @Param('id') id: string, @Query() q: Record<string, string>) { return this.svc.variables(ctx, id, q); }
  @Post('periods/:id/variables') @Perm('payroll.create') addVar(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.addVariable(ctx, id, b); }
  @Post('periods/:id/variables/decide') @Perm('payroll.validate') decideVars(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.decideVariables(ctx, id, b); }
  @Post('periods/:id/integrate-hr') @Perm('payroll.create') async integrate(@C() ctx: Ctx, @Param('id') id: string) {
    await this.svc.assertEditable(ctx, id);
    return transmitToPayroll(ctx.db, id, ctx.user.name);
  }
  @Post('periods/:id/calculate') @Perm('payroll.create') calculate(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.calculate(ctx, id); }
  @Get('runs/:id') @Perm('payroll.view') run(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.run(ctx, id); }
  @Get('periods/:id/anomalies') @Perm('payroll.view') anomalies(@C() ctx: Ctx, @Param('id') id: string, @Query() q: Record<string, string>) { return this.svc.anomalies(ctx, id, q); }
  @Post('anomalies/:id') @Perm('payroll.update') updateAnomaly(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.updateAnomaly(ctx, id, b); }
  @Post('periods/:id/approve') @Perm('payroll.validate') approve(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.approve(ctx, id, b); }
  @Post('periods/:id/close') @Perm('payroll.close') close(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.close(ctx, id); }
  @Post('periods/:id/reopen') @Perm('payroll.reopen') reopen(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.reopen(ctx, id, b); }
  @Get('periods/:id/journal.xlsx') @Perm('payroll.export') journal(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.journal(ctx, id, res); }
  @Post('periods/:id/bank-transfer') @Perm('payroll.export') bank(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.bankTransfer(ctx, id); }
  @Post('periods/:id/declarations') @Perm('payroll.export') decl(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.declarations(ctx, id); }
  @Get('payslips') @Perm('payroll.view') payslips(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.svc.payslips(ctx, q); }
  @Get('payslips/:id') @Perm('payroll.view') async payslip(@C() ctx: Ctx, @Param('id') id: string) { return serialize(await this.svc.payslip(ctx, id), DATE_ONLY); }
  @Get('payslips/:id/pdf') @Perm('payroll.view') pdf(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.payslipPdf(ctx, id, res); }
  @Get('bank-transfers') @Perm('payroll.view') transfers(@C() ctx: Ctx) { return this.svc.listTransfers(ctx); }
  @Get('bank-transfers/:id/file') @Perm('payroll.export') transferFile(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.transferFile(ctx, id, res); }
  @Get('declarations') @Perm('payroll.view') declarations(@C() ctx: Ctx) { return this.svc.listDeclarations(ctx); }
  @Get('declarations/:id/file') @Perm('payroll.export') declFile(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) { return this.svc.declarationFile(ctx, id, res); }
}
