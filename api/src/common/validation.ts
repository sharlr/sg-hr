import { z, ZodTypeAny } from 'zod';
import { DomainError } from './errors';

/** DTO validation (server-side, always). Returns parsed value or throws 400 with field errors. */
export function parse<T extends ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const fields = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code }));
    throw new DomainError('VALIDATION_FAILED', 'Validation failed', 400, fields);
  }
  return r.data;
}
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const zId = z.string().uuid();
