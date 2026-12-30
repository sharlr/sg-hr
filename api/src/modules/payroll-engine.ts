import { Prisma, PayrollRubric } from '../../generated/tenant';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { addDays, d, daysBetweenInclusive, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { findCoveringContract, getSetting, populationWhere } from './shared';
import { DomainError } from '../common/errors';

/** Effective-dated parameter lookup (latest value with effectiveFrom <= asOf and not expired). */
export async function paramMap(db: TenantDb, asOf: Date) {
  const rows = await db.payrollParameter.findMany({ where: { effectiveFrom: { lte: asOf }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }] }, orderBy: { effectiveFrom: 'asc' } });
  const m = new Map<string, number>();
  const unvalidated: string[] = [];
  for (const r of rows) { m.set(r.code, num(r.value)); if (!r.validated) unvalidated.push(r.code); }
  return { get: (code: string, fb = 0) => (m.has(code) ? m.get(code)! : fb), unvalidated: [...new Set(unvalidated)] };
}

export type Bracket = { lowerBound: Prisma.Decimal; upperBound: Prisma.Decimal | null; rate: Prisma.Decimal; fixedAmount?: Prisma.Decimal | null };
export type ItsMethod = 'PROGRESSIVE' | 'SLAB_AMOUNT';

/** Progressive tax: each slab's rate applies only to the part of the base inside the slab. */
export function progressiveTax(base: number, brackets: Bracket[]) {
  let tax = 0;
  for (const b of brackets) {
    const lo = num(b.lowerBound), hi = b.upperBound === null ? Infinity : num(b.upperBound);
    if (base > lo) tax += (Math.min(base, hi) - lo) * num(b.rate);
  }
  return round2(tax);
}

/**
 * Slab-by-amount tax: find the slab containing the base (lower < base <= upper; first slab includes 0)
 * and apply its fixed amount, plus its optional rate on the excess over the slab's lower bound.
 */
export function slabAmountTax(base: number, brackets: Bracket[]) {
  if (base <= 0) return 0;
  const sorted = [...brackets].sort((a, b) => num(a.lowerBound) - num(b.lowerBound));
  const slab = sorted.find((b) => base > num(b.lowerBound) && (b.upperBound === null || base <= num(b.upperBound))) ?? sorted[sorted.length - 1];
  if (!slab) return 0;
  return round2(num(slab.fixedAmount) + num(slab.rate) * (base - num(slab.lowerBound)));
}

export function incomeTaxFor(base: number, brackets: Bracket[], method: ItsMethod = 'PROGRESSIVE') {
  return method === 'SLAB_AMOUNT' ? slabAmountTax(base, brackets) : progressiveTax(base, brackets);
}

export interface Line { rubricCode: string; label: string; kind: string; base?: number; rate?: number; quantity?: number; amount: number; employerAmount?: number; source?: string; sourceRef?: string; order: number }

export interface CalcResult {
  employeeId: string; contractId: string; workedDays: number; baseSalary: number; gross: number; socialBase: number; taxableBase: number;
  employeeContrib: number; employerContrib: number; incomeTax: number; otherDeductions: number; net: number; lines: Line[];
}

/** Average monthly gross of the employee's last 12 payslips of periods ending before the given date (null without history). */
export async function averageGross(db: TenantDb | Prisma.TransactionClient, employeeId: string, before: Date, months = 12) {
  const slips = await db.payslip.findMany({ where: { employeeId, period: { endDate: { lt: before } } }, orderBy: { period: { endDate: 'desc' } }, take: months, select: { gross: true } });
  return slips.length ? round2(slips.reduce((s, p) => s + num(p.gross), 0) / slips.length) : null;
}

/** Seniority bonus rate at a date: STEP_RATE per full STEP_YEARS since the seniority date, capped (default 4% / 2 years, max 52%). */
export function seniorityRate(from: Date, at: Date, params: { get: (c: string, fb?: number) => number }) {
  let years = at.getUTCFullYear() - from.getUTCFullYear();
  if (at.getUTCMonth() < from.getUTCMonth() || (at.getUTCMonth() === from.getUTCMonth() && at.getUTCDate() < from.getUTCDate())) years--;
  const steps = Math.floor(Math.max(0, years) / (params.get('SENIORITY_STEP_YEARS', 2) || 2));
  return Math.min(steps * params.get('SENIORITY_STEP_RATE', 0.04), params.get('SENIORITY_MAX_RATE', 0.52));
}

/** Pure payslip calculation for one employee (no I/O). */
export function computePayslip(input: {
  employeeId: string; contractId: string; monthlySalary: number; coveredDays: number; periodDays: number;
  fixed: { rubricCode: string; amount: number }[]; variables: { id: string; rubricCode: string; quantity: number | null; amount: number | null; source: string }[];
  rubrics: Map<string, PayrollRubric>; params: { get: (c: string, fb?: number) => number }; brackets: Bracket[]; itsMethod?: ItsMethod;
  /** payroll template lines of the employee (rubrics already set as fixed elements on the employee are excluded by the caller) */
  templateLines?: { rubricCode: string; quantity: number | null; amount: number | null }[];
  /** instalments of loans / advances / garnishments due this period */
  loans?: { id: string; rubricCode: string; amount: number; label?: string }[];
  /** named calculation bases: code → rubric codes summed (used by PERCENT_OF_BASE rubrics with baseCode) */
  bases?: Map<string, string[]>;
  /** automatic seniority bonus (PRIME_ANC) as a fraction of the base salary; skipped when PRIME_ANC is entered by hand */
  seniorityRate?: number;
}): CalcResult {
  const { params, rubrics } = input;
  const daysPerMonth = params.get('DAYS_PER_MONTH', 30);
  const hoursPerMonth = params.get('HOURS_PER_MONTH', 208);
  const workedDays = input.coveredDays >= input.periodDays ? daysPerMonth : round2((input.coveredDays * daysPerMonth) / input.periodDays);
  const hourly = input.monthlySalary / hoursPerMonth;
  const daily = input.monthlySalary / daysPerMonth;
  const lines: Line[] = [];
  const rb = (code: string) => {
    const r = rubrics.get(code);
    if (!r) throw new DomainError('UNKNOWN_RUBRIC', `Rubric ${code} is not configured`, 422);
    return r;
  };
  // deductions are always stored negative on the payslip; earnings follow the rubric sign
  const signed = (r: PayrollRubric, amt: number) => round2(r.kind === 'DEDUCTION' ? -Math.abs(amt) : amt * r.sign);
  const base = round2((input.monthlySalary * workedDays) / daysPerMonth);
  const baseR = rb('SAL_BASE');
  lines.push({ rubricCode: 'SAL_BASE', label: baseR.label, kind: 'EARNING', base: input.monthlySalary, quantity: workedDays, amount: base, order: baseR.displayOrder, source: 'CONTRACT' });
  for (const f of input.fixed) {
    const r = rb(f.rubricCode);
    lines.push({ rubricCode: r.code, label: r.label, kind: r.kind, amount: signed(r, f.amount), order: r.displayOrder, source: 'FIXED' });
  }
  const items = [...(input.templateLines ?? []).map((t) => ({ ...t, id: undefined as string | undefined, source: 'TEMPLATE' })), ...input.variables];
  const ancR = rubrics.get('PRIME_ANC');
  if (input.seniorityRate && ancR && !input.fixed.some((f) => f.rubricCode === 'PRIME_ANC') && !items.some((v) => v.rubricCode === 'PRIME_ANC'))
    lines.push({ rubricCode: 'PRIME_ANC', label: ancR.label, kind: ancR.kind, base, rate: input.seniorityRate, amount: signed(ancR, base * input.seniorityRate), order: ancR.displayOrder, source: 'SENIORITY' });
  const percentItems: typeof items = [];
  for (const v of items) {
    const r = rb(v.rubricCode);
    // percentage of a named base: computed once every other earning is known
    if (r.calcMethod === 'PERCENT_OF_BASE' && r.baseCode) { percentItems.push(v); continue; }
    const mult = r.parameterCode ? params.get(r.parameterCode, num(r.multiplier) || 1) : num(r.multiplier) || 1;
    let amount = 0;
    let rate: number | undefined;
    if (r.calcMethod === 'QUANTITY_X_HOURLY') { rate = round2(hourly * mult); amount = (v.quantity ?? 0) * hourly * mult; }
    else if (r.calcMethod === 'QUANTITY_X_DAILY') { rate = round2(daily * mult); amount = (v.quantity ?? 0) * daily * mult; }
    else if (r.calcMethod === 'PERCENT_OF_BASE') { rate = mult; amount = base * mult; }
    else amount = v.amount ?? 0;
    lines.push({ rubricCode: r.code, label: r.label, kind: r.kind, quantity: v.quantity ?? undefined, rate, amount: signed(r, amount), order: r.displayOrder, source: v.source, sourceRef: v.id });
  }
  for (const v of percentItems) {
    const r = rb(v.rubricCode);
    const codes = input.bases?.get(r.baseCode!);
    if (!codes) throw new DomainError('UNKNOWN_BASE', `Calculation base ${r.baseCode} (rubric ${r.code}) is not configured`, 422);
    const baseAmount = round2(lines.filter((l) => codes.includes(l.rubricCode)).reduce((s, l) => s + l.amount, 0));
    const mult = r.parameterCode ? params.get(r.parameterCode, num(r.multiplier) || 0) : num(r.multiplier) || 0;
    lines.push({ rubricCode: r.code, label: r.label, kind: r.kind, base: baseAmount, rate: mult, amount: signed(r, baseAmount * mult), order: r.displayOrder, source: v.source, sourceRef: v.id });
  }
  for (const l of input.loans ?? []) {
    const r = rb(l.rubricCode);
    lines.push({ rubricCode: r.code, label: l.label ? `${r.label} — ${l.label}` : r.label, kind: r.kind, amount: signed(r, l.amount), order: r.displayOrder, source: 'LOAN', sourceRef: l.id });
  }
  const isRub = (l: Line) => rubrics.get(l.rubricCode);
  const earnings = lines.filter((l) => l.kind === 'EARNING');
  const benefits = lines.filter((l) => l.kind === 'BENEFIT');
  const gross = round2(earnings.reduce((s, l) => s + l.amount, 0));
  const socialRaw = earnings.filter((l) => isRub(l)?.socialSubject).reduce((s, l) => s + l.amount, 0) + benefits.filter((l) => isRub(l)?.socialSubject).reduce((s, l) => s + l.amount, 0);
  const ceiling = params.get('CNSS_CEILING', 0);
  const socialBase = round2(Math.max(0, ceiling > 0 ? Math.min(socialRaw, ceiling) : socialRaw));
  const empRate = params.get('CNSS_EMPLOYEE_RATE', 0), patRate = params.get('CNSS_EMPLOYER_RATE', 0);
  const employeeContrib = round2(socialBase * empRate);
  const employerContrib = round2(socialBase * patRate);
  const cnssE = rubrics.get('CNSS_SAL'), cnssP = rubrics.get('CNSS_PAT');
  if (cnssE) lines.push({ rubricCode: 'CNSS_SAL', label: cnssE.label, kind: 'EMPLOYEE_CONTRIBUTION', base: socialBase, rate: empRate, amount: -employeeContrib, order: cnssE.displayOrder, source: 'SYSTEM' });
  if (cnssP) lines.push({ rubricCode: 'CNSS_PAT', label: cnssP.label, kind: 'EMPLOYER_CONTRIBUTION', base: socialBase, rate: patRate, amount: 0, employerAmount: employerContrib, order: cnssP.displayOrder, source: 'SYSTEM' });
  const taxableRaw = earnings.filter((l) => isRub(l)?.taxable).reduce((s, l) => s + l.amount, 0) + benefits.filter((l) => isRub(l)?.taxable).reduce((s, l) => s + l.amount, 0);
  // end-of-contract indemnities (base IND_FIN) are exempt from ITS up to a ceiling: only the excess is taxable
  const exitCodes = input.bases?.get('IND_FIN') ?? [];
  const exitTotal = lines.filter((l) => exitCodes.includes(l.rubricCode)).reduce((s, l) => s + l.amount, 0);
  const taxableAll = taxableRaw + Math.max(0, exitTotal - params.get('EXIT_TAX_EXEMPTION', 1500000));
  const abatement = params.get('ITS_ABATEMENT_RATE', 0);
  const taxableBase = round2(Math.max(0, (taxableAll - employeeContrib) * (1 - abatement)));
  const incomeTax = incomeTaxFor(taxableBase, input.brackets, input.itsMethod);
  const itsR = rubrics.get('ITS');
  if (itsR) lines.push({ rubricCode: 'ITS', label: itsR.label, kind: 'TAX', base: taxableBase, amount: -incomeTax, order: itsR.displayOrder, source: 'SYSTEM' });
  const otherDeductions = round2(-lines.filter((l) => l.kind === 'DEDUCTION').reduce((s, l) => s + l.amount, 0));
  const net = round2(gross - employeeContrib - incomeTax - otherDeductions);
  return { employeeId: input.employeeId, contractId: input.contractId, workedDays, baseSalary: base, gross, socialBase, taxableBase, employeeContrib, employerContrib, incomeTax, otherDeductions, net, lines: lines.sort((a, b) => a.order - b.order) };
}

/**
 * Reportable rubrics (carryOver): APPROVED variables of the previous period are copied into this one (status APPROVED, source CARRY_OVER).
 * Idempotent (key REP:<source variable>). Rejecting the copied variable stops the carry-over for the following months.
 */
export async function carryOverVariables(db: TenantDb, periodId: string) {
  const period = await db.payrollPeriod.findUnique({ where: { id: periodId } });
  if (!period || period.status === 'CLOSED') return 0;
  const prev = await db.payrollPeriod.findFirst({ where: { endDate: addDays(period.startDate, -1) } });
  if (!prev) return 0;
  const codes = (await db.payrollRubric.findMany({ where: { carryOver: true, active: true }, select: { code: true } })).map((r) => r.code);
  if (!codes.length) return 0;
  const vars = await db.payrollVariable.findMany({ where: { periodId: prev.id, status: 'APPROVED', rubricCode: { in: codes }, employee: { OR: [{ exitDate: null }, { exitDate: { gte: period.startDate } }] } } });
  const res = await db.payrollVariable.createMany({ data: vars.map((v) => ({ periodId, employeeId: v.employeeId, rubricCode: v.rubricCode, quantity: v.quantity, amount: v.amount, source: 'CARRY_OVER', sourceRef: v.id, status: 'APPROVED', approvedBy: 'system', approvedAt: new Date(), idempotencyKey: `REP:${v.id}`, createdBy: 'system' })), skipDuplicates: true });
  return res.count;
}

/** Remaining balance of a loan: principal minus every recorded repayment (closed periods, early repayments). */
export function loanRemaining(l: { principal: Prisma.Decimal | number; repayments: { amount: Prisma.Decimal | number }[] }) {
  return round2(num(l.principal) - l.repayments.reduce((s, r) => s + num(r.amount), 0));
}

/** Amount deducted this period: the instalment (capped by the balance), or the whole balance when the employee leaves (final settlement). */
export function loanDue(remaining: number, installment: number, leavingThisPeriod: boolean) {
  if (remaining <= 0) return 0;
  return round2(leavingThisPeriod ? remaining : Math.min(installment, remaining));
}

interface AnomalyIn { type: string; severity: string; message: string; employeeId?: string; details?: unknown }

/** Calculate a whole period. Only APPROVED variables are read. Employees without a valid contract are blocked & reported. */
export async function calculatePeriod(db: TenantDb, periodId: string, by: string, onProgress?: (pct: number) => Promise<void>) {
  const period = await db.payrollPeriod.findUnique({ where: { id: periodId } });
  if (!period) throw new DomainError('NOT_FOUND', 'Period not found', 404);
  if (period.status === 'CLOSED') throw new DomainError('PAYROLL_PERIOD_LOCKED', 'Closed period', 423);
  if (period.status === 'APPROVED') throw new DomainError('INVALID_STATE', 'Approved period: reopen the approval before recalculating', 409);
  const start = period.startDate, end = period.endDate;
  const periodDays = daysBetweenInclusive(start, end);
  const params = await paramMap(db, end);
  const brackets = await db.taxBracket.findMany({ where: { scheme: 'ITS', effectiveFrom: { lte: end } }, orderBy: [{ effectiveFrom: 'desc' }, { lowerBound: 'asc' }] });
  const latestFrom = brackets[0]?.effectiveFrom?.getTime();
  const activeBrackets = brackets.filter((b) => b.effectiveFrom.getTime() === latestFrom);
  const itsMethod = await getSetting<ItsMethod>(db, 'payroll.itsMethod', 'PROGRESSIVE');
  const rubrics = new Map((await db.payrollRubric.findMany({ where: { active: true } })).map((r) => [r.code, r]));
  await carryOverVariables(db, periodId);
  const bases = new Map((await db.payrollBase.findMany({ where: { active: true } })).map((b) => [b.code, b.rubricCodes]));
  const templates = new Map((await db.payrollTemplate.findMany({ where: { active: true }, include: { lines: true } })).map((t) => [t.id, t.lines]));
  const loansByEmp = new Map<string, { id: string; rubricCode: string; label: string; installment: number; remaining: number; suspended: boolean }[]>();
  for (const l of await db.employeeLoan.findMany({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] }, startDate: { lte: end } }, include: { repayments: true } })) {
    const arr = loansByEmp.get(l.employeeId) ?? [];
    arr.push({ id: l.id, rubricCode: l.rubricCode, label: l.label, installment: num(l.installment), remaining: loanRemaining(l), suspended: l.status === 'SUSPENDED' });
    loansByEmp.set(l.employeeId, arr);
  }
  const companyFilter = period.companyId ? { companyId: period.companyId } : {};
  // Payroll population: employed at any time during the period
  const employees = await db.employee.findMany({ where: { deletedAt: null, hireDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }], ...companyFilter }, orderBy: { matricule: 'asc' } });
  const anomalies: AnomalyIn[] = [];
  const calculated = new Set<string>();
  let i = 0;
  for (const e of employees) {
    i++;
    const contract = await findCoveringContract(db, e.id, start, end);
    if (!contract) {
      anomalies.push({ type: 'NO_VALID_CONTRACT', severity: 'CRITICAL', employeeId: e.id, message: `${e.matricule} ${e.lastName}: no valid contract covering ${period.code} — payroll blocked (planning/attendance unaffected)` });
      continue;
    }
    const s = new Date(Math.max(start.getTime(), contract.startDate.getTime(), e.hireDate.getTime()));
    const ends = [end.getTime(), contract.endDate?.getTime() ?? Infinity, e.exitDate?.getTime() ?? Infinity];
    const en = new Date(Math.min(...ends));
    const covered = en >= s ? daysBetweenInclusive(s, en) : 0;
    let monthly = num(contract.baseSalary);
    for (const a of contract.amendments) if (a.newSalary !== null && a.effectiveDate <= end) monthly = num(a.newSalary);
    const fixed = (await db.employeeFixedElement.findMany({ where: { employeeId: e.id, startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }] } })).map((f) => ({ rubricCode: f.rubricCode, amount: num(f.amount) }));
    const variables = (await db.payrollVariable.findMany({ where: { periodId, employeeId: e.id, status: 'APPROVED' } })).map((v) => ({ id: v.id, rubricCode: v.rubricCode, quantity: v.quantity === null ? null : num(v.quantity), amount: v.amount === null ? null : num(v.amount), source: v.source }));
    const fixedCodes = new Set(fixed.map((f) => f.rubricCode));
    const templateLines = (e.payrollTemplateId ? templates.get(e.payrollTemplateId) ?? [] : []).filter((l) => !fixedCodes.has(l.rubricCode)).map((l) => ({ rubricCode: l.rubricCode, quantity: l.quantity === null ? null : num(l.quantity), amount: l.amount === null ? null : num(l.amount) }));
    const leaving = !!e.exitDate && e.exitDate >= start && e.exitDate <= end;
    // suspended loans are skipped, except at the final settlement where the whole balance is recovered
    const loans = (loansByEmp.get(e.id) ?? []).filter((l) => !l.suspended || leaving).map((l) => ({ id: l.id, rubricCode: l.rubricCode, label: l.label, amount: loanDue(l.remaining, l.installment, leaving) })).filter((l) => l.amount > 0);
    let r: CalcResult;
    try {
      r = computePayslip({ employeeId: e.id, contractId: contract.id, monthlySalary: monthly, coveredDays: covered, periodDays, fixed, variables, rubrics, params, brackets: activeBrackets, itsMethod, templateLines, loans, bases, seniorityRate: seniorityRate(e.seniorityDate ?? e.hireDate, end, params) });
    } catch (err) {
      anomalies.push({ type: 'CALCULATION_ERROR', severity: 'CRITICAL', employeeId: e.id, message: `${e.matricule}: ${(err as Error).message}` });
      continue;
    }
    await db.$transaction(async (tx) => {
      const ps = await tx.payslip.upsert({
        where: { periodId_employeeId: { periodId, employeeId: e.id } },
        update: { contractId: r.contractId, workedDays: r.workedDays, baseSalary: r.baseSalary, gross: r.gross, socialBase: r.socialBase, taxableBase: r.taxableBase, employeeContrib: r.employeeContrib, employerContrib: r.employerContrib, incomeTax: r.incomeTax, otherDeductions: r.otherDeductions, net: r.net, status: 'DRAFT', calculatedAt: new Date() },
        create: { periodId, employeeId: e.id, contractId: r.contractId, workedDays: r.workedDays, baseSalary: r.baseSalary, gross: r.gross, socialBase: r.socialBase, taxableBase: r.taxableBase, employeeContrib: r.employeeContrib, employerContrib: r.employerContrib, incomeTax: r.incomeTax, otherDeductions: r.otherDeductions, net: r.net },
      });
      await tx.payslipLine.deleteMany({ where: { payslipId: ps.id } });
      await tx.payslipLine.createMany({ data: r.lines.map((l) => ({ payslipId: ps.id, rubricCode: l.rubricCode, label: l.label, kind: l.kind, base: l.base, rate: l.rate, quantity: l.quantity, amount: l.amount, employerAmount: l.employerAmount, source: l.source, sourceRef: l.sourceRef, order: l.order })) });
    });
    calculated.add(e.id);
    if (r.net < 0) anomalies.push({ type: 'NEGATIVE_AMOUNT', severity: 'CRITICAL', employeeId: e.id, message: `${e.matricule}: negative net pay (${r.net})`, details: { net: r.net } });
    const factor = params.get('UNUSUAL_ITEM_FACTOR', 0.5);
    for (const l of r.lines.filter((x) => x.source !== 'CONTRACT' && x.source !== 'SYSTEM')) {
      if (Math.abs(l.amount) > factor * r.baseSalary && r.baseSalary > 0) anomalies.push({ type: 'UNUSUAL_ITEM', severity: 'WARNING', employeeId: e.id, message: `${e.matricule}: unusual amount on ${l.rubricCode} (${l.amount})`, details: { rubric: l.rubricCode, amount: l.amount } });
      if (l.amount < 0 && l.kind === 'EARNING' && (rubrics.get(l.rubricCode)?.sign ?? 1) > 0) anomalies.push({ type: 'NEGATIVE_AMOUNT', severity: 'WARNING', employeeId: e.id, message: `${e.matricule}: negative earning ${l.rubricCode}` });
    }
    if (onProgress && i % 25 === 0) await onProgress(Math.round((i / employees.length) * 100));
  }
  // remove payslips of employees no longer eligible (e.g. contract removed) — recalculation is idempotent
  await db.payslip.deleteMany({ where: { periodId, employeeId: { notIn: [...calculated] } } });

  // ── Controls ──
  const prevEnd = addDays(start, -1);
  const prev = await db.payrollPeriod.findFirst({ where: { endDate: prevEnd } });
  const threshold = params.get('SALARY_VARIATION_THRESHOLD', 0.2);
  const slips = await db.payslip.findMany({ where: { periodId }, include: { employee: { select: { matricule: true, lastName: true, exitDate: true, status: true } } } });
  if (prev) {
    const prevSlips = new Map((await db.payslip.findMany({ where: { periodId: prev.id } })).map((p) => [p.employeeId, num(p.net)]));
    for (const s of slips) {
      const p = prevSlips.get(s.employeeId);
      if (p && p > 0 && Math.abs(num(s.net) - p) / p > threshold) anomalies.push({ type: 'SALARY_VARIATION', severity: 'WARNING', employeeId: s.employeeId, message: `${s.employee.matricule}: net ${p} → ${num(s.net)} (${Math.round(((num(s.net) - p) / p) * 100)}% vs ${prev.code})`, details: { previous: p, current: num(s.net) } });
    }
  }
  for (const s of slips) if (s.employee.exitDate && s.employee.exitDate < start) anomalies.push({ type: 'TERMINATED_INCLUDED', severity: 'CRITICAL', employeeId: s.employeeId, message: `${s.employee.matricule}: terminated on ${ymd(s.employee.exitDate)} but included in payroll` });
  const exitedWithVars = await db.payrollVariable.findMany({ where: { periodId, status: 'APPROVED', employee: { exitDate: { lt: start } } }, select: { employeeId: true }, distinct: ['employeeId'] });
  for (const v of exitedWithVars) anomalies.push({ type: 'TERMINATED_INCLUDED', severity: 'WARNING', employeeId: v.employeeId, message: 'Approved variables exist for an employee who left before the period' });
  const dupVars = await db.payrollVariable.groupBy({ by: ['employeeId', 'rubricCode', 'amount', 'quantity'], where: { periodId, status: 'APPROVED', source: { in: ['IMPORT', 'MANUAL'] } }, _count: true, having: { employeeId: { _count: { gt: 1 } } } });
  for (const g of dupVars) anomalies.push({ type: 'DUPLICATE_ITEM', severity: 'WARNING', employeeId: g.employeeId, message: `Possible duplicate ${g.rubricCode} (${g._count} identical lines)` });
  const dupSlips = await db.payslip.groupBy({ by: ['employeeId'], where: { periodId }, _count: true, having: { employeeId: { _count: { gt: 1 } } } });
  for (const g of dupSlips) anomalies.push({ type: 'DUPLICATE_PAYSLIP', severity: 'CRITICAL', employeeId: g.employeeId, message: 'More than one payslip for the employee in this period' });
  // Headcount reconciliation uses the SAME population rule as reporting (as of period end)
  const hrPop = await db.employee.findMany({ where: { AND: [populationWhere(null, { asOf: ymd(end), companyId: period.companyId ?? undefined })] }, select: { id: true, matricule: true, lastName: true } });
  const paid = new Set(slips.map((s) => s.employeeId));
  const missing = hrPop.filter((e) => !paid.has(e.id));
  for (const m of missing) anomalies.push({ type: 'ACTIVE_MISSING', severity: 'WARNING', employeeId: m.id, message: `${m.matricule} ${m.lastName}: active employee missing from payroll` });
  const paidActive = hrPop.filter((e) => paid.has(e.id)).length;
  if (hrPop.length !== slips.length) anomalies.push({ type: 'HEADCOUNT_MISMATCH', severity: 'INFO', message: `HR headcount at ${ymd(end)}: ${hrPop.length} — payslips: ${slips.length} (of which active at period end: ${paidActive}; leavers during period: ${slips.length - paidActive})`, details: { hrHeadcount: hrPop.length, paid: slips.length, missing: missing.length } });
  if (params.unvalidated.length) anomalies.push({ type: 'UNVALIDATED_RULES', severity: 'WARNING', message: `Legal parameters not yet validated by a local payroll specialist: ${params.unvalidated.join(', ')}` });

  // upsert anomalies; anomalies no longer detected are auto-resolved
  const keys: string[] = [];
  for (const a of anomalies) {
    const key = `${periodId}|${a.type}|${a.employeeId ?? '-'}|${a.type === 'UNUSUAL_ITEM' || a.type === 'DUPLICATE_ITEM' ? JSON.stringify(a.details ?? a.message).slice(0, 80) : ''}`;
    keys.push(key);
    await db.payrollAnomaly.upsert({ where: { key }, update: { message: a.message, severity: a.severity, details: (a.details as object) ?? undefined }, create: { key, periodId, employeeId: a.employeeId, type: a.type, severity: a.severity, message: a.message, details: (a.details as object) ?? undefined } });
  }
  await db.payrollAnomaly.updateMany({ where: { periodId, key: { notIn: keys }, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'RESOLVED', resolution: 'Auto-resolved on recalculation', resolvedBy: 'system', resolvedAt: new Date() } });
  await db.payrollPeriod.update({ where: { id: periodId }, data: { status: 'CALCULATED' } });
  await db.payrollPeriodEvent.create({ data: { periodId, action: 'CALCULATE', by } });
  const totals = slips.reduce((t, s) => ({ gross: t.gross + num(s.gross), net: t.net + num(s.net), employer: t.employer + num(s.employerContrib), tax: t.tax + num(s.incomeTax) }), { gross: 0, net: 0, employer: 0, tax: 0 });
  return { payslips: slips.length, blocked: anomalies.filter((a) => a.type === 'NO_VALID_CONTRACT').length, anomalies: anomalies.length, totals: { gross: round2(totals.gross), net: round2(totals.net), employer: round2(totals.employer), tax: round2(totals.tax) } };
}
