/** Unit tests for pure calculation services (no database). */
import { Prisma, PayrollRubric } from '../generated/tenant';
import { computePayslip, seniorityRate, progressiveTax, loanDue, loanRemaining } from '../src/modules/payroll-engine';
import { projectSchedule } from '../src/modules/loans';
import { compare, nightMinutes, weeklyOvertimeSplit, weekStartOf } from '../src/modules/attendance';
import { planCycle, slotHours } from '../src/modules/planning';
import { localToUtc, utcToLocalHm, tzOffsetMinutes } from '../src/common/dates';

const D = (n: number | null) => (n === null ? null : new Prisma.Decimal(n));
const rub = (code: string, kind: string, o: Partial<PayrollRubric> = {}): PayrollRubric => ({
  id: code, code, label: code, kind, nature: 'VARIABLE', calcMethod: 'AMOUNT', multiplier: null, parameterCode: null, taxable: true, socialSubject: true, sign: 1, displayOrder: 100,
  accountingCode: null, source: 'ANY', requiresApproval: true, showOnPayslip: true, active: true, createdAt: new Date(), updatedAt: new Date(), ...o,
} as PayrollRubric);
const rubrics = new Map([
  ['SAL_BASE', rub('SAL_BASE', 'EARNING', { calcMethod: 'SYSTEM', displayOrder: 10 })],
  ['PRIME_TRANSPORT', rub('PRIME_TRANSPORT', 'EARNING', { taxable: false, socialSubject: false })],
  ['HS_NUIT', rub('HS_NUIT', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_NIGHT_RATE' })],
  ['ABS_NP', rub('ABS_NP', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', sign: -1, multiplier: D(1) as Prisma.Decimal })],
  ['AVANCE', rub('AVANCE', 'DEDUCTION', { taxable: false, socialSubject: false })],
  ['CNSS_SAL', rub('CNSS_SAL', 'EMPLOYEE_CONTRIBUTION')], ['CNSS_PAT', rub('CNSS_PAT', 'EMPLOYER_CONTRIBUTION')], ['ITS', rub('ITS', 'TAX')],
]);
const params = (o: Record<string, number> = {}) => {
  const m: Record<string, number> = { DAYS_PER_MONTH: 30, HOURS_PER_MONTH: 200, CNSS_EMPLOYEE_RATE: 0.04, CNSS_EMPLOYER_RATE: 0.15, CNSS_CEILING: 0, OT_NIGHT_RATE: 1.5, ...o };
  return { get: (c: string, fb = 0) => (c in m ? m[c] : fb) };
};
const brackets = [
  { lowerBound: D(0)!, upperBound: D(50000), rate: D(0.1)! },
  { lowerBound: D(50000)!, upperBound: null, rate: D(0.2)! },
];

describe('progressiveTax', () => {
  it('applies brackets progressively', () => {
    expect(progressiveTax(40000, brackets)).toBe(4000);
    expect(progressiveTax(100000, brackets)).toBe(5000 + 10000);
    expect(progressiveTax(0, brackets)).toBe(0);
  });
});

describe('computePayslip', () => {
  it('computes gross, contributions, tax and net for a full month', () => {
    const r = computePayslip({
      employeeId: 'e', contractId: 'c', monthlySalary: 100000, coveredDays: 31, periodDays: 31,
      fixed: [{ rubricCode: 'PRIME_TRANSPORT', amount: 5000 }],
      variables: [{ id: 'v1', rubricCode: 'HS_NUIT', quantity: 4, amount: null, source: 'OVERTIME' }, { id: 'v2', rubricCode: 'ABS_NP', quantity: 8, amount: null, source: 'ABSENCE' }, { id: 'v3', rubricCode: 'AVANCE', quantity: null, amount: 10000, source: 'MANUAL' }],
      rubrics, params: params(), brackets,
    });
    // hourly = 500 ; HS_NUIT 4 × 500 × 1.5 = 3000 ; ABS_NP -8 × 500 = -4000
    expect(r.baseSalary).toBe(100000);
    expect(r.gross).toBe(100000 + 5000 + 3000 - 4000);
    expect(r.socialBase).toBe(99000); // transport not subject
    expect(r.employeeContrib).toBe(3960);
    expect(r.employerContrib).toBe(14850);
    expect(r.taxableBase).toBe(99000 - 3960);
    expect(r.incomeTax).toBe(progressiveTax(95040, brackets));
    expect(r.otherDeductions).toBe(10000);
    expect(r.net).toBe(Math.round((104000 - 3960 - r.incomeTax - 10000) * 100) / 100);
  });

  it('prorates the base salary on partial contract coverage (30-day convention)', () => {
    const r = computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 90000, coveredDays: 10, periodDays: 30, fixed: [], variables: [], rubrics, params: params(), brackets });
    expect(r.workedDays).toBe(10);
    expect(r.baseSalary).toBe(30000);
  });

  it('applies the social security ceiling', () => {
    const r = computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 500000, coveredDays: 30, periodDays: 30, fixed: [], variables: [], rubrics, params: params({ CNSS_CEILING: 300000 }), brackets });
    expect(r.socialBase).toBe(300000);
    expect(r.employeeContrib).toBe(12000);
  });

  it('fails explicitly on an unconfigured rubric (no silent default)', () => {
    expect(() => computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 1, coveredDays: 30, periodDays: 30, fixed: [], variables: [{ id: 'x', rubricCode: 'NOPE', quantity: 1, amount: 1, source: 'MANUAL' }], rubrics, params: params(), brackets })).toThrow(/NOPE/);
  });
});

describe('time handling (Africa/Djibouti, stored UTC)', () => {
  it('converts local wall-clock to UTC (+03:00) and back', () => {
    expect(tzOffsetMinutes(new Date('2026-06-01T00:00:00Z'))).toBe(180);
    const t = localToUtc('2026-06-01', '06:00');
    expect(t.toISOString()).toBe('2026-06-01T03:00:00.000Z');
    expect(utcToLocalHm(t)).toBe('06:00');
  });
  it('counts night minutes across midnight', () => {
    const s = localToUtc('2026-06-01', '18:00');
    const e = localToUtc('2026-06-02', '06:00');
    expect(nightMinutes(s, e, '21:00', '05:00')).toBe(8 * 60);
  });
});

describe('plan vs actual comparison', () => {
  const a = { id: 'a', employeeId: 'e', postId: null, templateId: null, date: new Date('2026-06-01T00:00:00Z'), startAt: localToUtc('2026-06-01', '06:00'), endAt: localToUtc('2026-06-01', '18:00'), status: 'PLANNED', version: 1, notes: null, createdBy: null, createdAt: new Date(), updatedAt: new Date() };
  const ev = (type: string, hm: string | null, end?: string) => ({ id: type + hm, employeeId: 'e', assignmentId: 'a', observationId: null, date: a.date, type, actualTime: hm ? localToUtc('2026-06-01', hm) : null, endTime: end ? localToUtc('2026-06-01', end) : null, source: 'CONTROLLER', deviceRef: null, replacementId: null, notes: null, supersededById: null, status: 'RECORDED', createdBy: null, createdAt: new Date() });
  it('detects lateness and early departure beyond tolerance', () => {
    const c = compare(a as never, [ev('LATE_ARRIVAL', '06:40'), ev('DEPARTURE', '17:30')] as never, false, 5);
    expect(c.lateMinutes).toBe(40);
    expect(c.earlyMinutes).toBe(30);
    expect(c.workedMinutes).toBe(650);
  });
  it('ignores superseded (corrected) events', () => {
    const old = { ...ev('ARRIVAL', '09:00'), status: 'SUPERSEDED' };
    const c = compare(a as never, [old, ev('ARRIVAL', '06:00'), ev('DEPARTURE', '18:00')] as never, false);
    expect(c.lateMinutes).toBe(0);
    expect(c.workedMinutes).toBe(720);
  });
  it('uses evacuation end time as departure', () => {
    const c = compare(a as never, [ev('ARRIVAL', '06:00'), ev('EVACUATION', '10:00', '11:00')] as never, false);
    expect(c.evacuated).toBe(true);
    expect(utcToLocalHm(c.departure!)).toBe('11:00');
  });
});

describe('ITS by slab amount', () => {
  const { slabAmountTax, incomeTaxFor } = require('../src/modules/payroll-engine');
  const slabs = [
    { lowerBound: D(0)!, upperBound: D(30000), rate: D(0)!, fixedAmount: D(0) },
    { lowerBound: D(30000)!, upperBound: D(50000), rate: D(0)!, fixedAmount: D(1500) },
    { lowerBound: D(50000)!, upperBound: null, rate: D(0.2)!, fixedAmount: D(4500) },
  ];
  it('applies the fixed amount of the slab containing the base', () => {
    expect(slabAmountTax(25000, slabs)).toBe(0);
    expect(slabAmountTax(30000, slabs)).toBe(0); // upper bound inclusive
    expect(slabAmountTax(40000, slabs)).toBe(1500);
    expect(slabAmountTax(60000, slabs)).toBe(4500 + 2000); // + optional rate on excess
  });
  it('the method switch selects the calculation', () => {
    expect(incomeTaxFor(40000, slabs, 'SLAB_AMOUNT')).toBe(1500);
    expect(incomeTaxFor(40000, slabs, 'PROGRESSIVE')).toBe(0);
  });
});

describe('client feedback rules', () => {
  it('weekly overtime: beyond 48 h, first 8 h at +25 %, the rest at +50 %', () => {
    expect(weeklyOvertimeSplit(60 * 60)).toEqual({ excess: 720, tier1: 480, tier2: 240 });
    expect(weeklyOvertimeSplit(50 * 60)).toEqual({ excess: 120, tier1: 120, tier2: 0 });
    expect(weeklyOvertimeSplit(40 * 60)).toEqual({ excess: 0, tier1: 0, tier2: 0 });
  });
  it('weeks run Saturday → Friday', () => {
    expect(weekStartOf('2026-12-12').toISOString().slice(0, 10)).toBe('2026-12-12'); // Saturday
    expect(weekStartOf('2026-12-13').toISOString().slice(0, 10)).toBe('2026-12-12'); // Sunday
    expect(weekStartOf('2026-12-18').toISOString().slice(0, 10)).toBe('2026-12-12'); // Friday
    expect(weekStartOf('2026-12-19').toISOString().slice(0, 10)).toBe('2026-12-19'); // next Saturday
  });
  it('H24 7/7 rotation: 3 full-timers (2M 2S 2N 1R) + 1 relief cover every shift every day', () => {
    const pattern = ['M8', 'M8', 'S8', 'S8', 'N8', 'N8', 'REST'];
    const { shifts, uncovered } = planCycle(pattern, 3, 14, 0, 2, true);
    expect(uncovered).toEqual([]);
    for (let k = 0; k < 14; k++) expect(shifts.filter((s) => s.k === k).map((s) => s.code).sort()).toEqual(['M8', 'N8', 'S8']);
    expect(shifts.filter((s) => s.who === -1)).toHaveLength(6); // relief works 3 days a week (the 0.5 agent)
    for (const who of [0, 1, 2]) expect(shifts.filter((s) => s.who === who && s.k < 7)).toHaveLength(6);
  });
  it('FTE of a post: H24 7/7 = 168 h / 48 h = 3.5', () => {
    expect(slotHours('06:00', '14:00') + slotHours('14:00', '22:00') + slotHours('22:00', '06:00')).toBe(24);
    expect((slotHours('06:00', '06:00') * 7) / 48).toBe(3.5);
  });
  it('loans: instalment capped by balance, full balance on departure', () => {
    expect(loanRemaining({ principal: 100000, repayments: [{ amount: 30000 }, { amount: 25000 }] })).toBe(45000);
    expect(loanDue(45000, 20000, false)).toBe(20000);
    expect(loanDue(15000, 20000, false)).toBe(15000);
    expect(loanDue(45000, 20000, true)).toBe(45000);
    expect(loanDue(0, 20000, true)).toBe(0);
  });
  it('loan schedule rolls over the year end', () => {
    const s = projectSchedule(50000, 20000, '2026-11');
    expect(s.map((x) => [x.month, x.amount, x.balanceAfter])).toEqual([['2026-11', 20000, 30000], ['2026-12', 20000, 10000], ['2027-01', 10000, 0]]);
  });
  it('presumed presence: planned hours count as worked unless an exception is recorded', () => {
    const a = { id: 'a', employeeId: 'e', date: new Date('2026-06-01T00:00:00Z'), startAt: localToUtc('2026-06-01', '06:00'), endAt: localToUtc('2026-06-01', '18:00'), status: 'PUBLISHED' };
    const after = localToUtc('2026-06-01', '20:00');
    const c = compare(a as never, [], false, 5, true, after);
    expect(c.workedMinutes).toBe(720);
    expect(c.presumedArrival && c.presumedDeparture).toBe(true);
    const late = compare(a as never, [{ id: 'x', type: 'LATE_ARRIVAL', actualTime: localToUtc('2026-06-01', '07:00'), endTime: null, status: 'RECORDED' }] as never, false, 5, true, after);
    expect(late.lateMinutes).toBe(60);
    expect(late.workedMinutes).toBe(660);
    const abs = compare(a as never, [{ id: 'y', type: 'ABSENCE_OBSERVED', actualTime: null, endTime: null, status: 'RECORDED' }] as never, false, 5, true, after);
    expect(abs.workedMinutes).toBe(0);
  });
  it('payslip: template lines, percent of a calculation base and loan deduction', () => {
    const rs = new Map(rubrics);
    rs.set('PRIME_ANC', rub('PRIME_ANC', 'EARNING', { calcMethod: 'PERCENT_OF_BASE', multiplier: D(0.1) as Prisma.Decimal, baseCode: 'BASE_PRIMES' } as never));
    rs.set('PRET', rub('PRET', 'DEDUCTION', { taxable: false, socialSubject: false }));
    const r = computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 100000, coveredDays: 30, periodDays: 30, fixed: [], variables: [{ id: 'v', rubricCode: 'PRIME_ANC', quantity: null, amount: null, source: 'MANUAL' }],
      templateLines: [{ rubricCode: 'PRIME_TRANSPORT', amount: 5000, quantity: null }], loans: [{ id: 'l1', rubricCode: 'PRET', amount: 20000, label: 'Prêt auto' }],
      bases: new Map([['BASE_PRIMES', ['SAL_BASE', 'PRIME_TRANSPORT']]]), rubrics: rs, params: params(), brackets });
    expect(r.lines.find((l) => l.rubricCode === 'PRIME_TRANSPORT')?.source).toBe('TEMPLATE');
    expect(r.lines.find((l) => l.rubricCode === 'PRIME_ANC')?.amount).toBe(10500);
    expect(r.otherDeductions).toBe(20000);
    expect(r.lines.find((l) => l.rubricCode === 'PRET')?.label).toBe('PRET — Prêt auto');
  });
  it('seniority bonus: 4% per full 2 years on the base salary, capped at 52%, manual entry wins', () => {
    const at = new Date('2026-12-31');
    expect(seniorityRate(new Date('2025-01-01'), at, params())).toBe(0);
    expect(seniorityRate(new Date('2024-12-31'), at, params())).toBe(0.04);
    expect(seniorityRate(new Date('2021-01-01'), at, params())).toBeCloseTo(0.08);
    expect(seniorityRate(new Date('1990-01-01'), at, params())).toBe(0.52);
    const rs = new Map(rubrics);
    rs.set('PRIME_ANC', rub('PRIME_ANC', 'EARNING'));
    const run = (fixed: { rubricCode: string; amount: number }[]) => computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 100000, coveredDays: 15, periodDays: 30, fixed, variables: [], rubrics: rs, params: params(), brackets, seniorityRate: 0.08 });
    expect(run([]).lines.find((l) => l.rubricCode === 'PRIME_ANC')?.amount).toBe(4000);
    expect(run([{ rubricCode: 'PRIME_ANC', amount: 1234 }]).lines.filter((l) => l.rubricCode === 'PRIME_ANC').map((l) => l.amount)).toEqual([1234]);
  });
  it('end-of-contract indemnities are exempt from income tax up to the ceiling; only the excess is taxable', () => {
    const rs = new Map(rubrics);
    rs.set('IND_LIC', rub('IND_LIC', 'EARNING', { taxable: false, socialSubject: false }));
    const run = (amount: number) => computePayslip({ employeeId: 'e', contractId: 'c', monthlySalary: 100000, coveredDays: 30, periodDays: 30, fixed: [], variables: [{ id: 'v', rubricCode: 'IND_LIC', quantity: null, amount, source: 'DEPARTURE' }],
      bases: new Map([['IND_FIN', ['IND_LIC']]]), rubrics: rs, params: params({ EXIT_TAX_EXEMPTION: 1500000 }), brackets });
    expect(run(1400000).taxableBase).toBe(run(0).taxableBase);
    expect(run(1600000).taxableBase).toBe(run(0).taxableBase + 100000);
  });
});
