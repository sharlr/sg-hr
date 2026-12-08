import { HttpException, HttpStatus } from '@nestjs/common';

/** Business-rule violation with a stable error code (translated client-side). */
export class DomainError extends HttpException {
  constructor(public code: string, message: string, status: number = HttpStatus.UNPROCESSABLE_ENTITY, details?: unknown) {
    super({ error: code, message, details }, status);
  }
}
export const notFound = (what: string) => new DomainError('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND);
export const forbidden = (msg = 'Permission denied') => new DomainError('FORBIDDEN', msg, HttpStatus.FORBIDDEN);
