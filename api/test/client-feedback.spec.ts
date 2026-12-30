import { makeTenant, org, TestTenant } from './helpers';
import { AuditService } from '../src/common/audit.service';
import { AttendanceService, calculateOvertime } from '../src/modules/attendance';
import { PlanningService } from '../src/modules/planning';
import { RecruitmentService } from '../src/modules/recruitment';
import { QualificationService, transmitToPayroll } from '../src/modules/qualification';
import { calculatePeriod } from '../src/modules/payroll-engine';
import { ContractsService, probationDue, severanceIndemnity } from '../src/modules/contracts';
import { LeaveService, TrainingService } from '../src/modules/leave-training';

jest.setTimeout(180000);
let tt: TestTenant;
let o: Awaited<ReturnType<typeof org>>;
const audit = new AuditService();
const attendance = new AttendanceService(audit);
const planning = new PlanningService(audit);
const training = new TrainingService(audit);
const qualification = new QualificationService(audit);

beforeAll(async () => { tt = await makeTenant(); o = await org(tt); });
afterAll(async () => { await tt?.cleanup(); });

const shift = async (employeeId: string, date: string, startTime = '06:00', endTime = '14:00', postId: string | null = o.post.id) => (await planning.create(tt.ctx, { employeeId, date, startTime, endTime, postId })) as unknown as { id: string };
const row = async (date: string, id: string) => ((await attendance.day(tt.ctx, date)) as { rows: any[] }).rows.find((r) => r.id === id);
const code = (error: string) => ({ response: { error } });

describe('Control: every correction is taken into account', () => {
  it('a late arrival entered after the presence was validated replaces it, and can be corrected again', async () => {
    const e = await o.employee();
    const s = await shift(e.id, '2026-03-02');
    const ev = (type: string, time?: string) => attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-03-02', type, time, correct: true });
    await attendance.validate(tt.ctx, { assignmentIds: [s.id] });
    await ev('LATE_ARRIVAL', '07:30');
    expect((await row('2026-03-02', s.id)).comparison).toMatchObject({ arrival: '07:30', lateMinutes: 90 });
    await ev('LATE_ARRIVAL', '08:00');
    expect((await row('2026-03-02', s.id)).comparison).toMatchObject({ arrival: '08:00', lateMinutes: 120 });
    await ev('DEPARTURE', '18:00');
    await ev('DEPARTURE', '15:00');
    expect((await row('2026-03-02', s.id)).comparison.departure).toBe('15:00');
    await ev('ARRIVAL', '06:00');
    const r = await row('2026-03-02', s.id);
    expect(r.comparison).toMatchObject({ arrival: '06:00', lateMinutes: 0, departure: '15:00' });
    expect(r.events).toHaveLength(2);
    expect(await tt.db.attendanceEvent.count({ where: { assignmentId: s.id } })).toBe(6); // history kept
  });

  it('absence + replacement can be modified, withdrawn and entered again', async () => {
    const [e, r1, r2] = [await o.employee(), await o.employee(), await o.employee()];
    const s = await shift(e.id, '2026-03-03');
    const absent = () => attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-03-03', type: 'ABSENCE_OBSERVED', correct: true });
    await absent();
    const rep = (await attendance.replace(tt.ctx, { assignmentId: s.id, replacementEmployeeId: r1.id, start: '06:00', end: '14:00' })) as { replacement: { id: string } };
    await attendance.updateReplacement(tt.ctx, rep.replacement.id, { replacementEmployeeId: r2.id, start: '07:00', end: '14:00' });
    let x = await row('2026-03-03', s.id);
    expect(x.replacements).toMatchObject([{ replacementEmployeeId: r2.id, startLocal: '07:00' }]);
    expect(await tt.db.attendanceEvent.count({ where: { employeeId: r1.id } })).toBe(0);
    // the agent was in fact present: no absence and no replacement left
    await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-03-03', type: 'ARRIVAL', time: '06:00', correct: true });
    x = await row('2026-03-03', s.id);
    expect(x.comparison.absent).toBe(false);
    expect(x.replacements).toHaveLength(0);
    expect(await tt.db.absence.count({ where: { employeeId: e.id, status: { not: 'REJECTED' } } })).toBe(0);
    // absent again, then everything reset: back to "to check"
    await absent();
    expect((await row('2026-03-03', s.id)).comparison.absent).toBe(true);
    await attendance.reset(tt.ctx, s.id);
    expect((await row('2026-03-03', s.id)).events).toHaveLength(0);
    // a withdrawn replacement earns no hours
    await calculateOvertime(tt.db, '2026-03-02', '2026-03-03');
    expect(await tt.db.overtime.count({ where: { employeeId: { in: [r1.id, r2.id] } } })).toBe(0);
  });

  it('a late agent keeps the replacement of the first hours; what HR qualified is no longer changed by the controller', async () => {
    const [e, r1] = [await o.employee(), await o.employee()];
    const s = await shift(e.id, '2026-03-04');
    const ev = (type: string, time?: string) => attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-03-04', type, time, correct: true });
    await ev('ABSENCE_OBSERVED');
    await attendance.replace(tt.ctx, { assignmentId: s.id, replacementEmployeeId: r1.id, start: '06:00', end: '09:00' });
    await ev('LATE_ARRIVAL', '09:00');
    expect(await row('2026-03-04', s.id)).toMatchObject({ comparison: { absent: false, lateMinutes: 180 }, replacements: [{ replacementEmployeeId: r1.id }] });
    await ev('ABSENCE_OBSERVED');
    const ab = await tt.db.absence.findFirstOrThrow({ where: { assignmentId: s.id, status: 'OBSERVED' } });
    const t = await tt.db.absenceType.findUniqueOrThrow({ where: { code: 'ABS_INJ' } });
    await qualification.qualifyAbsence(tt.ctx, ab.id, { decision: 'APPROVED', absenceTypeId: t.id });
    await expect(ev('ARRIVAL', '06:00')).rejects.toMatchObject(code('ALREADY_QUALIFIED'));
    await expect(attendance.reset(tt.ctx, s.id)).rejects.toMatchObject(code('ALREADY_QUALIFIED'));
    expect((await row('2026-03-04', s.id)).comparison.absent).toBe(true);
  });

  it('an evacuation can be recorded with an earlier departure time', async () => {
    const e = await o.employee();
    const s = await shift(e.id, '2026-03-05');
    await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-03-05', type: 'EVACUATION', time: '11:00', endTime: '10:00', correct: true });
    expect((await row('2026-03-05', s.id)).comparison).toMatchObject({ evacuated: true, departure: '10:00' });
  });
});

describe('Planning', () => {
  const active = (employeeId: string) => tt.db.scheduleAssignment.findMany({ where: { employeeId, status: { not: 'CANCELLED' } } });

  it('two agents working at the same hours can exchange their shifts', async () => {
    const [a, b] = [await o.employee(), await o.employee()];
    const site2 = await tt.db.securityPost.create({ data: { siteId: o.post.siteId, code: 'P2', name: 'Post 2' } });
    const sa = await shift(a.id, '2027-03-02'), sb = await shift(b.id, '2027-03-02', '06:00', '14:00', site2.id);
    await expect(planning.requestSwap(tt.ctx, { assignmentId: sa.id, toEmployeeId: b.id })).rejects.toMatchObject(code('PLANNING_CONSTRAINT'));
    expect(await tt.db.shiftSwap.count()).toBe(0); // a refused swap leaves nothing pending
    const opts = await planning.swapOptions(tt.ctx, sa.id);
    expect(opts.find((x) => x.id === b.id)?.shifts).toMatchObject([{ id: sb.id, overlaps: true }]);
    const r = await planning.requestSwap(tt.ctx, { assignmentId: sa.id, toEmployeeId: b.id, toAssignmentId: sb.id });
    expect(r.status).toBe('APPROVED');
    expect(await active(a.id)).toMatchObject([{ postId: site2.id }]);
    expect(await active(b.id)).toMatchObject([{ postId: o.post.id }]);
    expect(await planning.swaps(tt.ctx)).toMatchObject([{ shift: { post: 'P1' }, inReturn: { post: 'P2' } }]);
  });

  it('a shift can be handed over to a free agent; without approval right it stays a request', async () => {
    const [a, b] = [await o.employee(), await o.employee()];
    const s = await shift(a.id, '2027-03-10');
    const planner = { ...tt.ctx, user: { ...tt.ctx.user, perms: new Set(['planning.create', 'planning.view']) } };
    const r = await planning.requestSwap(planner, { assignmentId: s.id, toEmployeeId: b.id });
    expect(r.status).toBe('REQUESTED');
    expect(await active(b.id)).toHaveLength(0);
    await planning.decideSwap(tt.ctx, r.id, true);
    expect(await active(a.id)).toHaveLength(0);
    expect(await active(b.id)).toHaveLength(1);
  });

  it('copies and cancels only the chosen posts', async () => {
    const [a, b, c] = [await o.employee(), await o.employee(), await o.employee()];
    const p3 = await tt.db.securityPost.create({ data: { siteId: o.post.siteId, code: 'P3', name: 'Post 3' } });
    await shift(a.id, '2027-05-03'); await shift(b.id, '2027-05-03', '06:00', '14:00', p3.id); await shift(c.id, '2027-05-03', '06:00', '14:00', null);
    const cp = await planning.copy(tt.ctx, { fromStart: '2027-05-03', fromEnd: '2027-05-03', toStart: '2027-05-10', postIds: [p3.id, null] });
    expect(cp.created).toBe(2);
    expect([(await active(a.id)).length, (await active(b.id)).length, (await active(c.id)).length]).toEqual([1, 2, 2]);
    const x = await planning.cancelPlanned(tt.ctx, { from: '2027-05-01', to: '2027-05-31', postIds: [p3.id], reason: 'test' });
    expect(x.cancelled).toBe(2);
    expect([(await active(a.id)).length, (await active(b.id)).length, (await active(c.id)).length]).toEqual([1, 0, 2]);
  });
});

describe('Hiring trainings', () => {
  const recruitment = () => new RecruitmentService(audit, o.svc);
  const cdi = () => tt.db.contractType.findUniqueOrThrow({ where: { code: 'CDI' } });

  it('a candidate can be hired at any step; trainings follow into the training module', async () => {
    const cand = await tt.db.candidate.create({ data: { lastName: 'Candidat', firstName: 'Un', domains: 'BTP' } });
    const app = await recruitment().apply(tt.ctx, { candidateId: cand.id });
    await tt.db.application.update({ where: { id: app.id }, data: { status: 'TRAINING' } });
    const mk = (kind: string, validityMonths?: number) => tt.db.trainingSession.create({ data: { title: kind, kind, startDate: new Date('2026-06-01'), endDate: new Date('2026-06-02'), validityMonths } });
    const [ps, epi] = [await mk('PS', 24), await mk('EPI')];
    for (const s of [ps, epi]) await training.enrol(tt.ctx, s.id, { candidateIds: [cand.id] });
    expect((await training.pending(tt.ctx)).find((x) => x.id === cand.id)?.kinds).toMatchObject({ BASE: { status: 'TODO' }, EPI: { status: 'PLANNED' }, PS: { status: 'PLANNED' } });
    const seat = async (sessionId: string) => (await tt.db.trainingAttendance.findFirstOrThrow({ where: { sessionId } })).id;
    await training.mark(tt.ctx, ps.id, { attendanceId: await seat(ps.id), attended: true, result: 'Admis' });
    await training.mark(tt.ctx, epi.id, { attendanceId: await seat(epi.id), attended: true, result: 'Non admis' });
    await training.complete(tt.ctx, ps.id); await training.complete(tt.ctx, epi.id);
    expect((await tt.db.application.findUniqueOrThrow({ where: { id: app.id } })).trainings).toEqual({ PS: '2026-06-02' });

    const r = await recruitment().convert(tt.ctx, app.id, { companyId: o.company.id, establishmentId: o.est1.id, contractTypeId: (await cdi()).id, startDate: '2026-07-01', baseSalary: 100000 });
    const certs = await tt.db.certification.findMany({ where: { employeeId: r.employeeId } });
    expect(certs).toHaveLength(1);
    expect(certs[0].expiresAt?.toISOString().slice(0, 10)).toBe('2028-06-02');
    expect(await tt.db.trainingAttendance.count({ where: { employeeId: r.employeeId } })).toBe(2);
    expect((await training.pending(tt.ctx)).find((x) => x.id === r.employeeId)?.kinds).toMatchObject({ BASE: { status: 'TODO' }, EPI: { status: 'TODO' }, PS: { status: 'DONE' } });
    // the remaining training done as an employee closes the need
    const base = await mk('BASE');
    await training.enrol(tt.ctx, base.id, { employeeIds: [r.employeeId] });
    await training.mark(tt.ctx, base.id, { attendanceId: await seat(base.id), attended: true, result: 'Admis' });
    await training.complete(tt.ctx, base.id);
    expect((await tt.db.trainingNeed.findMany({ where: { employeeId: r.employeeId, status: { not: 'DONE' } } })).map((n) => n.topic)).toEqual(['EPI — Équipements de protection individuelle']);
  });

  it('hires from the first step, but not a rejected application', async () => {
    const hire = { companyId: o.company.id, establishmentId: o.est1.id, contractTypeId: (await cdi()).id, startDate: '2026-07-01', baseSalary: 100000 };
    const [c1, c2] = [await tt.db.candidate.create({ data: { lastName: 'A', firstName: 'Direct' } }), await tt.db.candidate.create({ data: { lastName: 'B', firstName: 'Refus' } })];
    const [a1, a2] = [await recruitment().apply(tt.ctx, { candidateId: c1.id }), await recruitment().apply(tt.ctx, { candidateId: c2.id })];
    const r = await recruitment().convert(tt.ctx, a1.id, hire);
    expect(await tt.db.trainingNeed.count({ where: { employeeId: r.employeeId } })).toBe(3);
    await tt.db.application.update({ where: { id: a2.id }, data: { status: 'REJECTED' } });
    await expect(recruitment().convert(tt.ctx, a2.id, hire)).rejects.toMatchObject(code('INVALID_STATE'));
  });
});

it('the seniority date drives the seniority, the first hire date is kept', async () => {
  const e = await o.employee({ hire: '2020-01-01' });
  await o.svc.update(tt.ctx, e.id, { seniorityDate: '2024-01-01', paymentMethod: 'CASH' });
  const dep = (await new ContractsService(audit).calculateDeparture(tt.ctx, { employeeId: e.id, reason: 'RESIGNATION', exitDate: '2026-01-01' })) as { seniorityYears: number };
  expect(dep.seniorityYears).toBeCloseTo(2, 1);
  expect((await tt.db.employee.findUniqueOrThrow({ where: { id: e.id } })).hireDate.toISOString().slice(0, 10)).toBe('2020-01-01');
});

describe('Client feedback 4', () => {
  it('hours worked on a public holiday are kept apart and do not count as overtime', async () => {
    const e = await o.employee();
    await tt.db.publicHoliday.create({ data: { date: new Date('2026-09-07'), name: 'Férié test' } });
    for (let i = 0; i < 7; i++) {
      const day = new Date(Date.UTC(2026, 8, 5 + i)); // Saturday 5 → Friday 11 September, 8 h a day
      await tt.db.scheduleAssignment.create({ data: { employeeId: e.id, postId: o.post.id, date: day, startAt: new Date(day.getTime() + 6 * 3600e3), endAt: new Date(day.getTime() + 14 * 3600e3) } });
    }
    await calculateOvertime(tt.db, '2026-09-05', '2026-09-11');
    const ot = await tt.db.overtime.findFirstOrThrow({ where: { employeeId: e.id } });
    expect(ot).toMatchObject({ actualMinutes: 56 * 60, excessMinutes: 0, tier1Minutes: 0, holidayMinutes: 8 * 60 });
  });

  it('a validated session can still be corrected by a training manager, with its effects', async () => {
    const e = await o.employee();
    const cand = await tt.db.candidate.create({ data: { lastName: 'Candidat', firstName: 'Deux' } });
    const app = await new RecruitmentService(audit, o.svc).apply(tt.ctx, { candidateId: cand.id });
    const s = await tt.db.trainingSession.create({ data: { title: 'Secourisme', kind: 'PS', startDate: new Date('2026-10-01'), endDate: new Date('2026-10-02') } });
    await training.enrol(tt.ctx, s.id, { employeeIds: [e.id] });
    await training.complete(tt.ctx, s.id); // validated while the attendance was not filled in
    const seat = await tt.db.trainingAttendance.findFirstOrThrow({ where: { sessionId: s.id, employeeId: e.id } });
    const trainerOnly = { ...tt.ctx, user: { ...tt.ctx.user, perms: new Set(['training.update']) } } as typeof tt.ctx;
    await expect(training.mark(trainerOnly, s.id, { attendanceId: seat.id, attended: true, result: 'Admis' })).rejects.toMatchObject(code('INVALID_STATE'));
    const certs = () => tt.db.certification.count({ where: { employeeId: e.id } });
    expect(await certs()).toBe(0);
    await training.mark(tt.ctx, s.id, { attendanceId: seat.id, attended: true, result: 'Admis' });
    await training.mark(tt.ctx, s.id, { attendanceId: seat.id, attended: true, result: 'Admis' });
    expect(await certs()).toBe(1);
    await training.mark(tt.ctx, s.id, { attendanceId: seat.id, attended: true, result: 'Non admis' });
    expect(await certs()).toBe(0);
    // a forgotten candidate is added after validation
    await training.enrol(tt.ctx, s.id, { candidateIds: [cand.id] });
    const cseat = await tt.db.trainingAttendance.findFirstOrThrow({ where: { sessionId: s.id, candidateId: cand.id } });
    await training.mark(tt.ctx, s.id, { attendanceId: cseat.id, attended: true, result: 'Admis' });
    expect((await tt.db.application.findUniqueOrThrow({ where: { id: app.id } })).trainings).toMatchObject({ PS: '2026-10-02' });
    await training.mark(tt.ctx, s.id, { attendanceId: cseat.id, attended: false, result: 'Absent' });
    expect((await tt.db.application.findUniqueOrThrow({ where: { id: app.id } })).trainings).toMatchObject({ PS: null });
  });
});

describe('Client payroll rules', () => {
  const period = (code: string) => { const [y, m] = code.split('-').map(Number); return tt.db.payrollPeriod.create({ data: { code, startDate: new Date(Date.UTC(y, m - 1, 1)), endDate: new Date(Date.UTC(y, m, 0)) } }); };
  const gross = async (periodId: string, employeeId: string) => Number((await tt.db.payslip.findUniqueOrThrow({ where: { periodId_employeeId: { periodId, employeeId } } })).gross);

  it('maternity: each month gets only its own days, 14 weeks at 50 % then 0 %, never a negative base', async () => {
    const e = await o.employee({ salary: 200000, hire: '2026-06-01' });
    const t = await tt.db.absenceType.findUniqueOrThrow({ where: { code: 'MATERNITE' } });
    const ab = await tt.db.absence.create({ data: { employeeId: e.id, date: new Date('2027-01-01'), endDate: new Date('2027-06-30'), hours: 26 * 6 * 8, source: 'HR_MANUAL', absenceTypeId: t.id, status: 'APPROVED', justified: true, paid: false, dedupKey: `MAT|${e.id}` } });
    const expected: Record<string, number> = { '2027-01': 100000, '2027-02': 100000, '2027-03': 100000, '2027-04': 26668.27, '2027-05': 0, '2027-06': 0 };
    for (const [code, g] of Object.entries(expected)) {
      const p = await period(code);
      await transmitToPayroll(tt.db, p.id, 'test');
      expect((await transmitToPayroll(tt.db, p.id, 'test')).created).toBe(0); // no duplicate on a second run
      await calculatePeriod(tt.db, p.id, 'test');
      expect(await gross(p.id, e.id)).toBeCloseTo(g, 1);
    }
    expect(await tt.db.payrollVariable.count({ where: { sourceRef: ab.id, idempotencyKey: `ABS:${ab.id}:2027-02` } })).toBe(1);
  });

  it('dismissal indemnity: 20 / 30 / 40 % of the average gross per year, capped at 12 months', () => {
    expect(severanceIndemnity(200000, 12)).toBe(660000);
    expect(severanceIndemnity(200000, 3)).toBe(120000);
    expect(severanceIndemnity(200000, 40)).toBe(2400000);
  });

  it('a validated departure brings its indemnities to the exit payslip; lateness is deducted', async () => {
    const e = await o.employee({ salary: 200000, hire: '2014-12-31' });
    await tt.db.employeeFixedElement.create({ data: { employeeId: e.id, rubricCode: 'PRIME_SITE', amount: 30000, startDate: new Date('2025-01-01') } });
    const contracts = new ContractsService(audit);
    const dep = (await contracts.calculateDeparture(tt.ctx, { employeeId: e.id, reason: 'DISMISSAL', exitDate: '2026-11-30', noticeDays: 10, retirementAmount: 0, otherAmount: 5000 })) as any;
    expect(Number(dep.indemnityAmount)).toBeCloseTo(200000 * (0.2 * 5 + 0.3 * 5 + 0.4 * (Number(dep.seniorityYears) - 10)), 0);
    expect(Number(dep.noticeAmount)).toBe(76666.67); // (200 000 + 30 000 fixed bonus) / 30 × 10 days
    // a late arrival of 1 h 30 on a shift of the same month
    const s = await shift(e.id, '2026-11-10');
    await attendance.record(tt.ctx, { employeeId: e.id, assignmentId: s.id, date: '2026-11-10', type: 'LATE_ARRIVAL', time: '07:30' });
    await contracts.validateDeparture(tt.ctx, dep.id);
    const p = await period('2026-11');
    await transmitToPayroll(tt.db, p.id, 'test');
    const vars = await tt.db.payrollVariable.findMany({ where: { periodId: p.id, employeeId: e.id } });
    expect(Object.fromEntries(vars.map((x) => [x.rubricCode, Number(x.amount ?? x.quantity)]))).toMatchObject({ IND_LIC: Number(dep.indemnityAmount), IND_PREAVIS: 76666.67, IND_AUTRE: 5000, RETARD: 1.5 });
  });
});

describe('Contracts and leave (last client mail)', () => {
  it('probation: renewed once, confirmed, and followed by the alerts', async () => {
    const e = await o.employee({ withContract: false });
    const cdi = await tt.db.contractType.findUniqueOrThrow({ where: { code: 'CDI' } });
    const soon = new Date(Date.now() + 5 * 864e5);
    const c = await tt.db.contract.create({ data: { reference: `CTR-PE-${e.id.slice(0, 6)}`, employeeId: e.id, contractTypeId: cdi.id, startDate: new Date('2026-09-01'), probationEndDate: new Date(Date.UTC(soon.getUTCFullYear(), soon.getUTCMonth(), soon.getUTCDate())), baseSalary: 100000, status: 'ACTIVE' } });
    const svc = new ContractsService(audit);
    const due = async () => (await probationDue(tt.db, 15)).some((x) => x.id === c.id);
    expect(await due()).toBe(true);
    const until = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    await svc.probation(tt.ctx, c.id, { action: 'RENEW', until });
    expect(await due()).toBe(false); // renewed until in 90 days: no alert yet
    await expect(svc.probation(tt.ctx, c.id, { action: 'RENEW', until })).rejects.toMatchObject(code('ALREADY_RENEWED'));
    await svc.probation(tt.ctx, c.id, { action: 'CONFIRM' });
    expect((await tt.db.contract.findUniqueOrThrow({ where: { id: c.id } })).probationStatus).toBe('CONFIRMED');
    await expect(svc.probation(tt.ctx, c.id, { action: 'CONFIRM' })).rejects.toMatchObject(code('INVALID_STATE'));
  });

  it('leave: days and balance shown, dates changed before and after approval, the balance follows', async () => {
    const leave = new LeaveService(audit);
    const e = await o.employee();
    const ca = await tt.db.leaveType.findUniqueOrThrow({ where: { code: 'CA' } });
    await tt.db.leaveBalance.create({ data: { employeeId: e.id, leaveTypeId: ca.id, year: 2027, entitled: 20 } });
    await shift(e.id, '2027-03-10');
    const pv = await leave.preview(tt.ctx, { employeeId: e.id, leaveTypeId: ca.id, startDate: '2027-03-08', endDate: '2027-03-12' });
    expect(pv).toMatchObject({ available: 20, planned: ['2027-03-10'] });
    const r = (await leave.request(tt.ctx, { employeeId: e.id, leaveTypeId: ca.id, startDate: '2027-03-08', endDate: '2027-03-12' })) as any;
    // the planner shortens it before validating
    await leave.update(tt.ctx, r.id, { startDate: '2027-03-08', endDate: '2027-03-09' });
    const short = await tt.db.leaveRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(Number(short.days)).toBe((await leave.preview(tt.ctx, { employeeId: e.id, startDate: '2027-03-08', endDate: '2027-03-09' })).days);
    expect((await leave.decide(tt.ctx, r.id, { approve: true })).planningConflicts).toEqual([]);
    const taken = async () => Number((await tt.db.leaveBalance.findFirstOrThrow({ where: { employeeId: e.id, year: 2027 } })).taken);
    expect(await taken()).toBe(Number(short.days));
    // approved leave moved to other dates: one absence, on the new dates, balance recomputed
    const res = await leave.update(tt.ctx, r.id, { startDate: '2027-03-09', endDate: '2027-03-11' });
    expect(res.planningConflicts).toEqual(['2027-03-10']);
    const moved = await tt.db.leaveRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(await taken()).toBe(Number(moved.days));
    const abs = await tt.db.absence.findMany({ where: { employeeId: e.id, source: 'LEAVE', status: 'APPROVED' } });
    expect(abs.map((a) => [a.date.toISOString().slice(0, 10), a.endDate.toISOString().slice(0, 10)])).toEqual([['2027-03-09', '2027-03-11']]);
    await leave.cancel(tt.ctx, r.id);
    expect(await taken()).toBe(0);
  });
});
