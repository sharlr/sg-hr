import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/tenant';

/** Consistent error envelope: { error: CODE, message, details? }. Maps DB invariant violations to domain codes. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private log = new Logger('Errors');
  catch(ex: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();
    if (ex instanceof HttpException) {
      const body = ex.getResponse();
      const payload = typeof body === 'string' ? { error: 'HTTP_ERROR', message: body } : (body as Record<string, unknown>);
      if (!payload.error || typeof payload.error !== 'string' || payload.error === 'Bad Request' || payload.error === 'Not Found') {
        payload.error = ex.getStatus() === 404 ? 'NOT_FOUND' : 'HTTP_ERROR';
      }
      return res.status(ex.getStatus()).json(payload);
    }
    const msg = (ex as Error)?.message || '';
    const code = (ex as { code?: string })?.code;
    if (ex instanceof Prisma.PrismaClientKnownRequestError || code?.startsWith('P')) {
      if (code === 'P2002') return res.status(409).json({ error: 'DUPLICATE', message: `Duplicate value: ${JSON.stringify((ex as { meta?: { target?: unknown } }).meta?.target ?? '')}` });
      if (code === 'P2003') return res.status(400).json({ error: 'INVALID_REFERENCE', message: 'Referenced record does not exist or is still in use' });
      if (code === 'P2025') return res.status(404).json({ error: 'NOT_FOUND', message: 'Record not found' });
    }
    if (/PAYROLL_PERIOD_LOCKED/.test(msg)) return res.status(423).json({ error: 'PAYROLL_PERIOD_LOCKED', message: 'The payroll period is closed. An authorised, audited reopen is required.' });
    if (/AUDIT_APPEND_ONLY/.test(msg)) return res.status(403).json({ error: 'AUDIT_APPEND_ONLY', message: 'Audit events are immutable' });
    if (/SHIFT_HAS_FACTS/.test(msg)) return res.status(409).json({ error: 'SHIFT_HAS_FACTS', message: 'This shift already has attendance facts; it cannot be re-timed or re-assigned.' });
    if (/contract_no_overlap/.test(msg)) return res.status(409).json({ error: 'CONTRACT_OVERLAP', message: 'This employee already has an active contract overlapping these dates.' });
    if (/shift_no_overlap/.test(msg)) return res.status(409).json({ error: 'SHIFT_OVERLAP', message: 'Double assignment: the employee already has an overlapping shift.' });
    if (/_chk/.test(msg)) return res.status(400).json({ error: 'CONSTRAINT_VIOLATION', message: 'Inconsistent values (dates or amounts)' });
    this.log.error(`${req?.method} ${req?.url}: ${msg}`, (ex as Error)?.stack);
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected error' });
  }
}
