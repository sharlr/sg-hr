import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { C, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { addDays, addMonths, d, ymd } from '../common/dates';
import { DATE_ONLY, serialize } from '../resources/resource.service';
import { EmployeesService } from './employees';
import { getSetting, nextSequence, notifyRoles, TRAINING_LABELS, TRAININGS } from './shared';

/** Allowed status transitions of an application. */
export const TRANSITIONS: Record<string, string[]> = {
  // client workflow: dépôt → sélection dossier → entretien → tests écrits → formations (base, EPI, PS) → embauche
  RECEIVED: ['PRESELECTED', 'REJECTED', 'PENDING'],
  PENDING: ['PRESELECTED', 'REJECTED'],
  PRESELECTED: ['INTERVIEW', 'REJECTED', 'PENDING'],
  INTERVIEW: ['WRITTEN_TEST', 'REJECTED', 'PENDING'],
  WRITTEN_TEST: ['TRAINING', 'REJECTED', 'PENDING'],
  TRAINING: ['HIRED', 'REJECTED', 'PENDING'],
  // statuses of the previous workflow, kept so existing applications can move on
  EVALUATED: ['WRITTEN_TEST', 'TRAINING', 'REJECTED', 'PENDING'],
  SELECTED: ['TRAINING', 'APPROVED', 'REJECTED'],
  APPROVED: ['HIRED', 'REJECTED'],
  REJECTED: ['PENDING'],
  HIRED: [],
};

const Apply = z.object({ candidateId: z.string().uuid(), requisitionId: z.string().uuid().nullable().optional(), notes: z.string().optional() });
const Progress = z.object({ testScore: z.coerce.number().int().min(0).max(20).nullable().optional(), testDate: zDate.nullable().optional(), trainings: z.object({ BASE: zDate.nullable().optional(), EPI: zDate.nullable().optional(), PS: zDate.nullable().optional() }).optional() });
const Transition = z.object({ to: z.string(), comment: z.string().max(2000).optional(), score: z.coerce.number().int().min(0).max(100).optional() });
const Convert = z.object({
  companyId: z.string().uuid(), establishmentId: z.string().uuid(), departmentId: z.string().uuid().nullable().optional(),
  positionId: z.string().uuid().nullable().optional(), categoryId: z.string().uuid().nullable().optional(), managerId: z.string().uuid().nullable().optional(),
  contractTypeId: z.string().uuid(), startDate: zDate, endDate: zDate.nullable().optional(), baseSalary: z.coerce.number().min(0), weeklyHours: z.coerce.number().min(1).max(72).default(48),
  bankName: z.string().optional(), bankAccount: z.string().optional(), idDocType: z.string().optional(), idDocNumber: z.string().optional(),
});

@Injectable()
export class RecruitmentService {
  constructor(private audit: AuditService, private employees: EmployeesService) {}

  async apply(ctx: Ctx, body: unknown) {
    const dto = parse(Apply, body);
    const exists = await ctx.db.application.findFirst({ where: { candidateId: dto.candidateId, requisitionId: dto.requisitionId ?? null, status: { notIn: ['REJECTED', 'HIRED'] } } });
    if (exists) throw new DomainError('DUPLICATE_APPLICATION', 'An open application already exists for this candidate and requisition', 409);
    const a = await ctx.db.application.create({ data: { candidateId: dto.candidateId, requisitionId: dto.requisitionId ?? null, notes: dto.notes, ownerUserId: ctx.user.id, history: { create: { toStatus: 'RECEIVED', by: ctx.user.name } } } });
    await this.audit.log(ctx, 'CREATE', 'application', a.id, null, dto);
    return a;
  }

  async transition(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Transition, body);
    const a = await ctx.db.application.findUnique({ where: { id } });
    if (!a) throw notFound('Application');
    if (dto.to === 'HIRED') throw new DomainError('USE_CONVERSION', 'Use the conversion workflow to hire a candidate', 400);
    if (!TRANSITIONS[a.status]?.includes(dto.to)) throw new DomainError('INVALID_TRANSITION', `Cannot move from ${a.status} to ${dto.to}`, 409);
    if (dto.to === 'APPROVED' && !ctx.user.perms.has('*') && !ctx.user.perms.has('recruitment.validate') && !ctx.user.perms.has('recruitment.*')) throw new DomainError('FORBIDDEN', 'Approval requires recruitment.validate', 403);
    const u = await ctx.db.application.update({
      where: { id },
      data: { status: dto.to, score: dto.score ?? a.score, decidedAt: ['APPROVED', 'REJECTED'].includes(dto.to) ? new Date() : a.decidedAt, history: { create: { fromStatus: a.status, toStatus: dto.to, comment: dto.comment, by: ctx.user.name } } },
    });
    await this.audit.log(ctx, 'TRANSITION', 'application', id, { status: a.status }, { status: dto.to }, dto.comment);
    return u;
  }

  async invite(ctx: Ctx, interviewId: string) {
    const i = await ctx.db.interview.findUnique({ where: { id: interviewId }, include: { application: { include: { candidate: true } } } });
    if (!i) throw notFound('Interview');
    await ctx.db.interview.update({ where: { id: interviewId }, data: { invitationSent: true } });
    if (i.application.status === 'PRESELECTED') await this.transition(ctx, i.applicationId, { to: 'INTERVIEW', comment: 'Invitation sent' });
    const c = i.application.candidate;
    const text = `Madame, Monsieur ${c.lastName}, nous avons le plaisir de vous inviter à un entretien le ${i.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')} UTC (${i.location ?? 'nos locaux'}).`;
    await this.audit.log(ctx, 'INVITE', 'interview', interviewId, null, { to: c.email, text });
    return { ok: true, invitation: text, to: c.email };
  }

  async pipeline(ctx: Ctx, requisitionId?: string) {
    const rows = await ctx.db.application.findMany({
      where: requisitionId ? { requisitionId } : {},
      include: { candidate: { select: { id: true, firstName: true, lastName: true, occupation: true, experienceYears: true, email: true, phone: true, skills: true, domains: true, education: true, languages: true, drivingLicense: true, availability: true, source: true, notes: true, gender: true, birthDate: true, birthPlace: true, nationality: true, maritalStatus: true, idNumber: true, jobSeekerNumber: true, address: true, trainingAttendance: { where: { session: { kind: { not: null }, status: { not: 'CANCELLED' } } }, select: { result: true, session: { select: { kind: true, title: true, startDate: true, status: true } } } } } }, requisition: { select: { reference: true, title: true } }, interviews: { orderBy: { scheduledAt: 'desc' } }, history: { orderBy: { at: 'desc' } } },
      orderBy: { updatedAt: 'desc' },
      take: 500,
    });
    return serialize(rows, DATE_ONLY);
  }

  /** Written test result and training completion dates. */
  async progress(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(Progress, body);
    const a = await ctx.db.application.findUnique({ where: { id } });
    if (!a) throw notFound('Application');
    const trainings = dto.trainings ? { ...((a.trainings ?? {}) as object), ...dto.trainings } : undefined;
    const u = await ctx.db.application.update({ where: { id }, data: { ...(dto.testScore !== undefined ? { testScore: dto.testScore } : {}), ...(dto.testDate !== undefined ? { testDate: dto.testDate ? d(dto.testDate) : null } : {}), ...(trainings ? { trainings } : {}) } });
    await this.audit.log(ctx, 'UPDATE', 'application', id, { testScore: a.testScore, trainings: a.trainings }, dto);
    return serialize(u, DATE_ONLY);
  }

  /** Candidate → employee + contract + onboarding, in one transaction, without re-keying. Possible at any step; trainings not done yet become training needs of the employee. */
  async convert(ctx: Ctx, applicationId: string, body: unknown) {
    const dto = parse(Convert, body);
    const app = await ctx.db.application.findUnique({ where: { id: applicationId }, include: { candidate: true } });
    if (!app) throw notFound('Application');
    if (['REJECTED', 'HIRED'].includes(app.status)) throw new DomainError('INVALID_STATE', 'Closed application', 409);
    const done = (app.trainings ?? {}) as Record<string, string | null>;
    const missing = TRAININGS.filter((k) => !done[k]);
    const c = app.candidate;
    const exists = await ctx.db.employee.findUnique({ where: { candidateId: c.id } });
    if (exists) throw new DomainError('ALREADY_CONVERTED', `Candidate already converted (${exists.matricule})`, 409);
    const type = await ctx.db.contractType.findUnique({ where: { id: dto.contractTypeId } });
    if (!type) throw new DomainError('INVALID_REFERENCE', 'Unknown contract type', 400);
    if (type.requiresEndDate && !dto.endDate) throw new DomainError('END_DATE_REQUIRED', `Contract type ${type.code} requires an end date`, 400);
    const tasks = await getSetting<string[]>(ctx.db, 'onboarding.defaultTasks', ['Remise du badge et de la tenue', 'Visite médicale d\'embauche', 'Formation sécurité site', 'Ouverture du dossier CNSS', 'Signature du contrat']);

    const result = await ctx.db.$transaction(async (tx) => {
      const emp = await this.employees.create(ctx, {
        lastName: c.lastName, firstName: c.firstName, gender: c.gender ?? undefined, birthDate: c.birthDate ? ymd(c.birthDate) : undefined, birthPlace: c.birthPlace ?? undefined,
        nationality: c.nationality ?? undefined, email: c.email ?? undefined, phone: c.phone ?? undefined, address: c.address ?? undefined, maritalStatus: (c.maritalStatus as never) ?? undefined,
        educationLevel: c.education ?? undefined, languages: c.languages ?? undefined, drivingLicense: c.drivingLicense ?? undefined,
        companyId: dto.companyId, establishmentId: dto.establishmentId, departmentId: dto.departmentId, positionId: dto.positionId, categoryId: dto.categoryId, managerId: dto.managerId,
        hireDate: dto.startDate, baseSalary: dto.baseSalary, bankName: dto.bankName, bankAccount: dto.bankAccount, idDocType: dto.idDocType ?? (c.idNumber ? 'CNI' : undefined), idDocNumber: dto.idDocNumber ?? c.idNumber ?? undefined,
      }, { tx, allowDuplicate: false, candidateId: c.id });
      const n = await nextSequence(tx, 'contract');
      const contract = await tx.contract.create({
        data: {
          reference: `CTR-${new Date().getUTCFullYear()}-${String(n).padStart(5, '0')}`, employeeId: emp.id, contractTypeId: type.id, startDate: d(dto.startDate), endDate: dto.endDate ? d(dto.endDate) : null,
          probationEndDate: type.defaultProbationDays ? addDays(d(dto.startDate), type.defaultProbationDays - 1) : null, baseSalary: dto.baseSalary, weeklyHours: dto.weeklyHours, status: 'ACTIVE',
        },
      });
      // trainings follow the person: enrolments, certifications obtained, and what remains to be organised
      const sessions = await tx.trainingAttendance.findMany({ where: { candidateId: c.id, session: { status: 'COMPLETED' } }, include: { session: { include: { provider: true } } } });
      await tx.trainingAttendance.updateMany({ where: { candidateId: c.id }, data: { employeeId: emp.id } });
      for (const k of TRAININGS) {
        const at = done[k];
        if (!at) { await tx.trainingNeed.create({ data: { employeeId: emp.id, topic: TRAINING_LABELS[k], priority: 'HIGH', status: 'APPROVED', planYear: new Date().getUTCFullYear(), notes: 'Formation obligatoire non effectuée avant l’embauche' } }); continue; }
        const s = sessions.find((x) => x.session.kind === k && ymd(x.session.endDate) === at)?.session;
        await tx.certification.create({ data: { employeeId: emp.id, name: s?.certificationName || TRAINING_LABELS[k], issuer: s?.provider?.name, issuedAt: d(at), expiresAt: s?.validityMonths ? addMonths(d(at), s.validityMonths) : null } });
      }
      await tx.onboardingTask.createMany({ data: tasks.map((title, idx) => ({ employeeId: emp.id, title, dueDate: addDays(d(dto.startDate), idx < 2 ? 0 : 7) })) });
      await tx.candidate.update({ where: { id: c.id }, data: { status: 'HIRED' } });
      await tx.application.update({ where: { id: applicationId }, data: { status: 'HIRED', history: { create: { fromStatus: app.status, toStatus: 'HIRED', comment: `${emp.matricule}${missing.length ? ` — formations restant à faire : ${missing.join(', ')}` : ''}`, by: ctx.user.name } } } });
      await tx.document.updateMany({ where: { ownerType: 'CANDIDATE', ownerId: c.id }, data: { employeeId: emp.id } });
      return { employeeId: emp.id, matricule: emp.matricule, contractId: contract.id, contractRef: contract.reference };
    });
    await notifyRoles(ctx.db, ['HR_MANAGER', 'HR_OFFICER', 'PLANNER', 'PAYROLL_MANAGER'], 'Nouvelle embauche', `${c.lastName} ${c.firstName} — ${result.matricule} (contrat ${result.contractRef})`, `/hr/employees/${result.employeeId}`);
    await this.audit.log(ctx, 'CONVERT_CANDIDATE', 'application', applicationId, null, result);
    return result;
  }
}

@ApiTags('recruitment')
@Controller('recruitment')
export class RecruitmentController {
  constructor(private svc: RecruitmentService) {}
  @Get('pipeline') @Perm('recruitment.view') pipeline(@C() ctx: Ctx, @Query('requisitionId') r?: string) { return this.svc.pipeline(ctx, r); }
  @Get('transitions') @Perm('recruitment.view') transitions() { return TRANSITIONS; }
  @Post('applications') @Perm('recruitment.create') apply(@C() ctx: Ctx, @Body() b: unknown) { return this.svc.apply(ctx, b); }
  @Post('applications/:id/transition') @Perm('recruitment.update') transition(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.transition(ctx, id, b); }
  @Post('applications/:id/progress') @Perm('recruitment.update') progress(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.progress(ctx, id, b); }
  @Post('applications/:id/convert') @Perm('recruitment.validate') convert(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.convert(ctx, id, b); }
  @Post('interviews/:id/invite') @Perm('recruitment.update') invite(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.invite(ctx, id); }
}
