import type { TenantDb } from '../tenancy/tenant-clients.service';
import { d } from '../common/dates';

export const EMPLOYEE_TARGETS: Record<string, { type: 'string' | 'date' | 'int' | 'decimal' | 'code'; perm?: string; codeModel?: string; field?: string }> = {
  matricule: { type: 'string' },
  lastName: { type: 'string' }, firstName: { type: 'string' }, gender: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' },
  address: { type: 'string', perm: 'employees.sensitive' }, birthDate: { type: 'date', perm: 'employees.sensitive' }, birthPlace: { type: 'string', perm: 'employees.sensitive' },
  nationality: { type: 'string', perm: 'employees.sensitive' }, maritalStatus: { type: 'string', perm: 'employees.sensitive' }, childrenCount: { type: 'int', perm: 'employees.sensitive' },
  idDocType: { type: 'string', perm: 'employees.sensitive' }, idDocNumber: { type: 'string', perm: 'employees.sensitive' },
  bankName: { type: 'string', perm: 'employees.sensitive' }, bankAccount: { type: 'string', perm: 'employees.sensitive' },
  baseSalary: { type: 'decimal', perm: 'salary.view' }, hireDate: { type: 'date' }, seniorityDate: { type: 'date' },
  companyCode: { type: 'code', codeModel: 'company', field: 'companyId' }, establishmentCode: { type: 'code', codeModel: 'establishment', field: 'establishmentId' },
  departmentCode: { type: 'code', codeModel: 'department', field: 'departmentId' }, positionCode: { type: 'code', codeModel: 'position', field: 'positionId' },
  categoryCode: { type: 'code', codeModel: 'professionalCategory', field: 'categoryId' },
};
export const VARIABLE_TARGETS = ['matricule', 'rubricCode', 'quantity', 'amount', 'forPeriodCode'];

export function has(perms: string[], p: string) {
  return perms.includes('*') || perms.includes(p) || perms.includes(`${p.split('.')[0]}.*`);
}

/**
 * Apply ACCEPTED rows of an import job. Only mapped, non-empty cells are written:
 * fields not targeted by the import are never overwritten. Each row is applied atomically.
 */
export async function applyImport(db: TenantDb, jobId: string, userName: string, rowIds: string[] | undefined, perms: string[]) {
  const job = await db.importJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error('Import job not found');
  await db.importJob.update({ where: { id: jobId }, data: { status: 'APPLYING' } });
  const rows = await db.importRow.findMany({ where: { jobId, status: 'ACCEPTED', ...(rowIds?.length ? { id: { in: rowIds } } : {}) }, orderBy: { rowNumber: 'asc' } });
  let applied = 0;
  const failures: { row: number; error: string }[] = [];
  const period = job.periodId ? await db.payrollPeriod.findUnique({ where: { id: job.periodId } }) : null;
  for (const r of rows) {
    const data = r.data as Record<string, string | number | null>;
    try {
      if (job.type === 'EMPLOYEES') {
        await db.$transaction(async (tx) => {
          const emp = await tx.employee.findUnique({ where: { matricule: String(data.matricule) } });
          if (!emp) throw new Error('UNKNOWN_MATRICULE');
          const upd: Record<string, unknown> = {};
          const old: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(data)) {
            if (k === 'matricule' || v === null || v === '' || v === undefined) continue; // selective: empty cells never overwrite
            const t = EMPLOYEE_TARGETS[k];
            if (!t) continue;
            if (t.perm && !has(perms, t.perm)) continue;
            if (t.type === 'code') {
              const ref = await (tx as unknown as Record<string, { findUnique: (a: unknown) => Promise<{ id: string } | null> }>)[t.codeModel!].findUnique({ where: { code: String(v) } });
              if (!ref) throw new Error(`UNKNOWN_CODE ${k}=${v}`);
              upd[t.field!] = ref.id; old[t.field!] = (emp as Record<string, unknown>)[t.field!];
            } else {
              upd[k] = t.type === 'date' ? d(String(v)) : t.type === 'int' ? parseInt(String(v), 10) : t.type === 'decimal' ? Number(v) : String(v);
              old[k] = (emp as Record<string, unknown>)[k];
            }
          }
          if (!Object.keys(upd).length) return;
          await tx.employee.update({ where: { id: emp.id }, data: upd });
          await tx.employeeHistory.create({ data: { employeeId: emp.id, kind: 'baseSalary' in upd ? 'SALARY_CHANGE' : 'UPDATE', effectiveDate: d(new Date()), oldValues: JSON.parse(JSON.stringify(old)), newValues: JSON.parse(JSON.stringify(upd)), reason: `Import ${job.fileName} (ligne ${r.rowNumber})`, createdBy: userName } });
        });
      } else {
        if (!period) throw new Error('NO_PERIOD');
        const emp = await db.employee.findUnique({ where: { matricule: String(data.matricule) } });
        const rub = await db.payrollRubric.findUnique({ where: { code: String(data.rubricCode) } });
        if (!emp || !rub) throw new Error('UNKNOWN_REFERENCE');
        const key = `IMP:${period.code}:${data.matricule}:${data.rubricCode}:${data.forPeriodCode ?? ''}`;
        const existing = await db.payrollVariable.findUnique({ where: { idempotencyKey: key } });
        const qty = data.quantity === null || data.quantity === '' || data.quantity === undefined ? null : Number(data.quantity);
        const amt = data.amount === null || data.amount === '' || data.amount === undefined ? null : Number(data.amount);
        if (existing) {
          if (existing.status !== 'PENDING') throw new Error('ALREADY_APPROVED: reject the existing variable or use an adjustment');
          await db.payrollVariable.update({ where: { id: existing.id }, data: { ...(qty !== null ? { quantity: qty } : {}), ...(amt !== null ? { amount: amt } : {}), importJobId: jobId } });
        } else {
          await db.payrollVariable.create({ data: { periodId: period.id, employeeId: emp.id, rubricCode: rub.code, quantity: qty, amount: amt, source: 'IMPORT', sourceRef: `${job.fileName}#${r.rowNumber}`, forPeriodCode: data.forPeriodCode ? String(data.forPeriodCode) : null, status: rub.requiresApproval ? 'PENDING' : 'APPROVED', idempotencyKey: key, importJobId: jobId, createdBy: userName } });
        }
      }
      await db.importRow.update({ where: { id: r.id }, data: { status: 'APPLIED', appliedAt: new Date() } });
      applied++;
    } catch (e) {
      const msg = (e as Error).message;
      failures.push({ row: r.rowNumber, error: msg });
      await db.importRow.update({ where: { id: r.id }, data: { status: 'REJECTED', errors: [msg.includes('PAYROLL_PERIOD_LOCKED') ? 'PAYROLL_PERIOD_LOCKED' : msg.slice(0, 200)] } });
    }
  }
  const counts = await db.importRow.groupBy({ by: ['status'], where: { jobId }, _count: true });
  const c = (s: string) => counts.find((x) => x.status === s)?._count ?? 0;
  await db.importJob.update({ where: { id: jobId }, data: { status: 'APPLIED', appliedRows: c('APPLIED'), acceptedRows: c('ACCEPTED') + c('APPLIED'), rejectedRows: c('REJECTED'), finishedAt: new Date() } });
  await db.auditEvent.create({ data: { userName, action: 'IMPORT_APPLY', entity: 'importJob', entityId: jobId, newValues: { type: job.type, file: job.fileName, applied, failures: failures.slice(0, 50) } } });
  return { applied, failures };
}
