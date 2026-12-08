/**
 * HTTP-level security tests: role boundaries are enforced by the API (not only hidden in the UI),
 * and tenant identity comes from the signed session, never from a client header.
 */
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { makeTenant, org, TestTenant } from './helpers';

let tt: TestTenant;
let app: INestApplication;
let base = '';
let absenceId = '';

async function login(email: string) {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant: tt.code, email, password: 'Role@123456789' }) });
  expect(r.status).toBe(201);
  return ((await r.json()) as any).token as string;
}
const get = (token: string, url: string, headers: Record<string, string> = {}) => fetch(`${base}/api${url}`, { headers: { authorization: `Bearer ${token}`, ...headers } });
const post = (token: string, url: string, body: unknown) => fetch(`${base}/api${url}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });

beforeAll(async () => {
  tt = await makeTenant();
  const o = await org(tt);
  const e = await o.employee({ salary: 150000 });
  const ab = await tt.db.absence.create({ data: { employeeId: e.id, date: new Date('2026-03-03T00:00:00Z'), endDate: new Date('2026-03-03T00:00:00Z'), source: 'CONTROLLER', status: 'OBSERVED', dedupKey: `${e.id}|x` } });
  absenceId = ab.id;
  const pwd = await bcrypt.hash('Role@123456789', 10);
  for (const [email, role] of [['ctl@test.s3', 'CONTROLLER'], ['hr@test.s3', 'HR_MANAGER'], ['pay@test.s3', 'PAYROLL_MANAGER']]) {
    const r = await tt.db.role.findUniqueOrThrow({ where: { code: role } });
    await tt.db.user.create({ data: { email, name: role, passwordHash: pwd, roles: { create: [{ roleId: r.id }] } } });
  }
  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0);
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
});
afterAll(async () => { await app?.close(); await tt?.cleanup(); });

describe('Role boundaries enforced server-side', () => {
  it('controller cannot qualify an absence', async () => {
    const tok = await login('ctl@test.s3');
    const r = await post(tok, `/qualification/absences/${absenceId}`, { decision: 'APPROVED' });
    expect(r.status).toBe(403);
    expect((await tt.db.absence.findUniqueOrThrow({ where: { id: absenceId } })).status).toBe('OBSERVED');
    const denied = await tt.db.auditEvent.findFirst({ where: { action: 'ACCESS_DENIED' } });
    expect(denied).not.toBeNull();
  });

  it('controller cannot see salaries or payroll', async () => {
    const tok = await login('ctl@test.s3');
    const list: any = await (await get(tok, '/r/employees')).json();
    expect(list.data.length).toBeGreaterThan(0);
    expect(list.data[0]).not.toHaveProperty('baseSalary');
    const id = list.data[0].id;
    const prof: any = await (await get(tok, `/employees/${id}/profile`)).json();
    expect(prof.employee).not.toHaveProperty('baseSalary');
    expect(prof.employee).not.toHaveProperty('bankAccount');
    expect(prof.payslips).toEqual([]);
    expect((await get(tok, '/payroll/periods')).status).toBe(403);
    expect((await get(tok, '/qualification/queue')).status).toBe(403);
  });

  it('HR manager can qualify; payroll manager sees salaries', async () => {
    const hr = await login('hr@test.s3');
    const t = await tt.db.absenceType.findUniqueOrThrow({ where: { code: 'ABS_INJ' } });
    expect((await post(hr, `/qualification/absences/${absenceId}`, { decision: 'APPROVED', absenceTypeId: t.id, paid: false })).status).toBe(201);
    const pay = await login('pay@test.s3');
    const list: any = await (await get(pay, '/r/employees')).json();
    expect(list.data[0]).toHaveProperty('baseSalary');
  });

  it('rejects unauthenticated calls and ignores client-supplied tenant headers', async () => {
    expect((await fetch(`${base}/api/r/employees`)).status).toBe(401);
    const tok = await login('hr@test.s3');
    const r: any = await (await get(tok, "/auth/me", { "x-tenant": "DEMO" })).json();
    expect(r.tenant.code).toBe(tt.code);
  });
});
