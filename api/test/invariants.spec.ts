/**
 * Mandatory acceptance tests (cahier des charges section K) for the client-critical invariants.
 * Runs against a real PostgreSQL database provisioned per test run (database-per-tenant).
 */
import { makeTenant, org, TestTenant } from './helpers';
import { AuditService } from '../src/common/audit.service';
import { AttendanceService } from '../src/modules/attendance';
import { QualificationService, transmitToPayroll } from '../src/modules/qualification';
import { calculatePeriod } from '../src/modules/payroll-engine';
import { PlanningService } from '../src/modules/planning';
import { applyImport } from '../src/modules/imports-apply';
import { ReportsService } from '../src/modules/reports';
import { populationWhere } from '../src/modules/shared';

let tt: TestTenant;
let o: Awaited<ReturnType<typeof org>>;
const audit = new AuditService();
const attendance = new AttendanceService(audit);
const qualification = new QualificationService(audit);
const planning = new PlanningService(audit);

beforeAll(async () => {
  tt = await makeTenant();
  o = await org(tt);
});
afterAll(async () => { await tt?.cleanup(); });

async function period(code: string) {
  const [y, m] = code.split('-').map(Number);
  return tt.db.payrollPeriod.create({ data: { code, startDate: new Date(Date.UTC(y, m - 1, 1)), endDate: new Date(Date.UTC(y, m, 0)) } });
}
async function shift(employeeId: string, date: string, start = '06:00', end = '18:00') {
  return planning.create(tt.ctx, { employeeId, postId: o.post.id, date, startTime: start, endTime: end, force: true }) as unknown as Promise<{ id: string }>;
}

describe('Unique employee repository', () => {
  it('keeps the same unique employee number after a transfer', async () => {
    const e = await o.employee();
    await o.svc.transfer(tt.ctx, e.id, { effectiveDate: '2026-02-01', establishmentId: o.est2.id, departmentId: null, reason: 'Mutation test' });
    const after = await tt.db.employee.findUniqueOrThrow({ where: { id: e.id } });
    expect(after.matricule).toBe(e.matricule);
    expect(after.establishmentId).toBe(o.est2.id);
    const hist = await tt.db.employeeHistory.findMany({ where: { employeeId: e.id, kind: 'TRANSFER' } });
    expect(hist).toHaveLength(1);
    await expect(o.svc.update(tt.ctx, e.id, { matricule: 'X' } as never)).rejects.toMatchObject({ response: { error: 'MATRICULE_IMMUTABLE' } });
    await expect(tt.db.employee.update({ where: { id: (await o.employee()).id }, data: { matricule: e.matricule } })).rejects.toThrow();
  });
});

describe('Payroll contract gate & planning independence', () => {
  it('blocks payroll without a valid period-covering contract, and pays employees without any schedule', async () => {
    const p = await period('2026-03');
    const noContract = await o.employee({ withContract: false });
    const noSchedule = await o.employee({ salary: 120000 }); // contract but never planned
    await calculatePeriod(tt.db, p.id, 'test');
    expect(await tt.db.payslip.findUnique({ where: { periodId_employeeId: { periodId: p.id, employeeId: noContract.id } } })).toBeNull();
    const anomaly = await tt.db.payrollAnomaly.findFirst({ where: { periodId: p.id, employeeId: noContract.id, type: 'NO_VALID_CONTRACT' } });
    expect(anomaly?.severity).toBe('CRITICAL');
    const slip = await tt.db.payslip.findUniqueOrThrow({ where: { periodId_employeeId: { periodId: p.id, employeeId: noSchedule.id } } });
    expect(Number(slip.baseSalary)).toBe(120000);
    expect(Number(slip.net)).toBeGreaterThan(0);
    // planning and attendance remain possible for the employee without contract
    const s = await shift(noContract.id, '2026-03-10');
    expect(s.id).toBeDefined();
  });
});

describe('Physical attendance control', () => {
  it('allows multiple events for one employee on the same day', async () => {
    const e = await o.employee();
    const s = await shift(e.id, '2026-04-02');
    for (const [type, time] of [['ARRIVAL', '06:02'], ['DEPARTURE', '10:00'], ['ARRIVAL', '11:00'], ['DEPARTURE', '18:05']]) {
      await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-04-02', type, time });
    }
    expect(await tt.db.attendanceEvent.count({ where: { employeeId: e.id, date: new Date('2026-04-02T00:00:00Z') } })).toBe(4);
  });

  it('recording an absence or evacuation never changes the planned shift', async () => {
    const e = await o.employee();
    const s = await shift(e.id, '2026-04-03');
    const before = await tt.db.scheduleAssignment.findUniqueOrThrow({ where: { id: s.id } });
    await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-04-03', type: 'ABSENCE_OBSERVED' });
    const after = await tt.db.scheduleAssignment.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.startAt.getTime()).toBe(before.startAt.getTime());
    expect(after.endAt.getTime()).toBe(before.endAt.getTime());
    expect(after.status).toBe(before.status);
    // and the database refuses to re-time a shift with recorded facts
    await expect(tt.db.scheduleAssignment.update({ where: { id: s.id }, data: { endAt: new Date(before.endAt.getTime() - 3600000) } })).rejects.toThrow(/SHIFT_HAS_FACTS/);
  });

  it('a replacement does not erase the original absence (two separate linked facts)', async () => {
    const absent = await o.employee();
    const repl = await o.employee();
    const s = await shift(absent.id, '2026-04-04');
    await attendance.record(tt.ctx, { employeeId: absent.id, assignmentId: s.id, date: '2026-04-04', type: 'ABSENCE_OBSERVED' });
    const absBefore = await tt.db.absence.findFirstOrThrow({ where: { assignmentId: s.id } });
    const r = (await attendance.replace(tt.ctx, { assignmentId: s.id, replacementEmployeeId: repl.id, start: '06:30', end: '18:00' })) as { absenceId: string };
    const absAfter = await tt.db.absence.findUniqueOrThrow({ where: { id: absBefore.id } });
    expect(r.absenceId).toBe(absBefore.id);
    expect(absAfter.status).toBe('OBSERVED');
    expect(absAfter.employeeId).toBe(absent.id);
    const presence = await tt.db.attendanceEvent.findFirstOrThrow({ where: { employeeId: repl.id, type: 'REPLACEMENT_PRESENCE' } });
    expect(presence.replacementId).toBeDefined();
    const sh = await tt.db.scheduleAssignment.findUniqueOrThrow({ where: { id: s.id } });
    expect(sh.employeeId).toBe(absent.id); // theoretical record preserved
  });
});

describe('HR qualification & payroll interface', () => {
  it('HR can enter an absence manually without any schedule, and duplicates are refused', async () => {
    const e = await o.employee();
    const t = await tt.db.absenceType.findUniqueOrThrow({ where: { code: 'ABS_INJ' } });
    expect(await tt.db.scheduleAssignment.count({ where: { employeeId: e.id } })).toBe(0);
    const a = (await qualification.manualAbsence(tt.ctx, { employeeId: e.id, date: '2026-05-05', absenceTypeId: t.id, hours: 8 })) as { status: string };
    expect(a.status).toBe('APPROVED');
    await expect(qualification.manualAbsence(tt.ctx, { employeeId: e.id, date: '2026-05-05', absenceTypeId: t.id })).rejects.toMatchObject({ response: { error: 'DUPLICATE_ABSENCE' } });
  });

  it('unvalidated absences / overtime never affect payroll; approved ones are integrated exactly once', async () => {
    const p = await period('2026-05');
    const e = await o.employee({ salary: 208000 }); // hourly = 1000 with HOURS_PER_MONTH 208
    const s = await shift(e.id, '2026-05-12');
    await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-05-12', type: 'ABSENCE_OBSERVED' });
    const ab = await tt.db.absence.findFirstOrThrow({ where: { assignmentId: s.id } });
    await tt.db.overtime.create({ data: { employeeId: e.id, date: new Date('2026-05-13T00:00:00Z'), plannedMinutes: 720, actualMinutes: 840, excessMinutes: 120, dayMinutes: 120, dedupKey: `${e.id}|2026-05-13` } });

    // not yet qualified / validated → nothing transmitted, payslip = base salary
    let r = await transmitToPayroll(tt.db, p.id, 'test');
    expect(await tt.db.payrollVariable.count({ where: { employeeId: e.id } })).toBe(0);
    await calculatePeriod(tt.db, p.id, 'test');
    let slip = await tt.db.payslip.findUniqueOrThrow({ where: { periodId_employeeId: { periodId: p.id, employeeId: e.id } } });
    expect(Number(slip.gross)).toBe(208000);

    // HR approves (unpaid) and validates overtime → integrated
    const inj = await tt.db.absenceType.findUniqueOrThrow({ where: { code: 'ABS_INJ' } });
    await qualification.qualifyAbsence(tt.ctx, ab.id, { decision: 'APPROVED', absenceTypeId: inj.id, justified: false, paid: false });
    const ot = await tt.db.overtime.findFirstOrThrow({ where: { employeeId: e.id } });
    await qualification.decideOvertime(tt.ctx, ot.id, { decision: 'APPROVED', treatment: 'PAYABLE' });
    r = await transmitToPayroll(tt.db, p.id, 'test');
    expect(r.created).toBe(2);
    // second transmission creates no duplicate
    r = await transmitToPayroll(tt.db, p.id, 'test');
    expect(r.created).toBe(0);
    expect(await tt.db.payrollVariable.count({ where: { employeeId: e.id } })).toBe(2);
    await tt.db.payrollPeriod.update({ where: { id: p.id }, data: { status: 'OPEN' } });
    await calculatePeriod(tt.db, p.id, 'test');
    slip = await tt.db.payslip.findUniqueOrThrow({ where: { periodId_employeeId: { periodId: p.id, employeeId: e.id } } });
    // 12h unpaid absence * 1000 = -12000 ; 2h OT day * 1000 * 1.25 = +2500
    expect(Number(slip.gross)).toBe(208000 - 12000 + 2500);
  });

  it('a PENDING (unapproved) variable is ignored by the payroll calculation', async () => {
    const p = await period('2026-06');
    const e = await o.employee({ salary: 100000 });
    await tt.db.payrollVariable.create({ data: { periodId: p.id, employeeId: e.id, rubricCode: 'PRIME_RDT', amount: 50000, source: 'IMPORT', status: 'PENDING', idempotencyKey: `T:${e.id}` } });
    await calculatePeriod(tt.db, p.id, 'test');
    const slip = await tt.db.payslip.findUniqueOrThrow({ where: { periodId_employeeId: { periodId: p.id, employeeId: e.id } } });
    expect(Number(slip.gross)).toBe(100000);
  });
});

describe('Payroll period lock', () => {
  it('a closed period cannot be edited without an audited reopen', async () => {
    const p = await period('2026-07');
    const e = await o.employee();
    await calculatePeriod(tt.db, p.id, 'test');
    await tt.db.payrollPeriod.update({ where: { id: p.id }, data: { status: 'CLOSED' } });
    const slip = await tt.db.payslip.findFirstOrThrow({ where: { periodId: p.id, employeeId: e.id } });
    await expect(tt.db.payslip.update({ where: { id: slip.id }, data: { net: 1 } })).rejects.toThrow(/PAYROLL_PERIOD_LOCKED/);
    await expect(tt.db.payrollVariable.create({ data: { periodId: p.id, employeeId: e.id, rubricCode: 'PRIME_RDT', amount: 1, source: 'MANUAL', status: 'APPROVED', idempotencyKey: `L:${e.id}` } })).rejects.toThrow(/PAYROLL_PERIOD_LOCKED/);
    await expect(tt.db.payslipLine.deleteMany({ where: { payslipId: slip.id } })).rejects.toThrow(/PAYROLL_PERIOD_LOCKED/);
    await expect(calculatePeriod(tt.db, p.id, 'test')).rejects.toMatchObject({ response: { error: 'PAYROLL_PERIOD_LOCKED' } });
    // audited reopen through the service
    const { PayrollService } = await import('../src/modules/payroll');
    const svc = new PayrollService(audit, { queues: {} } as never);
    await expect(svc.reopen(tt.ctx, p.id, { reason: 'short' })).rejects.toMatchObject({ response: { error: 'VALIDATION_FAILED' } });
    await svc.reopen(tt.ctx, p.id, { reason: 'Correction of an employee bonus after audit' });
    expect((await tt.db.payrollPeriod.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('REOPENED');
    const ev = await tt.db.auditEvent.findFirst({ where: { entity: 'payrollPeriod', entityId: p.id, action: 'REOPEN' } });
    expect(ev?.reason).toContain('Correction');
    await tt.db.payslip.update({ where: { id: slip.id }, data: { status: 'DRAFT' } }); // editable again
  });

  it('the audit trail is append-only', async () => {
    const a = await tt.db.auditEvent.findFirstOrThrow();
    await expect(tt.db.auditEvent.update({ where: { id: a.id }, data: { action: 'X' } })).rejects.toThrow(/AUDIT_APPEND_ONLY/);
    await expect(tt.db.auditEvent.delete({ where: { id: a.id } })).rejects.toThrow(/AUDIT_APPEND_ONLY/);
  });
});

describe('Bulk imports', () => {
  it('does not overwrite unrelated fields and reports duplicate / nonexistent matricules', async () => {
    const e = await o.employee();
    await tt.db.employee.update({ where: { id: e.id }, data: { phone: '+253 77 00 00 01', bankAccount: 'ACC-ORIGINAL', email: 'orig@test.invalid' } });
    const job = await tt.db.importJob.create({ data: { type: 'EMPLOYEES', fileName: 't.xlsx', fileHash: 'h1', headers: ['matricule', 'phone', 'bankAccount'], totalRows: 4 } });
    await tt.db.importRow.createMany({ data: [
      { jobId: job.id, rowNumber: 2, data: { matricule: e.matricule, phone: '+253 77 99 99 99', bankAccount: '' } },
      { jobId: job.id, rowNumber: 3, data: { matricule: e.matricule, phone: '+253 77 11 11 11', bankAccount: null } },
      { jobId: job.id, rowNumber: 4, data: { matricule: 'S3999999', phone: '1', bankAccount: null } },
      { jobId: job.id, rowNumber: 5, data: { matricule: '', phone: '1', bankAccount: null } },
    ] });
    const { ImportsService } = await import('../src/modules/imports');
    const svc = new ImportsService(audit, { enqueue: async () => ({ id: 'x' }) } as never);
    const v = await svc.validate(tt.ctx, job.id, { mapping: { matricule: 'matricule', phone: 'phone', bankAccount: 'bankAccount' } });
    expect(v).toEqual({ accepted: 1, rejected: 3 });
    const rows = await tt.db.importRow.findMany({ where: { jobId: job.id }, orderBy: { rowNumber: 'asc' } });
    expect(rows[1].errors.join()).toMatch(/DUPLICATE_IN_FILE/);
    expect(rows[2].errors).toContain('UNKNOWN_MATRICULE');
    expect(rows[3].errors).toContain('MISSING_MATRICULE');
    await applyImport(tt.db, job.id, 'test', undefined, ['*']);
    const after = await tt.db.employee.findUniqueOrThrow({ where: { id: e.id } });
    expect(after.phone).toBe('+253 77 99 99 99');
    expect(after.bankAccount).toBe('ACC-ORIGINAL'); // empty cell never overwrites
    expect(after.email).toBe('orig@test.invalid'); // unmapped field untouched
    expect(after.lastName).toBe(e.lastName);
  });

  it('payroll variable imports are idempotent (same key never duplicates)', async () => {
    const p = await period('2026-08');
    const e = await o.employee();
    for (const h of ['h2', 'h3']) {
      const job = await tt.db.importJob.create({ data: { type: 'PAYROLL_VARIABLES', fileName: `${h}.xlsx`, fileHash: h, periodId: p.id, headers: ['matricule', 'rubricCode', 'amount'], totalRows: 1 } });
      await tt.db.importRow.create({ data: { jobId: job.id, rowNumber: 2, data: { matricule: e.matricule, rubricCode: 'PRIME_RDT', amount: 5000 }, status: 'ACCEPTED' } });
      await applyImport(tt.db, job.id, 'test', undefined, ['*']);
    }
    expect(await tt.db.payrollVariable.count({ where: { periodId: p.id, employeeId: e.id } })).toBe(1);
  });
});

describe('Reporting population consistency', () => {
  it('the same filters return the same employee population across report paths', async () => {
    const reports = new ReportsService(audit);
    const f = { asOf: '2026-06-30', establishmentId: o.est1.id };
    const viaHeadcount = await reports.headcount(tt.ctx, f);
    const viaDashboard = (await reports.dashboard(tt.ctx, f)).hr.headcount;
    const viaPopulation = ((await reports.population(tt.ctx, f as never)) as { total: number }).total;
    const viaRule = await tt.db.employee.count({ where: populationWhere(tt.ctx.user, f) });
    expect(viaHeadcount).toBeGreaterThan(0);
    expect(new Set([viaHeadcount, viaDashboard, viaPopulation, viaRule]).size).toBe(1);
  });
});
