import { Body, Controller, Get, Injectable, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, d, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { PopulationFilter, populationWhere } from './shared';

const Filter = z.object({
  asOf: zDate.optional(), from: zDate.optional(), to: zDate.optional(),
  companyId: z.string().uuid().optional(), establishmentId: z.string().uuid().optional(), departmentId: z.string().uuid().optional(),
  positionId: z.string().uuid().optional(), categoryId: z.string().uuid().optional(),
});

/** Columns available to the custom report builder, per entity. `perm` gates sensitive columns. */
const ENTITIES: Record<string, { columns: Record<string, { label: string; perm?: string }>; date?: string }> = {
  employees: { columns: {
    matricule: { label: 'Matricule' }, lastName: { label: 'Nom' }, firstName: { label: 'Prénom' }, gender: { label: 'Genre' }, status: { label: 'Statut' }, hireDate: { label: 'Embauche' }, exitDate: { label: 'Sortie' },
    company: { label: 'Société' }, establishment: { label: 'Établissement' }, department: { label: 'Service' }, position: { label: 'Poste' }, category: { label: 'Catégorie' },
    contractType: { label: 'Type contrat' }, phone: { label: 'Téléphone' }, email: { label: 'Email' },
    nationality: { label: 'Nationalité', perm: 'employees.sensitive' }, birthDate: { label: 'Naissance', perm: 'employees.sensitive' }, baseSalary: { label: 'Salaire de base', perm: 'salary.view' },
  } },
  absences: { date: 'date', columns: { matricule: { label: 'Matricule' }, name: { label: 'Nom' }, date: { label: 'Du' }, endDate: { label: 'Au' }, hours: { label: 'Heures' }, type: { label: 'Type' }, source: { label: 'Source' }, status: { label: 'Statut' }, justified: { label: 'Justifiée' }, paid: { label: 'Payée' } } },
  overtime: { date: 'date', columns: { matricule: { label: 'Matricule' }, name: { label: 'Nom' }, date: { label: 'Date' }, excessMinutes: { label: 'Excédent (min)' }, dayMinutes: { label: 'Jour' }, nightMinutes: { label: 'Nuit' }, restDayMinutes: { label: 'Repos' }, holidayMinutes: { label: 'Férié' }, status: { label: 'Statut' }, treatment: { label: 'Traitement' }, fromReplacement: { label: 'Remplacement' } } },
  attendance: { date: 'date', columns: { matricule: { label: 'Matricule' }, name: { label: 'Nom' }, date: { label: 'Date' }, type: { label: 'Événement' }, actualTime: { label: 'Heure réelle' }, endTime: { label: 'Heure fin' }, source: { label: 'Source' }, status: { label: 'Statut' } } },
  contracts: { date: 'startDate', columns: { matricule: { label: 'Matricule' }, name: { label: 'Nom' }, reference: { label: 'Référence' }, type: { label: 'Type' }, startDate: { label: 'Début' }, endDate: { label: 'Fin' }, status: { label: 'Statut' }, baseSalary: { label: 'Salaire', perm: 'salary.view' } } },
  payslips: { columns: { period: { label: 'Période', perm: 'salary.view' }, matricule: { label: 'Matricule', perm: 'salary.view' }, name: { label: 'Nom', perm: 'salary.view' }, gross: { label: 'Brut', perm: 'salary.view' }, employeeContrib: { label: 'Cotis. sal.', perm: 'salary.view' }, incomeTax: { label: 'ITS', perm: 'salary.view' }, net: { label: 'Net', perm: 'salary.view' }, employerContrib: { label: 'Charges pat.', perm: 'salary.view' } } },
};
const Extract = z.object({ entity: z.enum(Object.keys(ENTITIES) as [string, ...string[]]), columns: z.array(z.string()).min(1), filters: Filter.default({}), format: z.enum(['json', 'xlsx', 'pdf']).default('json'), title: z.string().max(120).optional() });

@Injectable()
export class ReportsService {
  constructor(private audit: AuditService) {}

  pop(ctx: Ctx, f: z.infer<typeof Filter>) {
    return populationWhere(ctx.user, { asOf: f.asOf ?? ymd(new Date()), companyId: f.companyId, establishmentId: f.establishmentId, departmentId: f.departmentId, positionId: f.positionId, categoryId: f.categoryId } as PopulationFilter);
  }

  async headcount(ctx: Ctx, f: z.infer<typeof Filter>) {
    return ctx.db.employee.count({ where: this.pop(ctx, f) });
  }

  async dashboard(ctx: Ctx, raw: unknown) {
    const f = parse(Filter, raw);
    const asOf = f.asOf ?? ymd(new Date());
    const from = d(f.from ?? ymd(new Date(Date.UTC(d(asOf).getUTCFullYear(), d(asOf).getUTCMonth(), 1))));
    const to = d(f.to ?? asOf);
    const where = this.pop(ctx, { ...f, asOf });
    const scope = employeeScope(ctx.user);
    const orgF = { ...(f.companyId ? { companyId: f.companyId } : {}), ...(f.establishmentId ? { establishmentId: f.establishmentId } : {}), ...(f.departmentId ? { departmentId: f.departmentId } : {}), ...scope };
    const [headcount, byCompany, byEst, byDept, contracts, hires, exits, startHead] = await Promise.all([
      ctx.db.employee.count({ where }),
      ctx.db.employee.groupBy({ by: ['companyId'], where, _count: true }),
      ctx.db.employee.groupBy({ by: ['establishmentId'], where, _count: true }),
      ctx.db.employee.groupBy({ by: ['departmentId'], where, _count: true }),
      ctx.db.contract.findMany({ where: { employee: where, status: { in: ['ACTIVE', 'ENDED', 'TERMINATED'] }, startDate: { lte: d(asOf) }, OR: [{ endDate: null }, { endDate: { gte: d(asOf) } }] }, select: { employeeId: true, contractType: { select: { code: true } } } }),
      ctx.db.employee.count({ where: { deletedAt: null, hireDate: { gte: from, lte: to }, ...orgF } }),
      ctx.db.employee.count({ where: { deletedAt: null, exitDate: { gte: from, lte: to }, ...orgF } }),
      ctx.db.employee.count({ where: this.pop(ctx, { ...f, asOf: ymd(from) }) }),
    ]);
    const names = async (model: 'company' | 'establishment' | 'department', ids: (string | null)[]) => {
      const rows: { id: string; name: string }[] = await (ctx.db as unknown as Record<string, { findMany: (a: unknown) => Promise<{ id: string; name: string }[]> }>)[model].findMany({ where: { id: { in: ids.filter(Boolean) } }, select: { id: true, name: true } });
      return new Map(rows.map((r) => [r.id, r.name]));
    };
    const [cn, en, dn] = await Promise.all([names('company', byCompany.map((x) => x.companyId)), names('establishment', byEst.map((x) => x.establishmentId)), names('department', byDept.map((x) => x.departmentId))]);
    const ctype: Record<string, number> = {};
    const seen = new Set<string>();
    for (const c of contracts) if (!seen.has(c.employeeId)) { seen.add(c.employeeId); ctype[c.contractType.code] = (ctype[c.contractType.code] || 0) + 1; }
    ctype.NONE = headcount - seen.size;
    const avgHead = (headcount + startHead) / 2 || 1;
    // operational
    const absAgg = await ctx.db.absence.aggregate({ where: { status: 'APPROVED', date: { gte: from, lte: to }, employee: where }, _sum: { hours: true }, _count: true });
    const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    const hoursPerDay = 8;
    const theoreticalHours = headcount * days * (6 / 7) * hoursPerDay;
    const today = d(asOf);
    const [plannedToday, controlledToday, lateness, absencesObs, otAgg, missingControls, openAnomalies, applications, hiresRec, trainingSessions, certExp, ctrExp] = await Promise.all([
      ctx.db.scheduleAssignment.findMany({ where: { date: today, status: { not: 'CANCELLED' }, employee: where }, select: { employeeId: true }, distinct: ['employeeId'] }),
      ctx.db.attendanceEvent.findMany({ where: { date: today, employee: where, status: { not: 'SUPERSEDED' } }, select: { employeeId: true }, distinct: ['employeeId'] }),
      ctx.db.attendanceEvent.count({ where: { type: 'LATE_ARRIVAL', date: { gte: from, lte: to }, status: { not: 'SUPERSEDED' }, employee: where } }),
      ctx.db.absence.count({ where: { date: { gte: from, lte: to }, status: { not: 'REJECTED' }, employee: where } }),
      ctx.db.overtime.aggregate({ where: { date: { gte: from, lte: to }, employee: where }, _sum: { excessMinutes: true, validatedMinutes: true } }),
      ctx.db.controlAnomaly.count({ where: { type: 'NO_CONTROL', status: 'OPEN', date: { gte: from, lte: to } } }),
      ctx.db.controlAnomaly.count({ where: { status: 'OPEN' } }),
      ctx.db.application.count({ where: { createdAt: { gte: from, lte: addDays(to, 1) } } }),
      ctx.db.application.count({ where: { status: 'HIRED', updatedAt: { gte: from, lte: addDays(to, 1) } } }),
      ctx.db.trainingSession.count({ where: { startDate: { gte: from, lte: to } } }),
      ctx.db.certification.count({ where: { expiresAt: { gte: today, lte: addDays(today, 60) }, employee: where } }),
      ctx.db.contract.count({ where: { status: 'ACTIVE', endDate: { gte: today, lte: addDays(today, 30) }, employee: where } }),
    ]);
    let payroll: unknown = null;
    if (can(ctx.user, 'salary.view')) {
      const last = await ctx.db.payrollPeriod.findFirst({ where: { status: { in: ['CALCULATED', 'APPROVED', 'CLOSED'] } }, orderBy: { startDate: 'desc' } });
      if (last) {
        const agg = await ctx.db.payslip.aggregate({ where: { periodId: last.id, employee: orgF }, _sum: { gross: true, net: true, employerContrib: true }, _count: true });
        payroll = { period: last.code, status: last.status, payslips: agg._count, gross: num(agg._sum.gross), net: num(agg._sum.net), employerCost: round2(num(agg._sum.gross) + num(agg._sum.employerContrib)) };
      }
      const trend = await ctx.db.payrollPeriod.findMany({ where: { status: { in: ['CALCULATED', 'APPROVED', 'CLOSED'] } }, orderBy: { startDate: 'desc' }, take: 6 });
      const trendRows = [];
      for (const p of trend.reverse()) {
        const a = await ctx.db.payslip.aggregate({ where: { periodId: p.id, employee: orgF }, _sum: { gross: true }, _count: true });
        trendRows.push({ period: p.code, gross: num(a._sum.gross), payslips: a._count });
      }
      payroll = { ...((payroll as object | null) ?? {}), trend: trendRows };
    }
    const hireTrend: { month: string; hires: number; exits: number }[] = [];
    for (let k = 5; k >= 0; k--) {
      const ms = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - k, 1));
      const me = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - k + 1, 0));
      const [h, e] = await Promise.all([ctx.db.employee.count({ where: { deletedAt: null, hireDate: { gte: ms, lte: me }, ...orgF } }), ctx.db.employee.count({ where: { deletedAt: null, exitDate: { gte: ms, lte: me }, ...orgF } })]);
      hireTrend.push({ month: ymd(ms).slice(0, 7), hires: h, exits: e });
    }
    return {
      asOf, from: ymd(from), to: ymd(to),
      populationRule: 'hireDate <= asOf AND (exitDate IS NULL OR exitDate >= asOf) AND not deleted AND within your data scope',
      hr: {
        headcount, byCompany: byCompany.map((x) => ({ id: x.companyId, name: cn.get(x.companyId) ?? '—', count: x._count })),
        byEstablishment: byEst.map((x) => ({ id: x.establishmentId, name: en.get(x.establishmentId) ?? '—', count: x._count })),
        byDepartment: byDept.map((x) => ({ id: x.departmentId, name: (x.departmentId && dn.get(x.departmentId)) || '—', count: x._count })),
        contractTypes: ctype, hires, exits, turnoverRate: round2((exits / avgHead) * 100),
        absenteeismRate: round2(theoreticalHours ? (num(absAgg._sum.hours) / theoreticalHours) * 100 : 0), absenceHours: num(absAgg._sum.hours), hireTrend,
      },
      operations: { plannedToday: plannedToday.length, controlledToday: controlledToday.length, lateness, absences: absencesObs, overtimeHours: round2(num(otAgg._sum.excessMinutes) / 60), overtimeValidatedHours: round2(num(otAgg._sum.validatedMinutes) / 60), missingControls, openAnomalies },
      recruitment: { applications, hires: hiresRec },
      training: { sessions: trainingSessions, certificationsExpiring: certExp },
      alerts: { contractsExpiring: ctrExp },
      payroll,
    };
  }

  /** Drill-down list using EXACTLY the same population rule as the dashboard. */
  async population(ctx: Ctx, raw: Record<string, string>) {
    const f = parse(Filter, raw);
    const where = this.pop(ctx, f);
    const page = Math.max(1, parseInt(raw.page || '1', 10));
    const [total, rows] = await Promise.all([
      ctx.db.employee.count({ where }),
      ctx.db.employee.findMany({ where, orderBy: { matricule: 'asc' }, skip: (page - 1) * 50, take: 50, select: { id: true, matricule: true, lastName: true, firstName: true, status: true, hireDate: true, exitDate: true, company: { select: { name: true } }, establishment: { select: { name: true } }, department: { select: { name: true } }, position: { select: { title: true } } } }),
    ]);
    return serialize({ total, page, pageSize: 50, data: rows, rule: 'hireDate <= asOf AND (exitDate IS NULL OR exitDate >= asOf) AND not deleted' }, DATE_ONLY);
  }

  async extract(ctx: Ctx, body: unknown, res: Response) {
    const dto = parse(Extract, body);
    const ent = ENTITIES[dto.entity];
    if (dto.entity === 'payslips' && !can(ctx.user, 'salary.view')) throw new DomainError('FORBIDDEN', 'Payroll extracts require salary.view', 403);
    const cols = dto.columns.filter((c) => ent.columns[c] && (!ent.columns[c].perm || can(ctx.user, ent.columns[c].perm!)));
    if (!cols.length) throw new DomainError('VALIDATION_FAILED', 'No permitted column selected', 400);
    const f = dto.filters;
    const popWhere = this.pop(ctx, f);
    const range = f.from && f.to ? { gte: d(f.from), lte: d(f.to) } : undefined;
    let rows: Record<string, unknown>[] = [];
    const nm = (e: { lastName: string; firstName: string }) => `${e.lastName} ${e.firstName}`;
    const LIMIT = 50000;
    if (dto.entity === 'employees') {
      const es = await ctx.db.employee.findMany({ where: popWhere, orderBy: { matricule: 'asc' }, take: LIMIT, include: { company: true, establishment: true, department: true, position: true, category: true, contracts: { where: { status: { in: ['ACTIVE', 'ENDED', 'TERMINATED'] }, startDate: { lte: d(f.asOf ?? ymd(new Date())) }, OR: [{ endDate: null }, { endDate: { gte: d(f.asOf ?? ymd(new Date())) } }] }, include: { contractType: true }, take: 1, orderBy: { startDate: 'desc' } } } });
      rows = es.map((e) => ({ matricule: e.matricule, lastName: e.lastName, firstName: e.firstName, gender: e.gender, status: e.status, hireDate: ymd(e.hireDate), exitDate: e.exitDate && ymd(e.exitDate), company: e.company.name, establishment: e.establishment.name, department: e.department?.name, position: e.position?.title, category: e.category?.code, contractType: e.contracts[0]?.contractType.code ?? '—', phone: e.phone, email: e.email, nationality: e.nationality, birthDate: e.birthDate && ymd(e.birthDate), baseSalary: num(e.baseSalary) }));
    } else if (dto.entity === 'absences') {
      const xs = await ctx.db.absence.findMany({ where: { employee: popWhere, ...(range ? { date: range } : {}) }, include: { employee: true, absenceType: true }, orderBy: { date: 'asc' }, take: LIMIT });
      rows = xs.map((a) => ({ matricule: a.employee.matricule, name: nm(a.employee), date: ymd(a.date), endDate: ymd(a.endDate), hours: num(a.hours), type: a.absenceType?.code ?? '—', source: a.source, status: a.status, justified: a.justified, paid: a.paid }));
    } else if (dto.entity === 'overtime') {
      const xs = await ctx.db.overtime.findMany({ where: { employee: popWhere, ...(range ? { date: range } : {}) }, include: { employee: true }, orderBy: { date: 'asc' }, take: LIMIT });
      rows = xs.map((o) => ({ matricule: o.employee.matricule, name: nm(o.employee), date: ymd(o.date), excessMinutes: o.excessMinutes, dayMinutes: o.dayMinutes, nightMinutes: o.nightMinutes, restDayMinutes: o.restDayMinutes, holidayMinutes: o.holidayMinutes, status: o.status, treatment: o.treatment, fromReplacement: o.fromReplacement }));
    } else if (dto.entity === 'attendance') {
      const xs = await ctx.db.attendanceEvent.findMany({ where: { employee: popWhere, ...(range ? { date: range } : {}) }, include: { employee: true }, orderBy: [{ date: 'asc' }, { actualTime: 'asc' }], take: LIMIT });
      rows = xs.map((e) => ({ matricule: e.employee.matricule, name: nm(e.employee), date: ymd(e.date), type: e.type, actualTime: e.actualTime?.toISOString(), endTime: e.endTime?.toISOString(), source: e.source, status: e.status }));
    } else if (dto.entity === 'contracts') {
      const xs = await ctx.db.contract.findMany({ where: { employee: popWhere, ...(range ? { startDate: range } : {}) }, include: { employee: true, contractType: true }, orderBy: { startDate: 'asc' }, take: LIMIT });
      rows = xs.map((c) => ({ matricule: c.employee.matricule, name: nm(c.employee), reference: c.reference, type: c.contractType.code, startDate: ymd(c.startDate), endDate: c.endDate && ymd(c.endDate), status: c.status, baseSalary: num(c.baseSalary) }));
    } else if (dto.entity === 'payslips') {
      const xs = await ctx.db.payslip.findMany({ where: { employee: popWhere, ...(range ? { period: { startDate: range } } : {}) }, include: { employee: true, period: true }, orderBy: [{ period: { startDate: 'asc' } }], take: LIMIT });
      rows = xs.map((s) => ({ period: s.period.code, matricule: s.employee.matricule, name: nm(s.employee), gross: num(s.gross), employeeContrib: num(s.employeeContrib), incomeTax: num(s.incomeTax), net: num(s.net), employerContrib: num(s.employerContrib) }));
    }
    const out = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
    await this.audit.log(ctx, 'EXPORT', `report:${dto.entity}`, null, null, { columns: cols, filters: f, rows: out.length, format: dto.format });
    const title = dto.title ?? `Extraction ${dto.entity}`;
    if (dto.format === 'json') return res.json({ columns: cols.map((c) => ({ key: c, label: ent.columns[c].label })), rows: out.slice(0, 1000), total: out.length, truncated: out.length > 1000 });
    if (dto.format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(dto.entity);
      ws.addRow([title]).font = { bold: true, size: 13 };
      ws.addRow([`Filtres: ${JSON.stringify(f)} — généré le ${new Date().toISOString()} — ${out.length} lignes`]);
      ws.addRow(cols.map((c) => ent.columns[c].label)).font = { bold: true };
      out.forEach((r) => ws.addRow(cols.map((c) => r[c])));
      ws.columns.forEach((c) => (c.width = 16));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${dto.entity}-${ymd(new Date())}.xlsx"`);
      await wb.xlsx.write(res);
      return res.end();
    }
    const doc = new PDFDocument({ size: 'A4', layout: cols.length > 6 ? 'landscape' : 'portrait', margin: 30 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${dto.entity}-${ymd(new Date())}.pdf"`);
    doc.pipe(res);
    doc.fontSize(14).fillColor('#142B4A').text(title).fontSize(8).fillColor('#666').text(`Super Gestion - HR — ${new Date().toISOString().slice(0, 16)} — ${out.length} lignes`).moveDown();
    const W = (doc.page.width - 60) / cols.length;
    let y = doc.y;
    const header = () => { doc.rect(30, y, doc.page.width - 60, 14).fill('#EAF0F5').fillColor('#142B4A').fontSize(7); cols.forEach((c, i) => doc.text(ent.columns[c].label, 32 + i * W, y + 4, { width: W - 4, lineBreak: false })); y += 16; doc.fillColor('#000'); };
    header();
    for (const r of out.slice(0, 5000)) {
      cols.forEach((c, i) => doc.fontSize(7).text(r[c] === null || r[c] === undefined ? '' : String(r[c]), 32 + i * W, y, { width: W - 4, lineBreak: false, ellipsis: true }));
      y += 11;
      if (y > doc.page.height - 40) { doc.addPage(); y = 30; header(); }
    }
    doc.end();
  }

  entities(ctx: Ctx) {
    return Object.fromEntries(Object.entries(ENTITIES).map(([k, v]) => [k, Object.entries(v.columns).filter(([, c]) => !c.perm || can(ctx.user, c.perm)).map(([key, c]) => ({ key, label: c.label }))]));
  }
}

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private svc: ReportsService) {}
  @Get('dashboard') @Perm('dashboard.view') dashboard(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.svc.dashboard(ctx, clean(q)); }
  @Get('population') @Perm('reports.view', 'employees.view') population(@C() ctx: Ctx, @Query() q: Record<string, string>) { return this.svc.population(ctx, clean(q) as Record<string, string>); }
  @Get('headcount') @Perm('reports.view', 'dashboard.view') async headcount(@C() ctx: Ctx, @Query() q: Record<string, string>) { return { headcount: await this.svc.headcount(ctx, parse(Filter, clean(q))) }; }
  @Get('entities') @Perm('reports.view') entities(@C() ctx: Ctx) { return this.svc.entities(ctx); }
  @Post('extract') @Perm('reports.view') extract(@C() ctx: Ctx, @Body() b: Record<string, unknown>, @Res() res: Response) {
    if (b?.format && b.format !== 'json' && !can(ctx.user, 'reports.export')) throw new DomainError('FORBIDDEN', 'Missing permission: reports.export', 403);
    return this.svc.extract(ctx, b, res);
  }
}

function clean(q: Record<string, string>) {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined));
}
export type { Prisma };
