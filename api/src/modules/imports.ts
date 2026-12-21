import { Body, Controller, Get, Injectable, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createHash } from 'crypto';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { C, can, Ctx, Perm } from '../common/context';
import { parse } from '../common/validation';
import { DomainError, notFound } from '../common/errors';
import { AuditService } from '../common/audit.service';
import { DATE_ONLY, serialize } from '../resources/resource.service';
import { JobsService } from '../jobs/jobs.service';
import { EMPLOYEE_TARGETS, has, VARIABLE_TARGETS } from './imports-apply';

const TYPES = ['EMPLOYEES', 'PAYROLL_VARIABLES'] as const;
const MAX_ROWS = 20000;

function cellValue(v: ExcelJS.CellValue): string | number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result as ExcelJS.CellValue);
    if ('text' in v) return String(v.text);
    if ('richText' in v) return v.richText.map((x) => x.text).join('');
    return String(v);
  }
  return typeof v === 'string' ? v.trim() : typeof v === 'boolean' ? String(v) : v;
}

async function parseFile(buf: Buffer, name: string): Promise<{ headers: string[]; rows: (string | number | null)[][] }> {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(name)) {
    const text = buf.toString('utf8').replace(/^﻿/, '');
    const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    await wb.csv.read(Readable.from([text]), { parserOptions: { delimiter: sep } });
  } else if (/\.xlsx$/i.test(name)) {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } else throw new DomainError('UNSUPPORTED_FORMAT', 'Supported formats: .xlsx, .csv', 400);
  const ws = wb.worksheets[0];
  if (!ws) throw new DomainError('EMPTY_FILE', 'No worksheet found', 400);
  const all: (string | number | null)[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as ExcelJS.CellValue[]).slice(1).map(cellValue);
    all.push(vals);
  });
  if (!all.length) throw new DomainError('EMPTY_FILE', 'The file is empty', 400);
  const headers = all[0].map((h) => String(h ?? '').trim());
  return { headers, rows: all.slice(1).filter((r) => r.some((c) => c !== null && c !== '')) };
}

/** Auto-mapping: header text → target field (case/accents-insensitive, FR/EN synonyms). */
const SYNONYMS: Record<string, string[]> = {
  matricule: ['matricule', 'employee number', 'employeenumber', 'id', 'no'], lastName: ['nom', 'lastname', 'last name', 'surname'], firstName: ['prenom', 'firstname', 'first name'],
  phone: ['telephone', 'tel', 'phone'], email: ['email', 'mail', 'courriel'], baseSalary: ['salaire', 'salaire de base', 'basesalary', 'salary'], bankName: ['banque', 'bank'], bankAccount: ['compte', 'rib', 'iban', 'bankaccount', 'account'],
  rubricCode: ['rubrique', 'code rubrique', 'rubriccode', 'item', 'element'], quantity: ['quantite', 'qte', 'quantity', 'heures', 'hours', 'jours'], amount: ['montant', 'amount', 'valeur'], forPeriodCode: ['periode rappel', 'forperiod', 'forperiodcode'],
  hireDate: ['date embauche', 'date premiere embauche', 'hiredate'], seniorityDate: ['date anciennete', 'senioritydate'], birthDate: ['date naissance', 'birthdate'], address: ['adresse', 'address'],
};
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();

@Injectable()
export class ImportsService {
  constructor(private audit: AuditService, private jobs: JobsService) {}

  targets(ctx: Ctx, type: string) {
    if (type === 'EMPLOYEES') return Object.entries(EMPLOYEE_TARGETS).filter(([, t]) => !t.perm || can(ctx.user, t.perm)).map(([k]) => k);
    return VARIABLE_TARGETS;
  }

  suggest(headers: string[], targets: string[]) {
    const m: Record<string, string> = {};
    headers.forEach((h) => {
      const n = norm(h);
      const hit = targets.find((t) => norm(t) === n || (SYNONYMS[t] ?? []).some((s) => norm(s) === n));
      if (hit && !Object.values(m).includes(hit)) m[h] = hit;
    });
    return m;
  }

  async upload(ctx: Ctx, file: Express.Multer.File | undefined, type: string, periodId?: string, force?: boolean) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'File is required', 400);
    if (!TYPES.includes(type as never)) throw new DomainError('VALIDATION_FAILED', 'Unknown import type', 400);
    if (type === 'PAYROLL_VARIABLES') {
      if (!periodId) throw new DomainError('VALIDATION_FAILED', 'A payroll period is required', 400);
      const p = await ctx.db.payrollPeriod.findUnique({ where: { id: periodId } });
      if (!p) throw notFound('Payroll period');
      if (p.status === 'CLOSED') throw new DomainError('PAYROLL_PERIOD_LOCKED', 'The payroll period is closed', 423);
      if (!can(ctx.user, 'salary.view')) throw new DomainError('FORBIDDEN', 'Payroll imports require salary.view', 403);
    }
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    const dup = await ctx.db.importJob.findFirst({ where: { type, fileHash: hash, periodId: periodId ?? null, status: { in: ['APPLIED', 'APPLYING', 'QUEUED'] } } });
    if (dup && !force) throw new DomainError('DUPLICATE_IMPORT', `This exact file was already imported on ${dup.createdAt.toISOString().slice(0, 16)} by ${dup.createdBy}`, 409, { jobId: dup.id });
    const { headers, rows } = await parseFile(file.buffer, file.originalname);
    if (rows.length > MAX_ROWS) throw new DomainError('TOO_MANY_ROWS', `Maximum ${MAX_ROWS} rows per file`, 400);
    const job = await ctx.db.importJob.create({ data: { type, fileName: file.originalname, fileHash: hash, periodId: periodId ?? null, headers, totalRows: rows.length, createdBy: ctx.user.name } });
    await ctx.db.importRow.createMany({ data: rows.map((r, i) => ({ jobId: job.id, rowNumber: i + 2, data: Object.fromEntries(headers.map((h, j) => [h, r[j] ?? null])) })) });
    await this.audit.log(ctx, 'IMPORT_UPLOAD', 'importJob', job.id, null, { type, file: file.originalname, rows: rows.length, sha256: hash });
    const targets = this.targets(ctx, type);
    return { jobId: job.id, headers, totalRows: rows.length, targets, suggestedMapping: this.suggest(headers, targets), preview: rows.slice(0, 10) };
  }

  /** Pre-import validation with mapping. Produces accepted / rejected rows with reasons. Nothing is written to business tables. */
  async validate(ctx: Ctx, jobId: string, body: unknown) {
    const { mapping } = parse(z.object({ mapping: z.record(z.string()) }), body);
    const job = await ctx.db.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw notFound('Import job');
    if (['APPLIED', 'APPLYING', 'QUEUED'].includes(job.status) && job.status !== 'APPLIED') throw new DomainError('INVALID_STATE', 'Import is being applied', 409);
    const targets = this.targets(ctx, job.type);
    const mapped = Object.entries(mapping).filter(([, t]) => t);
    for (const [, t] of mapped) if (!targets.includes(t)) throw new DomainError('VALIDATION_FAILED', `Unknown or forbidden target field: ${t}`, 400);
    if (!mapped.some(([, t]) => t === 'matricule')) throw new DomainError('VALIDATION_FAILED', 'The matricule column must be mapped', 400);
    if (job.type === 'PAYROLL_VARIABLES' && !mapped.some(([, t]) => t === 'rubricCode')) throw new DomainError('VALIDATION_FAILED', 'The rubric column must be mapped', 400);
    const rows = await ctx.db.importRow.findMany({ where: { jobId, status: { not: 'APPLIED' } }, orderBy: { rowNumber: 'asc' } });
    const matricules = new Set((await ctx.db.employee.findMany({ select: { matricule: true, status: true, exitDate: true } })).map((e) => e.matricule));
    const exited = new Set((await ctx.db.employee.findMany({ where: { status: 'EXITED' }, select: { matricule: true } })).map((e) => e.matricule));
    const rubrics = new Map((await ctx.db.payrollRubric.findMany({ where: { active: true } })).map((r) => [r.code, r]));
    const codes: Record<string, Set<string>> = {};
    for (const [k, t] of Object.entries(EMPLOYEE_TARGETS)) if (t.type === 'code') codes[k] = new Set(((await (ctx.db as unknown as Record<string, { findMany: (a: unknown) => Promise<{ code: string }[]> }>)[t.codeModel!].findMany({ select: { code: true } })) as { code: string }[]).map((x) => x.code));
    const seen = new Map<string, number>();
    let accepted = 0, rejected = 0;
    for (const r of rows) {
      const src = r.data as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [h, t] of mapped) out[t] = src[h] ?? src[t] ?? null;
      const errors: string[] = [];
      const mat = out.matricule === null || out.matricule === undefined ? '' : String(out.matricule).trim();
      if (!mat) errors.push('MISSING_MATRICULE');
      else if (!matricules.has(mat)) errors.push('UNKNOWN_MATRICULE');
      const dupKey = job.type === 'EMPLOYEES' ? mat : `${mat}|${out.rubricCode}|${out.forPeriodCode ?? ''}`;
      if (mat) {
        if (seen.has(dupKey)) errors.push(`DUPLICATE_IN_FILE (row ${seen.get(dupKey)})`);
        else seen.set(dupKey, r.rowNumber);
      }
      if (job.type === 'PAYROLL_VARIABLES') {
        const rc = String(out.rubricCode ?? '').trim();
        const rub = rubrics.get(rc);
        if (!rc) errors.push('MISSING_RUBRIC');
        else if (!rub) errors.push('UNKNOWN_RUBRIC');
        else if (rub.source === 'SYSTEM') errors.push('SYSTEM_RUBRIC');
        const q = out.quantity, a = out.amount;
        if ((q === null || q === '') && (a === null || a === '')) errors.push('MISSING_VALUE');
        if (q !== null && q !== '' && q !== undefined && isNaN(Number(q))) errors.push('INVALID_NUMBER quantity');
        if (a !== null && a !== '' && a !== undefined && isNaN(Number(a))) errors.push('INVALID_NUMBER amount');
        if (rub && rub.calcMethod === 'AMOUNT' && (a === null || a === '')) errors.push('AMOUNT_REQUIRED');
        if (rub && rub.calcMethod.startsWith('QUANTITY') && (q === null || q === '')) errors.push('QUANTITY_REQUIRED');
        if (Number(a) < 0 && rub && rub.kind !== 'EARNING') errors.push('NEGATIVE_AMOUNT');
        if (exited.has(mat)) errors.push('EMPLOYEE_EXITED');
        if (out.forPeriodCode && !/^\d{4}-\d{2}$/.test(String(out.forPeriodCode))) errors.push('INVALID_PERIOD');
        out.rubricCode = rc;
      } else {
        for (const [k, v] of Object.entries(out)) {
          if (v === null || v === '' || k === 'matricule') continue;
          const t = EMPLOYEE_TARGETS[k];
          if (t.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) errors.push(`INVALID_DATE ${k}`);
          if ((t.type === 'int' || t.type === 'decimal') && isNaN(Number(v))) errors.push(`INVALID_NUMBER ${k}`);
          if (t.type === 'decimal' && Number(v) < 0) errors.push(`NEGATIVE_AMOUNT ${k}`);
          if (t.type === 'code' && !codes[k].has(String(v))) errors.push(`UNKNOWN_CODE ${k}=${v}`);
          if (k === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v))) errors.push('INVALID_EMAIL');
        }
        if (Object.entries(out).filter(([k, v]) => k !== 'matricule' && v !== null && v !== '').length === 0) errors.push('NOTHING_TO_UPDATE');
      }
      out.matricule = mat;
      if (errors.length) rejected++; else accepted++;
      await ctx.db.importRow.update({ where: { id: r.id }, data: { data: { ...(r.data as object), ...out, __mapped: true } as object, status: errors.length ? 'REJECTED' : 'ACCEPTED', errors } });
    }
    await ctx.db.importJob.update({ where: { id: jobId }, data: { mapping, status: 'VALIDATED', acceptedRows: accepted, rejectedRows: rejected } });
    await this.audit.log(ctx, 'IMPORT_VALIDATE', 'importJob', jobId, null, { mapping, accepted, rejected });
    return { accepted, rejected };
  }

  async apply(ctx: Ctx, jobId: string, body: unknown) {
    const { rowIds } = parse(z.object({ rowIds: z.array(z.string().uuid()).optional() }), body ?? {});
    const job = await ctx.db.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw notFound('Import job');
    if (!['VALIDATED', 'APPLIED'].includes(job.status)) throw new DomainError('INVALID_STATE', 'Validate the import before applying it', 409);
    const accepted = await ctx.db.importRow.count({ where: { jobId, status: 'ACCEPTED', ...(rowIds ? { id: { in: rowIds } } : {}) } });
    if (!accepted) throw new DomainError('NOTHING_TO_APPLY', 'No accepted rows to apply', 409);
    await ctx.db.importJob.update({ where: { id: jobId }, data: { status: 'QUEUED' } });
    const j = await this.jobs.enqueue('imports', 'apply', { tenant: ctx.tenant.code, userName: ctx.user.name, jobId, rowIds, perms: [...ctx.user.perms] });
    await this.audit.log(ctx, 'IMPORT_APPLY_REQUEST', 'importJob', jobId, null, { rows: accepted, selective: !!rowIds });
    return { queued: accepted, queueJobId: j.id };
  }

  /** Correct a rejected row in place (keeps original values in history) so it can be re-validated and selectively re-imported. */
  async correctRow(ctx: Ctx, jobId: string, rowId: string, body: unknown) {
    const { data } = parse(z.object({ data: z.record(z.union([z.string(), z.number(), z.null()])) }), body);
    const row = await ctx.db.importRow.findFirst({ where: { id: rowId, jobId } });
    if (!row) throw notFound('Row');
    if (row.status === 'APPLIED') throw new DomainError('INVALID_STATE', 'Row already applied', 409);
    const merged = { ...(row.data as object), ...data, __corrected: { by: ctx.user.name, at: new Date().toISOString(), previous: row.data } };
    await ctx.db.importRow.update({ where: { id: rowId }, data: { data: merged as object, status: 'PENDING', errors: [] } });
    await this.audit.log(ctx, 'IMPORT_CORRECT_ROW', 'importRow', rowId, row.data, data);
    return { ok: true };
  }

  async list(ctx: Ctx, type?: string) {
    return serialize(await ctx.db.importJob.findMany({ where: type ? { type } : {}, orderBy: { createdAt: 'desc' }, take: 100 }), DATE_ONLY);
  }

  async detail(ctx: Ctx, jobId: string, q: { status?: string; page?: string }) {
    const job = await ctx.db.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw notFound('Import job');
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const where = { jobId, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([ctx.db.importRow.count({ where }), ctx.db.importRow.findMany({ where, orderBy: { rowNumber: 'asc' }, skip: (page - 1) * 100, take: 100 })]);
    return serialize({ job, targets: this.targets(ctx, job.type), suggestedMapping: this.suggest(job.headers, this.targets(ctx, job.type)), rows, total, page, pageSize: 100 }, DATE_ONLY);
  }

  async template(ctx: Ctx, type: string, res: Response) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Import');
    if (type === 'EMPLOYEES') {
      const cols = this.targets(ctx, 'EMPLOYEES');
      ws.addRow(cols).font = { bold: true };
      ws.addRow(cols.map((c) => (c === 'matricule' ? 'S3000001' : c === 'phone' ? '+253 77 00 00 00' : '')));
    } else {
      ws.addRow(VARIABLE_TARGETS).font = { bold: true };
      ws.addRow(['S3000001', 'PRIME_RDT', '', 5000, '']);
      ws.addRow(['S3000002', 'HS_JOUR', 6, '', '']);
      const r = wb.addWorksheet('Rubriques');
      r.addRow(['code', 'libellé', 'méthode']).font = { bold: true };
      (await ctx.db.payrollRubric.findMany({ where: { active: true, source: { not: 'SYSTEM' } }, orderBy: { displayOrder: 'asc' } })).forEach((x) => r.addRow([x.code, x.label, x.calcMethod]));
    }
    ws.columns.forEach((c) => (c.width = 18));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="modele-import-${type.toLowerCase()}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  }
}

@ApiTags('imports')
@Controller('imports')
export class ImportsController {
  constructor(private svc: ImportsService) {}
  @Get() @Perm('imports.view') list(@C() ctx: Ctx, @Query('type') type?: string) { return this.svc.list(ctx, type); }
  @Get('templates/:type') @Perm('imports.view') template(@C() ctx: Ctx, @Param('type') type: string, @Res() res: Response) { return this.svc.template(ctx, type, res); }
  @Post() @Perm('imports.create') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  upload(@C() ctx: Ctx, @UploadedFile() file: Express.Multer.File, @Body() b: { type: string; periodId?: string; force?: string }) { return this.svc.upload(ctx, file, b.type, b.periodId || undefined, b.force === 'true'); }
  @Get(':id') @Perm('imports.view') detail(@C() ctx: Ctx, @Param('id') id: string, @Query() q: Record<string, string>) { return this.svc.detail(ctx, id, q); }
  @Post(':id/validate') @Perm('imports.create') validate(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.validate(ctx, id, b); }
  @Post(':id/apply') @Perm('imports.validate', 'imports.create') apply(@C() ctx: Ctx, @Param('id') id: string, @Body() b: unknown) { return this.svc.apply(ctx, id, b); }
  @Patch(':id/rows/:rowId') @Perm('imports.update') correct(@C() ctx: Ctx, @Param('id') id: string, @Param('rowId') rowId: string, @Body() b: unknown) { return this.svc.correctRow(ctx, id, rowId, b); }
}

export { has };
