/**
 * DEMO tenant — 100% SYNTHETIC data (fictitious companies, people, amounts). Never real personal or salary data.
 */
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import type { Prisma } from '../../generated/tenant';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { addDays, d, localToUtc, ymd } from '../common/dates';
import { calculatePeriod } from '../modules/payroll-engine';
import { transmitToPayroll } from '../modules/qualification';
import { calculateOvertime } from '../modules/attendance';

let seed = 20261208;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

const FIRST_M = ['Ahmed', 'Mohamed', 'Ali', 'Hassan', 'Omar', 'Abdi', 'Ibrahim', 'Youssouf', 'Houssein', 'Moussa', 'Idriss', 'Said', 'Farah', 'Aden', 'Ismail', 'Daher', 'Kadar', 'Robleh', 'Elmi', 'Abdoulkader', 'Mahdi', 'Nour', 'Osman', 'Yacin', 'Zakaria'];
const FIRST_F = ['Amina', 'Fatouma', 'Hodan', 'Safia', 'Zahra', 'Asma', 'Deka', 'Hibo', 'Kadra', 'Mouna', 'Nima', 'Roukia', 'Samira', 'Ayan', 'Ifrah'];
const LAST = ['Abdillahi', 'Hassan', 'Ali', 'Omar', 'Robleh', 'Waberi', 'Djama', 'Dirieh', 'Bouh', 'Houmed', 'Kamil', 'Ismael', 'Mahamoud', 'Barkad', 'Doualeh', 'Aden', 'Egueh', 'Farah', 'Guedi', 'Hared', 'Ibrahim', 'Moussa', 'Nour', 'Okieh', 'Said', 'Youssouf', 'Warsama', 'Darar', 'Chirdon', 'Awaleh'];
const SECTORS = ['Logistique', 'Banque', 'Hôtellerie', 'Télécom', 'Énergie', 'Commerce', 'Santé', 'BTP', 'Transport', 'Industrie', 'Ambassade', 'Assurance'];
const NAMES = ['Horizon', 'Atlas', 'Baobab', 'Corail', 'Delta', 'Etoile', 'Falcon', 'Golfe', 'Hibiscus', 'Iris', 'Jasmin', 'Kora', 'Lagon', 'Mirage', 'Nomade', 'Oasis', 'Perle', 'Quartz', 'Rivage', 'Sable', 'Tadjourah', 'Ubuntu', 'Vega', 'Wadi', 'Zénith'];

export async function seedDemo(db: TenantDb, opts: { password: string }) {
  if (await db.employee.count()) return;
  const today = d(new Date());
  const pwd = await bcrypt.hash(opts.password, 10);

  // ── Organisation ──
  const sgs = await db.company.create({ data: { code: 'SGS', name: 'SGS Gardiennage Djibouti SARL (fictif)', legalForm: 'SARL', taxId: 'NIF-DEMO-0001', socialSecurityNo: 'CNSS-DEMO-001', address: 'Zone franche, Djibouti (adresse fictive)' } });
  const sts = await db.company.create({ data: { code: 'STS', name: 'S3 Services Techniques SA (fictif)', legalForm: 'SA', taxId: 'NIF-DEMO-0002', socialSecurityNo: 'CNSS-DEMO-002', address: 'Plateau du Serpent, Djibouti (adresse fictive)' } });
  const estDefs = [[sgs, 'SGS-DJI', 'Agence Djibouti-ville', 'Djibouti'], [sgs, 'SGS-ALI', 'Agence Ali Sabieh', 'Ali Sabieh'], [sts, 'STS-DJI', 'Siège STS', 'Djibouti']] as const;
  const ests = [];
  for (const [c, code, name, city] of estDefs) ests.push(await db.establishment.create({ data: { companyId: c.id, code, name, city } }));
  const deps: Record<string, { id: string; establishmentId: string }[]> = {};
  for (const e of ests) {
    deps[e.id] = [];
    for (const [k, n] of [['OPS', 'Opérations'], ['ADM', 'Administration & RH'], ['TEC', 'Technique']]) deps[e.id].push(await db.department.create({ data: { establishmentId: e.id, code: `${e.code}-${k}`, name: n } }));
  }
  const cats: Record<string, string> = {};
  for (const [code, name, min] of [['AG1', 'Agent niveau 1', 60000], ['AG2', 'Agent niveau 2', 75000], ['CE', "Chef d'équipe", 95000], ['SUP', 'Superviseur', 130000], ['CAD', 'Cadre', 220000]] as const) cats[code] = (await db.professionalCategory.create({ data: { code, name, minSalary: min } })).id;
  const pos: Record<string, string> = {};
  for (const [code, title, cat] of [['AGT', 'Agent de sécurité', 'AG1'], ['AGA', 'Agent de sécurité armé', 'AG2'], ['CEQ', "Chef d'équipe", 'CE'], ['CTL', 'Contrôleur terrain', 'SUP'], ['SUP', 'Superviseur de zone', 'SUP'], ['RHG', 'Gestionnaire RH', 'CAD'], ['PAY', 'Gestionnaire paie', 'CAD'], ['CHF', 'Chauffeur', 'AG2'], ['TEC', 'Technicien maintenance', 'AG2']] as const) pos[code] = (await db.position.create({ data: { code, title, categoryId: cats[cat] } })).id;

  // ── Clients / sites / posts (55 synthetic client companies) ──
  const posts: { id: string; siteId: string; armed: boolean }[] = [];
  const sites: { id: string; lat: number; lng: number }[] = [];
  for (let i = 1; i <= 55; i++) {
    const client = await db.client.create({ data: { code: `CL${String(i).padStart(3, '0')}`, name: `${pick(NAMES)} ${pick(SECTORS)} ${i} (fictif)`, contactName: `${pick(FIRST_M)} ${pick(LAST)}`, phone: `+253 21 ${int(10, 99)} ${int(10, 99)} ${int(10, 99)}`, email: `contact${i}@client-demo.invalid`, contractRef: `CTR-CLI-${2024 + (i % 3)}-${i}` } });
    const nSites = i <= 25 ? 2 : 1;
    for (let s = 1; s <= nSites; s++) {
      const lat = 11.55 + rnd() * 0.08, lng = 43.1 + rnd() * 0.1;
      const site = await db.clientSite.create({ data: { clientId: client.id, code: `${client.code}-S${s}`, name: `Site ${s} — ${client.name.split(' (')[0]}`, city: i % 9 === 0 ? 'Ali Sabieh' : 'Djibouti', address: `Quartier ${int(1, 7)}, lot ${int(1, 300)} (fictif)`, latitude: lat, longitude: lng } });
      sites.push({ id: site.id, lat, lng });
      const nPosts = i <= 10 ? 2 : 1;
      for (let p = 1; p <= nPosts; p++) {
        const armed = i % 7 === 0;
        const post = await db.securityPost.create({ data: { siteId: site.id, code: `${site.code}-P${p}`, name: p === 1 ? 'Poste principal' : 'Poste accès véhicules', postType: p === 1 ? 'STATIC' : 'RECEPTION', armed } });
        posts.push({ id: post.id, siteId: site.id, armed });
        await db.staffingRequirement.createMany({ data: [
          { postId: post.id, validFrom: addDays(today, -120), startTime: '06:00', endTime: '18:00', headcount: i % 11 === 0 ? 2 : 1 },
          { postId: post.id, validFrom: addDays(today, -120), startTime: '18:00', endTime: '06:00', headcount: 1 },
        ] });
      }
    }
  }

  // ── Employees (synthetic) ──
  const opsEst = ests[0], aliEst = ests[1], stsEst = ests[2];
  const types = Object.fromEntries((await db.contractType.findMany()).map((t) => [t.code, t.id]));
  const empRows: Prisma.EmployeeCreateManyInput[] = [];
  const contractRows: Prisma.ContractCreateManyInput[] = [];
  const history: Prisma.EmployeeHistoryCreateManyInput[] = [];
  const meta: { id: string; matricule: string; role: string; salary: number; hire: Date; exited?: Date; noContract?: boolean }[] = [];
  const N = 320;
  let ctr = 0;
  for (let k = 1; k <= N; k++) {
    const female = rnd() < 0.18;
    const role = k <= 4 ? 'CTL' : k <= 8 ? 'SUP' : k <= 12 ? 'RHG' : k <= 14 ? 'PAY' : k <= 20 ? 'CEQ' : k <= 26 ? 'TEC' : k <= 30 ? 'CHF' : k % 7 === 0 ? 'AGA' : 'AGT';
    const est = role === 'TEC' || role === 'PAY' ? stsEst : k % 9 === 0 ? aliEst : opsEst;
    const dep = deps[est.id][['RHG', 'PAY'].includes(role) ? 1 : role === 'TEC' ? 2 : 0];
    const salary = { AGT: 65000, AGA: 80000, CEQ: 100000, CTL: 140000, SUP: 150000, RHG: 230000, PAY: 240000, CHF: 78000, TEC: 90000 }[role]! + int(0, 8) * 2500;
    const hire = addDays(today, -int(60, 3200));
    const id = randomUUID();
    const matricule = `S3${String(k).padStart(6, '0')}`;
    const exited = k > N - 12 ? addDays(today, -int(40, 200)) : undefined;
    const noContract = k >= N - 20 && k <= N - 13; // 8 active employees without contract → payroll exception demo
    empRows.push({
      id, matricule, lastName: pick(LAST), firstName: female ? pick(FIRST_F) : pick(FIRST_M), gender: female ? 'F' : 'M', birthDate: addDays(today, -int(20 * 365, 55 * 365)), birthPlace: pick(['Djibouti', 'Ali Sabieh', 'Tadjourah', 'Obock', 'Dikhil', 'Arta']),
      nationality: 'Djiboutienne', maritalStatus: pick(['SINGLE', 'MARRIED', 'MARRIED', 'DIVORCED']), childrenCount: int(0, 5), phone: `+253 77 ${int(10, 99)} ${int(10, 99)} ${int(10, 99)}`, email: `agent${k}@demo.invalid`,
      address: `Cité ${pick(['Arhiba', 'Balbala', 'Hayableh', 'Gabode', 'Einguela'])} (fictif)`, idDocType: 'CNI', idDocNumber: `DEMO-ID-${100000 + k}`, idDocExpiry: addDays(today, int(-30, 2000)),
      bankName: pick(['Banque Démo A', 'Banque Démo B', 'Banque Démo C']), bankAccount: k % 37 === 0 ? null : `DJ00-DEMO-${String(k).padStart(8, '0')}`,
      companyId: est.companyId, establishmentId: est.id, departmentId: dep.id, positionId: pos[role], categoryId: (await db.position.findUnique({ where: { id: pos[role] } }))!.categoryId,
      hireDate: hire, exitDate: exited ?? null, status: exited ? 'EXITED' : 'ACTIVE', archived: !!exited, baseSalary: salary,
    });
    history.push({ employeeId: id, kind: 'HIRE', effectiveDate: hire, newValues: { matricule }, createdBy: 'seed' });
    meta.push({ id, matricule, role, salary, hire, exited, noContract });
    if (!noContract) {
      const cdd = rnd() < 0.3 && !exited;
      const start = cdd ? addDays(today, -int(30, 300)) : hire;
      const end = exited ?? (cdd ? addDays(start, 364) : null);
      contractRows.push({ reference: `CTR-DEMO-${String(++ctr).padStart(5, '0')}`, employeeId: id, contractTypeId: cdd ? types.CDD : types.CDI, startDate: start < hire ? hire : start, endDate: end, probationEndDate: addDays(start < hire ? hire : start, cdd ? 29 : 89), baseSalary: salary, weeklyHours: 48, status: exited ? 'ENDED' : 'ACTIVE', jobTitle: undefined });
    }
  }
  await db.employee.createMany({ data: empRows });
  await db.employeeHistory.createMany({ data: history });
  await db.contract.createMany({ data: contractRows });
  // fix CDD end dates so some expire within 30 days (alert demo)
  const cdds = await db.contract.findMany({ where: { contractTypeId: types.CDD, status: 'ACTIVE' }, take: 12 });
  for (const [i, c] of cdds.entries()) await db.contract.update({ where: { id: c.id }, data: { endDate: addDays(today, 5 + i * 7) } });
  const expired = await db.contract.findMany({ where: { contractTypeId: types.CDD, status: 'ACTIVE', endDate: { lt: today } } });
  for (const c of expired) await db.contract.update({ where: { id: c.id }, data: { endDate: addDays(today, 120) } });
  await db.setting.upsert({ where: { key: 'seq.matricule' }, update: { value: N }, create: { key: 'seq.matricule', value: N } });
  await db.setting.upsert({ where: { key: 'seq.contract' }, update: { value: ctr }, create: { key: 'seq.contract', value: ctr } });
  // transfers history demo
  for (const m of meta.slice(40, 46)) await db.employeeHistory.create({ data: { employeeId: m.id, kind: 'TRANSFER', effectiveDate: addDays(today, -int(20, 300)), oldValues: { establishmentId: aliEst.id }, newValues: { establishmentId: opsEst.id }, reason: 'Mutation (démo)', createdBy: 'seed' } });
  // fixed elements
  const fixed: Prisma.EmployeeFixedElementCreateManyInput[] = [];
  for (const m of meta.filter((x) => !x.exited)) {
    fixed.push({ employeeId: m.id, rubricCode: 'PRIME_TRANSPORT', amount: 5000, startDate: m.hire });
    if (m.role === 'AGA') fixed.push({ employeeId: m.id, rubricCode: 'PRIME_ARME', amount: 7500, startDate: m.hire });
    if (['RHG', 'PAY', 'SUP'].includes(m.role)) fixed.push({ employeeId: m.id, rubricCode: 'AVN', amount: 15000, startDate: m.hire });
  }
  await db.employeeFixedElement.createMany({ data: fixed });

  // ── Users for each role (synthetic) ──
  const roleIds = Object.fromEntries((await db.role.findMany()).map((r) => [r.code, r.id]));
  const users: [string, string, string, string | null][] = [
    ['rh@demo.s3', 'Responsable RH (démo)', 'HR_MANAGER', meta[8].id], ['gestion.rh@demo.s3', 'Gestionnaire RH (démo)', 'HR_OFFICER', meta[9].id],
    ['planning@demo.s3', 'Planificateur (démo)', 'PLANNER', meta[5].id], ['controleur@demo.s3', 'Contrôleur terrain (démo)', 'CONTROLLER', meta[0].id],
    ['paie@demo.s3', 'Responsable paie (démo)', 'PAYROLL_MANAGER', meta[12].id], ['recrutement@demo.s3', 'Chargé recrutement (démo)', 'RECRUITER', meta[10].id],
    ['manager@demo.s3', 'Manager opérationnel (démo)', 'MANAGER', meta[6].id], ['audit@demo.s3', 'Auditeur (démo)', 'AUDITOR', null],
  ];
  for (const [email, name, role, employeeId] of users) await db.user.create({ data: { email, name, passwordHash: pwd, employeeId, roles: { create: [{ roleId: roleIds[role] }] } } });

  // ── Planning: 2J2N2R rotation, 3 agents per post, past 45 days → next 14 days ──
  const tpl = Object.fromEntries((await db.shiftTemplate.findMany()).map((t) => [t.code, t]));
  const reserve = meta.filter((m) => m.role === 'AGT' && !m.exited).slice(-15).map((m) => m.id); // relief pool, not in rotation
  const agents = meta.filter((m) => (m.role === 'AGT' || m.role === 'AGA') && !m.exited && !reserve.includes(m.id));
  const pattern = ['J12', 'J12', 'N12', 'N12', 'REST', 'REST'];
  const assignments: Prisma.ScheduleAssignmentCreateManyInput[] = [];
  const planned: { id: string; employeeId: string; postId: string; date: Date; startAt: Date; endAt: Date }[] = [];
  const plannedPosts = posts.slice(0, Math.floor(agents.length / 3));
  const team = new Map<string, string[]>();
  plannedPosts.forEach((p, pi) => team.set(p.id, agents.slice(pi * 3, pi * 3 + 3).map((a) => a.id)));
  for (let k = -45; k <= 14; k++) {
    const day = addDays(today, k);
    for (const p of plannedPosts) {
      const ids = team.get(p.id)!;
      ids.forEach((employeeId, ai) => {
        const code = pattern[((k + 60) + ai * 2) % 6];
        if (code === 'REST') return;
        const t = tpl[code];
        const startAt = localToUtc(day, t.startTime);
        let endAt = localToUtc(day, t.endTime);
        if (endAt <= startAt) endAt = localToUtc(addDays(day, 1), t.endTime);
        const id = randomUUID();
        assignments.push({ id, employeeId, postId: p.id, templateId: t.id, date: day, startAt, endAt, status: k <= 7 ? 'PUBLISHED' : 'PLANNED', createdBy: 'seed' });
        planned.push({ id, employeeId, postId: p.id, date: day, startAt, endAt });
      });
    }
  }
  for (let i = 0; i < assignments.length; i += 2000) await db.scheduleAssignment.createMany({ data: assignments.slice(i, i + 2000) });

  // ── Attendance control facts for the past 14 days ──
  const controller = await db.user.findUniqueOrThrow({ where: { email: 'controleur@demo.s3' } });
  const events: Prisma.AttendanceEventCreateManyInput[] = [];
  const absences: Prisma.AbsenceCreateManyInput[] = [];
  const reps: Prisma.ReplacementCreateManyInput[] = [];
  const now = new Date();
  const absenceTypeInj = (await db.absenceType.findUnique({ where: { code: 'ABS_INJ' } }))!.id;
  const absenceTypeMal = (await db.absenceType.findUnique({ where: { code: 'MALADIE' } }))!.id;
  for (const a of planned.filter((x) => x.date >= addDays(today, -14) && x.endAt < now)) {
    const r = rnd();
    const ds = ymd(a.date);
    const mins = (m: number) => new Date(a.startAt.getTime() + m * 60000);
    const endm = (m: number) => new Date(a.endAt.getTime() + m * 60000);
    const base = { employeeId: a.employeeId, assignmentId: a.id, date: a.date, source: 'CONTROLLER', createdBy: controller.name };
    if (r < 0.82) {
      events.push({ ...base, id: randomUUID(), type: 'ARRIVAL', actualTime: mins(int(-10, 4)) });
      const extra = rnd() < 0.08 ? int(30, 120) : int(-3, 8);
      events.push({ ...base, id: randomUUID(), type: 'DEPARTURE', actualTime: endm(extra) });
    } else if (r < 0.88) {
      events.push({ ...base, id: randomUUID(), type: 'LATE_ARRIVAL', actualTime: mins(int(15, 75)) });
      if (rnd() < 0.85) events.push({ ...base, id: randomUUID(), type: 'DEPARTURE', actualTime: endm(int(0, 5)) });
    } else if (r < 0.93) {
      const evId = randomUUID();
      events.push({ ...base, id: evId, type: 'ABSENCE_OBSERVED' });
      const qualified = a.date < addDays(today, -6);
      const absId = randomUUID();
      absences.push({ id: absId, employeeId: a.employeeId, date: a.date, endDate: a.date, hours: (a.endAt.getTime() - a.startAt.getTime()) / 3600000, source: 'CONTROLLER', assignmentId: a.id, attendanceEventId: evId, status: qualified ? 'APPROVED' : 'OBSERVED', absenceTypeId: qualified ? (rnd() < 0.5 ? absenceTypeInj : absenceTypeMal) : null, justified: qualified ? false : null, paid: qualified ? false : null, dedupKey: `${a.employeeId}|${ds}|${a.id}`, createdBy: controller.name });
      if (rnd() < 0.6) {
        const repEmp = pick(reserve);
        const repId = randomUUID();
        const complete = rnd() < 0.85;
        reps.push({ id: repId, absenceId: absId, assignmentId: a.id, replacementEmployeeId: repEmp, actualStart: mins(int(20, 60)), actualEnd: complete ? a.endAt : null, status: qualified ? 'VERIFIED' : 'RECORDED', createdBy: controller.name });
        events.push({ id: randomUUID(), employeeId: repEmp, date: a.date, type: 'REPLACEMENT_PRESENCE', actualTime: mins(int(20, 60)), endTime: complete ? a.endAt : null, source: 'CONTROLLER', replacementId: repId, status: qualified ? 'QUALIFIED' : 'RECORDED', createdBy: controller.name });
      }
    } else if (r < 0.95) {
      events.push({ ...base, id: randomUUID(), type: 'ARRIVAL', actualTime: mins(int(-5, 3)) });
      events.push({ ...base, id: randomUUID(), type: 'EVACUATION', actualTime: endm(-int(120, 300)), endTime: rnd() < 0.6 ? endm(-int(120, 300)) : null, notes: 'Malaise / évacuation (démo)' });
    } else if (r < 0.98) {
      events.push({ ...base, id: randomUUID(), type: 'ARRIVAL', actualTime: mins(int(-5, 3)) }); // missing departure → incomplete clocking
    } // else: no control record at all → NO_CONTROL anomaly
  }
  // fix evacuation endTime >= actualTime consistency
  for (const e of events) if (e.type === 'EVACUATION' && e.endTime && e.actualTime && (e.endTime as Date) < (e.actualTime as Date)) e.endTime = e.actualTime;
  for (let i = 0; i < events.length; i += 2000) await db.attendanceEvent.createMany({ data: events.slice(i, i + 2000) });
  await db.absence.createMany({ data: absences });
  await db.replacement.createMany({ data: reps });
  // HR manual absences for non-planned staff (no schedule required)
  const admins = meta.filter((m) => ['RHG', 'TEC', 'CHF'].includes(m.role) && !m.exited);
  const jp = (await db.absenceType.findUnique({ where: { code: 'ABS_JP' } }))!.id;
  for (const [i, m] of admins.slice(0, 6).entries()) {
    const day = addDays(today, -int(2, 25));
    await db.absence.create({ data: { employeeId: m.id, date: day, endDate: day, hours: 8, source: 'HR_MANUAL', absenceTypeId: i % 2 ? jp : absenceTypeInj, status: 'APPROVED', justified: !!(i % 2), paid: !!(i % 2), dedupKey: `${m.id}|${ymd(day)}|DAY`, notes: 'Saisie manuelle RH (personnel non planifié)', createdBy: 'seed' } });
  }

  // ── Leave ──
  const ca = await db.leaveType.findUniqueOrThrow({ where: { code: 'CA' } });
  const year = today.getUTCFullYear();
  const active = meta.filter((m) => !m.exited);
  await db.leaveBalance.createMany({ data: active.map((m) => ({ employeeId: m.id, leaveTypeId: ca.id, year, entitled: Math.min(30, 2.5 * (today.getUTCMonth() + 1)), carried: int(0, 6), taken: 0 })) });
  for (const m of admins.slice(6, 14)) {
    const s = addDays(today, int(5, 40));
    await db.leaveRequest.create({ data: { employeeId: m.id, leaveTypeId: ca.id, startDate: s, endDate: addDays(s, 4), days: 4, reason: 'Congés (démo)', status: 'REQUESTED', createdBy: 'seed' } });
  }

  // ── Training / skills ──
  const prov = await db.trainingProvider.create({ data: { name: 'Institut Formation Sécurité (fictif)', contact: 'M. Formateur', email: 'formation@demo.invalid' } });
  const prov2 = await db.trainingProvider.create({ data: { name: 'Centre Secourisme Démo', contact: 'Mme Secours' } });
  const s1 = await db.trainingSession.create({ data: { title: 'SST — Sauveteur secouriste du travail', providerId: prov2.id, startDate: addDays(today, -60), endDate: addDays(today, -58), location: 'Djibouti', capacity: 15, status: 'COMPLETED', certificationName: 'SST', validityMonths: 24 } });
  await db.trainingSession.create({ data: { title: 'Sécurité incendie — niveau 1', providerId: prov.id, startDate: addDays(today, 10), endDate: addDays(today, 12), location: 'Djibouti', capacity: 20, certificationName: 'Incendie N1', validityMonths: 36 } });
  await db.trainingSession.create({ data: { title: "Habilitation port d'arme — recyclage", providerId: prov.id, startDate: addDays(today, 25), endDate: addDays(today, 26), location: 'Champ de tir (fictif)', capacity: 12, certificationName: "Habilitation port d'arme", validityMonths: 12 } });
  for (const m of agents.slice(0, 12)) {
    await db.trainingAttendance.create({ data: { sessionId: s1.id, employeeId: m.id, attended: true, result: 'Admis' } });
    await db.certification.create({ data: { employeeId: m.id, name: 'SST', issuer: prov2.name, issuedAt: addDays(today, -58), expiresAt: addDays(today, 670) } });
  }
  for (const m of agents.filter((a) => a.role === 'AGA').slice(0, 10)) await db.certification.create({ data: { employeeId: m.id, name: "Habilitation port d'arme", issuer: 'Autorité (fictive)', issuedAt: addDays(today, -340), expiresAt: addDays(today, int(-10, 50)) } });
  for (const m of agents.slice(20, 30)) await db.trainingNeed.create({ data: { employeeId: m.id, topic: 'Sécurité incendie', priority: pick(['MEDIUM', 'HIGH']), planYear: year, status: pick(['REQUESTED', 'APPROVED']) } });
  const comps = await db.competency.findMany();
  const ec: Prisma.EmployeeCompetencyCreateManyInput[] = [];
  for (const m of active.slice(0, 140)) for (const c of [pick(comps), pick(comps)]) ec.push({ employeeId: m.id, competencyId: c.id, level: int(1, 5) });
  await db.employeeCompetency.createMany({ data: ec, skipDuplicates: true });
  await db.performanceReview.createMany({ data: active.slice(0, 90).map((m) => ({ employeeId: m.id, year: year - 1, rating: int(2, 5), comments: 'Évaluation annuelle (démo)', reviewer: 'Superviseur', status: 'COMPLETED' })) });
  await db.disciplinaryRecord.createMany({ data: agents.slice(40, 45).map((m, i) => ({ employeeId: m.id, date: addDays(today, -int(10, 200)), type: i === 0 ? 'SUSPENSION' : 'WARNING', reason: 'Retards répétés (démo)', status: 'NOTIFIED', createdBy: 'seed' })) });

  // ── Recruitment ──
  const req1 = await db.jobRequisition.create({ data: { reference: `REQ-${year}-001`, title: 'Agents de sécurité — renfort sites portuaires', positionId: pos.AGT, departmentId: deps[opsEst.id][0].id, headcount: 6, description: 'Renfort (démo)' } });
  const req2 = await db.jobRequisition.create({ data: { reference: `REQ-${year}-002`, title: 'Contrôleur terrain', positionId: pos.CTL, departmentId: deps[opsEst.id][0].id, headcount: 1 } });
  const statuses = ['RECEIVED', 'RECEIVED', 'PRESELECTED', 'INTERVIEW', 'EVALUATED', 'SELECTED', 'APPROVED', 'REJECTED', 'PENDING'];
  for (let i = 0; i < 40; i++) {
    const female = rnd() < 0.25;
    const c = await db.candidate.create({ data: { firstName: female ? pick(FIRST_F) : pick(FIRST_M), lastName: pick(LAST), email: `candidat${i}@demo.invalid`, phone: `+253 77 ${int(10, 99)} ${int(10, 99)} ${int(10, 99)}`, occupation: pick(['Agent de sécurité', 'Agent cynophile', 'Contrôleur', 'Chauffeur']), skills: pick(['SST, rondes', 'Contrôle accès, anglais', 'Incendie, radio', 'Conduite, rondes']), experienceYears: int(0, 12), gender: female ? 'F' : 'M', birthDate: addDays(today, -int(20 * 365, 45 * 365)), birthPlace: 'Djibouti', nationality: 'Djiboutienne', source: pick(['Candidature spontanée', 'Annonce', 'Cooptation']) } });
    const st = i < 2 ? 'APPROVED' : statuses[i % statuses.length];
    const app = await db.application.create({ data: { candidateId: c.id, requisitionId: i % 5 === 0 ? req2.id : req1.id, status: st, score: int(8, 18), history: { create: [{ toStatus: 'RECEIVED', by: 'seed' }, ...(st !== 'RECEIVED' ? [{ fromStatus: 'RECEIVED', toStatus: st, by: 'seed' }] : [])] } } });
    if (['INTERVIEW', 'EVALUATED', 'SELECTED', 'APPROVED'].includes(st)) await db.interview.create({ data: { applicationId: app.id, scheduledAt: addDays(new Date(), st === 'INTERVIEW' ? int(1, 7) : -int(3, 20)), location: 'Siège SGS', interviewer: 'Responsable RH', invitationSent: true, score: st === 'INTERVIEW' ? null : int(10, 18), recommendation: st === 'INTERVIEW' ? null : 'HIRE', notes: st === 'INTERVIEW' ? null : 'Bon profil (démo)' } });
  }

  // ── Product extensions: incidents / patrols / GPS ──
  for (let i = 0; i < 12; i++) await db.incident.create({ data: { reference: `INC-${year}-${String(i + 1).padStart(4, '0')}`, siteId: pick(sites).id, occurredAt: addDays(new Date(), -int(0, 40)), category: pick(['INTRUSION', 'THEFT', 'DAMAGE', 'MEDICAL', 'OTHER']), severity: pick(['LOW', 'LOW', 'MEDIUM', 'HIGH']), description: 'Incident fictif de démonstration', status: pick(['OPEN', 'INVESTIGATING', 'CLOSED']), reportedBy: 'Contrôleur terrain (démo)' } });
  for (let i = 0; i < 6; i++) await db.patrol.create({ data: { siteId: sites[i].id, code: `PAT-${i + 1}`, name: `Ronde périmétrique ${i + 1}`, checkpoints: ['Portail', 'Parking', 'Entrepôt', 'Clôture Est'], frequencyMinutes: 120 } });
  const onShift = planned.filter((a) => a.startAt <= now && a.endAt >= now).slice(0, 25);
  const siteOf = new Map(posts.map((p) => [p.id, sites.find((s) => s.id === p.siteId)!]));
  await db.gpsPing.createMany({ data: onShift.map((a, i) => { const s = siteOf.get(a.postId)!; const far = i % 6 === 0; return { employeeId: a.employeeId, latitude: s.lat + (far ? 0.01 : 0.0004), longitude: s.lng + (far ? 0.01 : 0.0003), accuracyM: 15, at: new Date(now.getTime() - int(1, 20) * 60000), shiftAssignmentId: a.id, consentRef: 'CONSENT-DEMO-2026' }; }) });

  // ── Payroll: M-2 and M-1 calculated, approved and CLOSED; current month OPEN ──
  const periods = [];
  for (const back of [2, 1, 0]) {
    const s = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    const e = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back + 1, 0));
    periods.push(await db.payrollPeriod.create({ data: { code: ymd(s).slice(0, 7), startDate: s, endDate: e } }));
  }
  await calculateOvertime(db, ymd(addDays(today, -45)), ymd(addDays(today, -1)));
  const ots = await db.overtime.findMany({ where: { date: { lt: addDays(today, -5) } } });
  for (const o of ots) await db.overtime.update({ where: { id: o.id }, data: { status: 'VALIDATED', validatedMinutes: o.excessMinutes } });
  await db.overtime.updateMany({ where: { status: 'CALCULATED', date: { lt: addDays(today, -2) } }, data: { status: 'SUBMITTED' } });
  for (const p of periods.slice(0, 2)) {
    await transmitToPayroll(db, p.id, 'seed');
    const vars = active.filter((m) => m.role === 'AGT').slice(0, 25).map((m, i) => ({ periodId: p.id, employeeId: m.id, rubricCode: 'PRIME_RDT', amount: 3000 + (i % 5) * 1000, source: 'IMPORT', status: 'APPROVED', idempotencyKey: `SEED:${p.code}:${m.id}`, createdBy: 'seed' }));
    await db.payrollVariable.createMany({ data: vars });
    await calculatePeriod(db, p.id, 'seed');
    await db.payrollAnomaly.updateMany({ where: { periodId: p.id, status: 'OPEN' }, data: { status: 'ACCEPTED', resolution: 'Revue démo : écarts expliqués (embauches sans contrat signalées au RH)', resolvedBy: 'seed', resolvedAt: new Date() } });
    for (const step of ['PAYROLL_REVIEW', 'HR_REVIEW', 'FINAL_APPROVAL']) await db.payrollPeriodEvent.create({ data: { periodId: p.id, action: 'APPROVE_STEP', step, by: 'seed' } });
    await db.payrollPeriodEvent.create({ data: { periodId: p.id, action: 'APPROVE', by: 'seed' } });
    await db.payslip.updateMany({ where: { periodId: p.id }, data: { status: 'FINAL' } });
    await db.payrollPeriod.update({ where: { id: p.id }, data: { status: 'CLOSED', closedAt: new Date(), closedBy: 'seed' } });
    await db.payrollPeriodEvent.create({ data: { periodId: p.id, action: 'CLOSE', by: 'seed' } });
  }
  // current month: pending imported variables to approve
  const cur = periods[2];
  await db.payrollVariable.createMany({ data: active.filter((m) => m.role === 'AGT').slice(0, 30).map((m, i) => ({ periodId: cur.id, employeeId: m.id, rubricCode: i % 4 === 0 ? 'AVANCE' : 'PRIME_RDT', amount: i % 4 === 0 ? 10000 : 4000, source: 'IMPORT', status: 'PENDING', idempotencyKey: `SEED:${cur.code}:${m.id}`, createdBy: 'seed' })) });

  // ── Control anomalies & notifications ──
  const admin = await db.user.findFirstOrThrow({ where: { roles: { some: { role: { code: 'SUPER_ADMIN' } } } } });
  await db.notification.createMany({ data: [
    { userId: admin.id, title: 'Bienvenue dans Super Gestion - HR', body: 'Tenant DEMO — toutes les données sont fictives.', link: '/dashboard' },
    { userId: admin.id, title: 'Contrats CDD arrivant à échéance', body: 'Plusieurs CDD expirent dans les 30 jours.', link: '/hr/contracts', level: 'warning' },
    { userId: admin.id, title: 'Variables de paie en attente', body: `${cur.code} : 30 variables importées à approuver.`, link: '/payroll/variables', level: 'warning' },
  ] });
  await db.auditEvent.create({ data: { userName: 'system', action: 'SEED_DEMO', entity: 'tenant', newValues: { employees: N, clients: 55, assignments: assignments.length, events: events.length, synthetic: true } } });
}
