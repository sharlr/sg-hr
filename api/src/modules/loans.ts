import { Body, Controller, Get, Injectable, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '../../generated/tenant';
import { C, Ctx, Perm } from '../common/context';
import { parse, zDate } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { d, ymd } from '../common/dates';
import { num, round2 } from '../common/num';
import { DATE_ONLY, employeeScope, serialize } from '../resources/resource.service';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { loanRemaining } from './payroll-engine';

/** Projected instalments from a month onwards until the balance is repaid (first of each month, YYYY-MM). */
export function projectSchedule(remaining: number, installment: number, fromMonth: string) {
  const out: { month: string; amount: number; balanceAfter: number }[] = [];
  let left = round2(remaining);
  let [y, m] = fromMonth.split('-').map(Number);
  while (left > 0 && installment > 0 && out.length < 240) {
    const amount = round2(Math.min(installment, left));
    left = round2(left - amount);
    out.push({ month: `${y}-${String(m).padStart(2, '0')}`, amount, balanceAfter: left });
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** On payroll close: each LOAN payslip line becomes a repayment of that period; repaid loans are closed. */
export async function recordLoanRepayments(tx: Prisma.TransactionClient, periodId: string, periodEnd: Date) {
  const lines = await tx.payslipLine.findMany({ where: { source: 'LOAN', payslip: { periodId } }, include: { payslip: { include: { employee: { select: { exitDate: true } } } } } });
  for (const l of lines) {
    if (!l.sourceRef) continue;
    const exit = l.payslip.employee.exitDate;
    await tx.loanRepayment.upsert({
      where: { loanId_periodId: { loanId: l.sourceRef, periodId } },
      update: { amount: Math.abs(num(l.amount)) },
      create: { loanId: l.sourceRef, periodId, date: periodEnd, amount: Math.abs(num(l.amount)), kind: exit && exit <= periodEnd ? 'FINAL' : 'SCHEDULED', createdBy: 'payroll' },
    });
  }
  const touched = [...new Set(lines.map((l) => l.sourceRef).filter(Boolean))] as string[];
  for (const loan of await tx.employeeLoan.findMany({ where: { id: { in: touched } }, include: { repayments: true } })) {
    if (loanRemaining(loan) <= 0 && loan.status !== 'CLOSED') await tx.employeeLoan.update({ where: { id: loan.id }, data: { status: 'CLOSED' } });
  }
}

/** On payroll reopen: the period's repayments are removed so the recalculation deducts them again; loans re-open if needed. */
export async function undoLoanRepayments(tx: Prisma.TransactionClient, periodId: string) {
  const reps = await tx.loanRepayment.findMany({ where: { periodId } });
  await tx.loanRepayment.deleteMany({ where: { periodId } });
  for (const loan of await tx.employeeLoan.findMany({ where: { id: { in: reps.map((r) => r.loanId) }, status: 'CLOSED' }, include: { repayments: true } })) {
    if (loanRemaining(loan) > 0) await tx.employeeLoan.update({ where: { id: loan.id }, data: { status: 'ACTIVE' } });
  }
}

/** Outstanding balance of all loans of an employee (shown on the departure / final settlement). */
export async function outstandingLoans(db: TenantDb | Prisma.TransactionClient, employeeId: string) {
  const loans = await db.employeeLoan.findMany({ where: { employeeId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, include: { repayments: true } });
  return round2(loans.reduce((s, l) => s + Math.max(0, loanRemaining(l)), 0));
}

@Injectable()
export class LoansService {
  constructor(private audit: AuditService) {}

  private async get(ctx: Ctx, id: string) {
    const l = await ctx.db.employeeLoan.findFirst({ where: { id, employee: employeeScope(ctx.user) }, include: { repayments: { orderBy: { date: 'asc' } }, employee: { select: { id: true, matricule: true, lastName: true, firstName: true } } } });
    if (!l) throw notFound('Loan');
    return l;
  }

  /** Balance, history and projected schedule (starting the month after the last recorded repayment, or the start month). */
  async detail(ctx: Ctx, id: string) {
    const l = await this.get(ctx, id);
    const remaining = loanRemaining(l);
    const last = l.repayments.filter((r) => r.kind !== 'EARLY').at(-1);
    const from = last ? new Date(Date.UTC(last.date.getUTCFullYear(), last.date.getUTCMonth() + 1, 1)) : l.startDate;
    const fromMonth = ymd(from).slice(0, 7);
    return serialize({ ...l, repaid: round2(num(l.principal) - remaining), remaining, schedule: l.status === 'CLOSED' ? [] : projectSchedule(remaining, num(l.installment), fromMonth) }, DATE_ONLY);
  }

  async setStatus(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'CLOSED']), reason: z.string().min(3).max(500) }), body);
    const l = await this.get(ctx, id);
    if (dto.status === 'CLOSED' && loanRemaining(l) > 0 && !ctx.user.perms.has('*') && !ctx.user.perms.has('payroll.validate')) throw new DomainError('FORBIDDEN', 'Closing a loan with an outstanding balance requires payroll.validate', 403);
    await ctx.db.employeeLoan.update({ where: { id }, data: { status: dto.status, notes: [l.notes, `${ymd(new Date())} ${dto.status}: ${dto.reason}`].filter(Boolean).join('\n') } });
    await this.audit.log(ctx, 'UPDATE', 'employeeLoan', id, { status: l.status }, { status: dto.status }, dto.reason);
    return { ok: true };
  }

  /** Early (anticipated) repayment outside payroll: reduces the balance; the loan closes when fully repaid. */
  async repay(ctx: Ctx, id: string, body: unknown) {
    const dto = parse(z.object({ amount: z.coerce.number().positive(), date: zDate, notes: z.string().max(500).optional() }), body);
    const l = await this.get(ctx, id);
    const remaining = loanRemaining(l);
    if (l.status === 'CLOSED') throw new DomainError('INVALID_STATE', 'Loan already closed', 409);
    if (dto.amount > remaining) throw new DomainError('VALIDATION_FAILED', `Amount exceeds the outstanding balance (${remaining})`, 400, { remaining });
    await ctx.db.$transaction(async (tx) => {
      await tx.loanRepayment.create({ data: { loanId: id, date: d(dto.date), amount: dto.amount, kind: 'EARLY', notes: dto.notes, createdBy: ctx.user.name } });
      if (round2(remaining - dto.amount) <= 0) await tx.employeeLoan.update({ where: { id }, data: { status: 'CLOSED' } });
    });
    await this.audit.log(ctx, 'CREATE', 'loanRepayment', id, null, dto);
    return { ok: true, remaining: round2(remaining - dto.amount) };
  }

  async outstanding(ctx: Ctx, employeeId: string) {
    return { employeeId, outstanding: await outstandingLoans(ctx.db, employeeId) };
  }
}

@ApiTags('loans')
@Controller('loans')
export class LoansController {
  constructor(private svc: LoansService) {}
  @Get('outstanding') @Perm('payroll.view') outstanding(@C() ctx: Ctx, @Query('employeeId') employeeId: string) { return this.svc.outstanding(ctx, employeeId); }
  @Get(':id') @Perm('payroll.view') detail(@C() ctx: Ctx, @Param('id') id: string) { return this.svc.detail(ctx, id); }
  @Post(':id/status') @Perm('payroll.update') status(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.setStatus(ctx, id, b); }
  @Post(':id/repay') @Perm('payroll.update') repay(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.repay(ctx, id, b); }
}
