import { Body, Controller, Get, Injectable, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { promises as fs } from 'fs';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, can, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, forbidden, notFound } from '../common/errors';
import { AuditService, diff } from '../common/audit.service';
import { d, ymd } from '../common/dates';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import { getSetting, nextSequence } from './shared';
import type { TenantDb } from '../tenancy/tenant-clients.service';

export const SENSITIVE_EMPLOYEE_FIELDS = ['birthDate', 'birthPlace', 'nationality', 'maritalStatus', 'childrenCount', 'address', 'emergencyContact', 'idDocType', 'idDocNumber', 'idDocExpiry', 'bankName', 'bankAccount', 'paymentMethod', 'cnssNumber', 'bloodGroup', 'motherName', 'cnssCardNumber', 'residencePermitNumber', 'residencePermitExpiry', 'workPermitNumber', 'workPermitExpiry'];
export const SALARY_FIELDS = ['baseSalary'];
const ASSIGNMENT_FIELDS = ['companyId', 'establishmentId', 'departmentId', 'positionId', 'categoryId', 'managerId'];

const base = {
  lastName: z.string().min(1).max(100),
  firstName: z.string().min(1).max(100),
  gender: z.enum(['M', 'F']).nullable().optional(),
  birthDate: zDate.nullable().optional(),
  birthPlace: z.string().max(100).nullable().optional(),
  nationality: z.string().max(60).nullable().optional(),
  maritalStatus: z.enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED']).nullable().optional(),
  childrenCount: z.coerce.number().int().min(0).max(30).optional(),
  email: z.string().email().nullable().optional().or(z.literal('')),
  phone: z.string().max(30).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  emergencyContact: z.string().max(200).nullable().optional(),
  idDocType: z.string().max(40).nullable().optional(),
  idDocNumber: z.string().max(60).nullable().optional(),
  idDocExpiry: zDate.nullable().optional(),
  bankName: z.string().max(100).nullable().optional(),
  bankAccount: z.string().max(60).nullable().optional(),
  paymentMethod: z.enum(['TRANSFER', 'CASH', 'CHECK', 'MOBILE']).nullable().optional(),
  companyId: z.string().uuid(),
  establishmentId: z.string().uuid(),
  departmentId: z.string().uuid().nullable().optional(),
  positionId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  managerId: z.string().uuid().nullable().optional(),
  hireDate: zDate,
  seniorityDate: zDate.nullable().optional(),
  baseSalary: z.coerce.number().min(0).optional(),
  extraFields: z.record(z.any()).nullable().optional(),
  cnssNumber: z.string().max(40).nullable().optional(),
  bloodGroup: z.string().max(5).nullable().optional(),
  phone2: z.string().max(30).nullable().optional(),
  emergencyPhone: z.string().max(30).nullable().optional(),
  educationLevel: z.string().max(100).nullable().optional(),
  languages: z.string().max(200).nullable().optional(),
  drivingLicense: z.string().max(60).nullable().optional(),
  weaponPermitNumber: z.string().max(60).nullable().optional(),
  weaponPermitExpiry: zDate.nullable().optional(),
  leaveDaysPerMonth: z.coerce.number().min(0).max(10).nullable().optional(),
  payrollTemplateId: z.string().uuid().nullable().optional(),
  photoDocumentId: z.string().uuid().nullable().optional(),
  motherName: z.string().max(150).nullable().optional(),
  cnssCardNumber: z.string().max(40).nullable().optional(),
  residencePermitNumber: z.string().max(60).nullable().optional(),
  residencePermitExpiry: zDate.nullable().optional(),
  workPermitNumber: z.string().max(60).nullable().optional(),
  workPermitExpiry: zDate.nullable().optional(),
  drivingLicenseExpiry: zDate.nullable().optional(),
};
export const CreateEmployee = z.object(base);
const UpdateEmployee = z.object({ ...base, hireDate: zDate.optional(), companyId: z.string().uuid().optional(), establishmentId: z.string().uuid().optional(), effectiveDate: zDate.optional(), reason: z.string().max(500).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }).partial();
const Transfer = z.object({
  effectiveDate: zDate, reason: z.string().min(2).max(500),
  companyId: z.string().uuid().optional(), establishmentId: z.string().uuid().optional(), departmentId: z.string().uuid().nullable().optional(),
  positionId: z.string().uuid().nullable().optional(), categoryId: z.string().uuid().nullable().optional(), managerId: z.string().uuid().nullable().optional(),
});

const DATE_FIELDS = ['birthDate', 'idDocExpiry', 'hireDate', 'seniorityDate', 'weaponPermitExpiry', 'residencePermitExpiry', 'workPermitExpiry', 'drivingLicenseExpiry'];

/** Identity / permit documents with an expiry date, and whether they are personal (sensitive) data. */
const EXPIRING_DOCS = [
  { kind: 'CNI', date: 'idDocExpiry', number: 'idDocNumber', sensitive: true },
  { kind: 'CARTE_SEJOUR', date: 'residencePermitExpiry', number: 'residencePermitNumber', sensitive: true },
  { kind: 'AUTORISATION_TRAVAIL', date: 'workPermitExpiry', number: 'workPermitNumber', sensitive: true },
  { kind: 'PERMIS', date: 'drivingLicenseExpiry', number: 'drivingLicense', sensitive: false },
  { kind: 'PORT_ARME', date: 'weaponPermitExpiry', number: 'weaponPermitNumber', sensitive: false },
] as const;

/** Documents expired or expiring within `days` days, for active employees (oldest first). */
export async function expiringDocuments(db: TenantDb, days: number, opts: { sensitive: boolean; scope?: Prisma.EmployeeWhereInput }) {
  const today = d(ymd(new Date()));
  const limit = new Date(today.getTime() + days * 86400000);
  const docs = EXPIRING_DOCS.filter((x) => opts.sensitive || !x.sensitive);
  const emps = await db.employee.findMany({
    where: { deletedAt: null, status: { not: 'EXITED' }, ...(opts.scope ?? {}), OR: docs.map((x) => ({ [x.date]: { lte: limit } })) },
    select: { id: true, matricule: true, lastName: true, firstName: true, ...Object.fromEntries(docs.flatMap((x) => [[x.date, true], [x.number, true]])) },
  });
  const out: { employee: { id: string; matricule: string; lastName: string; firstName: string }; kind: string; number: string | null; expiresAt: string; expired: boolean }[] = [];
  for (const e of emps as Record<string, any>[]) for (const x of docs) {
    const at = e[x.date] as Date | null;
    if (at && at <= limit) out.push({ employee: { id: e.id, matricule: e.matricule, lastName: e.lastName, firstName: e.firstName }, kind: x.kind, number: e[x.number] ?? null, expiresAt: ymd(at), expired: at < today });
  }
  return out.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}
function toData(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'effectiveDate' || k === 'reason') continue;
    if (DATE_FIELDS.includes(k)) out[k] = v ? d(v as string) : null;
    else if (k === 'email') out[k] = v || null;
    else out[k] = v;
  }
  return out;
}

export function stripEmployee(ctx: Ctx, e: Record<string, unknown>) {
  if (!can(ctx.user, 'employees.sensitive')) SENSITIVE_EMPLOYEE_FIELDS.forEach((f) => delete e[f]);
  if (!can(ctx.user, 'salary.view')) SALARY_FIELDS.forEach((f) => delete e[f]);
  return e;
}

/** Generate the lifelong unique employee number. Never reused, never changed (even on transfer). */
export async function generateMatricule(db: TenantDb | Prisma.TransactionClient): Promise<string> {
  const prefix = await getSetting(db as TenantDb, 'employee.matriculePrefix', 'S3');
  const n = await nextSequence(db, 'matricule');
  return `${prefix}${String(n).padStart(6, '0')}`;
}

@Injectable()
export class EmployeesService {
  constructor(private audit: AuditService) {}

  async assertOrg(db: TenantDb | Prisma.TransactionClient, data: Record<string, unknown>) {
    if (data.establishmentId) {
      const est = await db.establishment.findUnique({ where: { id: data.establishmentId as string } });
      if (!est) throw new DomainError('INVALID_REFERENCE', 'Unknown establishment', 400);
      if (data.companyId && est.companyId !== data.companyId) throw new DomainError('ORG_MISMATCH', 'Establishment does not belong to the company', 400);
      if (data.departmentId) {
        const dep = await db.department.findUnique({ where: { id: data.departmentId as string } });
        if (!dep || dep.establishmentId !== est.id) throw new DomainError('ORG_MISMATCH', 'Department does not belong to the establishment', 400);
      }
    }
  }

  private assertWriteAllowed(ctx: Ctx, input: Record<string, unknown>) {
    if (!can(ctx.user, 'employees.sensitive') && SENSITIVE_EMPLOYEE_FIELDS.some((f) => input[f] !== undefined)) throw forbidden('Sensitive fields require employees.sensitive');
    if (!can(ctx.user, 'salary.view') && input.baseSalary !== undefined) throw forbidden('Remuneration requires salary.view');
    const sc = ctx.user.scope;
    if (sc.companyIds.length && input.companyId && !sc.companyIds.includes(input.companyId as string)) throw forbidden('Outside your data scope');
    if (sc.establishmentIds.length && input.establishmentId && !sc.establishmentIds.includes(input.establishmentId as string)) throw forbidden('Outside your data scope');
  }

  /** Duplicate identity guard: same name + birth date, or same ID document number. */
  async findDuplicates(db: TenantDb, input: { lastName?: string; firstName?: string; birthDate?: string | null; idDocNumber?: string | null }, excludeId?: string) {
    const or: Prisma.EmployeeWhereInput[] = [];
    if (input.idDocNumber) or.push({ idDocNumber: input.idDocNumber });
    if (input.lastName && input.firstName && input.birthDate) or.push({ lastName: { equals: input.lastName, mode: 'insensitive' }, firstName: { equals: input.firstName, mode: 'insensitive' }, birthDate: d(input.birthDate) });
    if (!or.length) return [];
    return db.employee.findMany({ where: { OR: or, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, matricule: true, lastName: true, firstName: true } });
  }

  async create(ctx: Ctx, body: unknown, opts: { allowDuplicate?: boolean; tx?: Prisma.TransactionClient; candidateId?: string } = {}) {
    const input = parse(CreateEmployee, body) as Record<string, unknown>;
    this.assertWriteAllowed(ctx, input);
    const db = opts.tx ?? ctx.db;
    await this.assertOrg(db, input);
    if (!opts.allowDuplicate) {
      const dups = await this.findDuplicates(ctx.db, input as never);
      if (dups.length) throw new DomainError('DUPLICATE_IDENTITY', 'An employee with the same identity already exists', 409, dups);
    }
    const run = async (tx: Prisma.TransactionClient) => {
      const matricule = await generateMatricule(tx);
      const emp = await tx.employee.create({ data: { ...(toData(input) as Prisma.EmployeeUncheckedCreateInput), matricule, candidateId: opts.candidateId } });
      await tx.employeeHistory.create({ data: { employeeId: emp.id, kind: 'HIRE', effectiveDate: emp.hireDate, newValues: { matricule, companyId: emp.companyId, establishmentId: emp.establishmentId, departmentId: emp.departmentId, positionId: emp.positionId }, createdBy: ctx.user.name } });
      return emp;
    };
    const emp = opts.tx ? await run(opts.tx) : await ctx.db.$transaction(run);
    await this.audit.log(ctx, 'CREATE', 'employee', emp.id, null, { ...input, matricule: emp.matricule });
    return emp;
  }

  async get(ctx: Ctx, id: string) {
    const e = await ctx.db.employee.findFirst({ where: { id, ...employeeScope(ctx.user) } });
    if (!e) throw notFound('Employee');
    return e;
  }

  async update(ctx: Ctx, id: string, body: unknown) {
    const input = parse(UpdateEmployee, body) as Record<string, unknown>;
    if ('matricule' in (body as object)) throw new DomainError('MATRICULE_IMMUTABLE', 'The employee number cannot be changed', 400);
    this.assertWriteAllowed(ctx, input);
    const old = await this.get(ctx, id);
    if (old.status === 'EXITED') throw new DomainError('EMPLOYEE_EXITED', 'Exited employees are archived and read-only', 409);
    const merged = { companyId: old.companyId, establishmentId: old.establishmentId, departmentId: old.departmentId, ...input };
    await this.assertOrg(ctx.db, merged);
    const data = toData(input);
    const { o, n, changed } = diff(old as unknown as Record<string, unknown>, data);
    if (!changed) return old;
    const effective = input.effectiveDate ? d(input.effectiveDate as string) : d(new Date());
    const updated = await ctx.db.$transaction(async (tx) => {
      const u = await tx.employee.update({ where: { id }, data });
      const assignKeys = Object.keys(n).filter((k) => ASSIGNMENT_FIELDS.includes(k));
      if (assignKeys.length) {
        const kind = assignKeys.some((k) => ['companyId', 'establishmentId', 'departmentId'].includes(k)) ? 'TRANSFER' : 'POSITION_CHANGE';
        await tx.employeeHistory.create({ data: { employeeId: id, kind, effectiveDate: effective, oldValues: pick(o, assignKeys) as object, newValues: pick(n, assignKeys) as object, reason: input.reason as string, createdBy: ctx.user.name } });
      }
      if ('baseSalary' in n) await tx.employeeHistory.create({ data: { employeeId: id, kind: 'SALARY_CHANGE', effectiveDate: effective, oldValues: { baseSalary: o.baseSalary } as object, newValues: { baseSalary: n.baseSalary } as object, reason: input.reason as string, createdBy: ctx.user.name } });
      if ('status' in n) await tx.employeeHistory.create({ data: { employeeId: id, kind: 'STATUS_CHANGE', effectiveDate: effective, oldValues: { status: o.status } as object, newValues: { status: n.status } as object, reason: input.reason as string, createdBy: ctx.user.name } });
      const other = Object.keys(n).filter((k) => !ASSIGNMENT_FIELDS.includes(k) && k !== 'baseSalary' && k !== 'status');
      if (other.length) await tx.employeeHistory.create({ data: { employeeId: id, kind: 'UPDATE', effectiveDate: effective, oldValues: pick(o, other) as object, newValues: pick(n, other) as object, reason: input.reason as string, createdBy: ctx.user.name } });
      return u;
    });
    await this.audit.log(ctx, 'UPDATE', 'employee', id, o, n, input.reason as string);
    return updated;
  }

  async transfer(ctx: Ctx, id: string, body: unknown) {
    const input = parse(Transfer, body);
    return this.update(ctx, id, input);
  }

  async profile(ctx: Ctx, id: string) {
    const e = await this.get(ctx, id);
    const db = ctx.db;
    const salary = can(ctx.user, 'salary.view');
    const [company, establishment, department, position, category, manager, contracts, history, documents, absences, events, leaveBalances, leaveRequests, training, certifications, competencies, reviews, disciplinary, departures, payslips, fixedElements, onboarding, overtime, assignments, trainingNeeds] = await Promise.all([
      db.company.findUnique({ where: { id: e.companyId }, select: { code: true, name: true } }),
      db.establishment.findUnique({ where: { id: e.establishmentId }, select: { code: true, name: true } }),
      e.departmentId ? db.department.findUnique({ where: { id: e.departmentId }, select: { code: true, name: true } }) : null,
      e.positionId ? db.position.findUnique({ where: { id: e.positionId }, select: { code: true, title: true } }) : null,
      e.categoryId ? db.professionalCategory.findUnique({ where: { id: e.categoryId }, select: { code: true, name: true } }) : null,
      e.managerId ? db.employee.findUnique({ where: { id: e.managerId }, select: { id: true, matricule: true, lastName: true, firstName: true } }) : null,
      can(ctx.user, 'contracts.view') ? db.contract.findMany({ where: { employeeId: id }, orderBy: { startDate: 'desc' }, include: { contractType: { select: { code: true, name: true } }, amendments: true } }) : [],
      db.employeeHistory.findMany({ where: { employeeId: id }, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }] }),
      can(ctx.user, 'documents.view') ? db.document.findMany({ where: { employeeId: id, archived: false, ...(can(ctx.user, 'employees.sensitive') ? {} : { confidential: false }) }, orderBy: { createdAt: 'desc' } }) : [],
      db.absence.findMany({ where: { employeeId: id }, orderBy: { date: 'desc' }, take: 50, include: { absenceType: { select: { code: true, name: true } } } }),
      can(ctx.user, 'attendance.view') ? db.attendanceEvent.findMany({ where: { employeeId: id }, orderBy: [{ date: 'desc' }, { actualTime: 'desc' }], take: 50 }) : [],
      db.leaveBalance.findMany({ where: { employeeId: id }, include: { leaveType: { select: { code: true, name: true } } }, orderBy: { year: 'desc' } }),
      db.leaveRequest.findMany({ where: { employeeId: id }, include: { leaveType: { select: { code: true, name: true } } }, orderBy: { startDate: 'desc' }, take: 30 }),
      db.trainingAttendance.findMany({ where: { employeeId: id }, include: { session: { select: { title: true, startDate: true, endDate: true, status: true } } } }),
      db.certification.findMany({ where: { employeeId: id }, orderBy: { expiresAt: 'asc' } }),
      db.employeeCompetency.findMany({ where: { employeeId: id }, include: { competency: { select: { code: true, name: true, category: true } } } }),
      db.performanceReview.findMany({ where: { employeeId: id }, orderBy: { year: 'desc' } }),
      can(ctx.user, 'hradmin.view') ? db.disciplinaryRecord.findMany({ where: { employeeId: id }, orderBy: { date: 'desc' } }) : [],
      db.departure.findMany({ where: { employeeId: id } }),
      salary && can(ctx.user, 'payroll.view') ? db.payslip.findMany({ where: { employeeId: id }, orderBy: { calculatedAt: 'desc' }, take: 24, include: { period: { select: { code: true, status: true } } } }) : [],
      salary ? db.employeeFixedElement.findMany({ where: { employeeId: id } }) : [],
      db.onboardingTask.findMany({ where: { employeeId: id }, orderBy: { dueDate: 'asc' } }),
      db.overtime.findMany({ where: { employeeId: id }, orderBy: { date: 'desc' }, take: 30 }),
      can(ctx.user, 'planning.view') ? db.scheduleAssignment.findMany({ where: { employeeId: id, date: { gte: d(new Date(Date.now() - 14 * 86400000)) } }, orderBy: { startAt: 'asc' }, take: 60, include: { post: { select: { code: true, name: true } } } }) : [],
      db.trainingNeed.findMany({ where: { employeeId: id, status: { notIn: ['DONE', 'REJECTED'] } }, orderBy: { createdAt: 'desc' } }),
    ]);
    if (!salary) {
      contracts.forEach((c) => { (c as Record<string, unknown>).baseSalary = undefined; c.amendments.forEach((a) => ((a as Record<string, unknown>).newSalary = undefined)); });
      departures.forEach((x) => { const r = x as Record<string, unknown>; r.indemnityAmount = r.leaveCompensation = r.finalSettlement = r.calculationDetail = r.noticeAmount = r.noticeRetainedAmount = r.retirementAmount = r.otherAmount = undefined; });
      history.forEach((h) => { if (h.kind === 'SALARY_CHANGE') { h.oldValues = null; h.newValues = null; } });
    }
    if (!can(ctx.user, 'employees.sensitive')) history.forEach((h) => { if (h.kind === 'UPDATE') { h.oldValues = null; h.newValues = null; } });
    const employee = stripEmployee(ctx, serialize(e, DATE_ONLY) as Record<string, unknown>);
    await this.audit.log(ctx, 'VIEW_PROFILE', 'employee', id);
    return serialize({
      employee, org: { company, establishment, department, position, category, manager },
      contracts, history, documents, absences, events, leaveBalances, leaveRequests, training, certifications, competencies, reviews, disciplinary, departures, payslips, fixedElements, onboarding, overtime, assignments, trainingNeeds,
      today: ymd(new Date()),
    }, DATE_ONLY);
  }
}

function pick(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}

@ApiTags('employees')
@Controller('employees')
export class EmployeesController {
  constructor(private svc: EmployeesService) {}

  @Post() @Perm('employees.create')
  async create(@C() ctx: Ctx, @Body() body: Record<string, unknown>) {
    const e = await this.svc.create(ctx, body, { allowDuplicate: body?.confirmDuplicate === true });
    return { id: e.id, matricule: e.matricule };
  }

  @Post('check-duplicates') @Perm('employees.view')
  checkDup(@C() ctx: Ctx, @Body() body: Record<string, string>) {
    return this.svc.findDuplicates(ctx.db, body, body.excludeId);
  }

  @Get('expiring-documents') @Perm('employees.view')
  expiring(@C() ctx: Ctx, @Query('days') days?: string) { return expiringDocuments(ctx.db, Math.min(365, parseInt(days || '60', 10) || 60), { sensitive: can(ctx.user, 'employees.sensitive'), scope: employeeScope(ctx.user) }); }

  @Get(':id') @Perm('employees.view')
  async get(@C() ctx: Ctx, @Param('id') id: string) {
    return stripEmployee(ctx, serialize(await this.svc.get(ctx, id), DATE_ONLY) as Record<string, unknown>);
  }

  /** Employee photo (document of category PHOTO referenced by photoDocumentId), served inline and not audited per view. */
  @Get(':id/photo') @Perm('employees.view')
  async photo(@C() ctx: Ctx, @Param('id') id: string, @Res() res: Response) {
    const e = await ctx.db.employee.findFirst({ where: { id, ...employeeScope(ctx.user) }, select: { photoDocumentId: true } });
    const doc = e?.photoDocumentId ? await ctx.db.document.findUnique({ where: { id: e.photoDocumentId } }) : null;
    if (!doc || doc.employeeId !== id || !/^image\/(png|jpeg|webp)$/.test(doc.mimeType) || doc.storagePath.startsWith('db:')) throw notFound('Photo');
    res.set({ 'Content-Type': doc.mimeType, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(await fs.readFile(doc.storagePath));
  }

  @Get(':id/profile') @Perm('employees.view')
  profile(@C() ctx: Ctx, @Param('id') id: string) {
    return this.svc.profile(ctx, id);
  }

  @Patch(':id') @Perm('employees.update')
  async update(@C() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const { confirmDuplicate: _c, ...rest } = (body || {}) as Record<string, unknown>;
    return stripEmployee(ctx, serialize(await this.svc.update(ctx, id, rest), DATE_ONLY) as Record<string, unknown>);
  }

  @Post(':id/transfer') @Perm('employees.update')
  async transfer(@C() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    return stripEmployee(ctx, serialize(await this.svc.transfer(ctx, id, body), DATE_ONLY) as Record<string, unknown>);
  }
}
