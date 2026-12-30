import * as bcrypt from 'bcryptjs';
import type { TenantDb } from '../tenancy/tenant-clients.service';
import { SYSTEM_ROLES } from '../auth/permissions';
import { d } from '../common/dates';

/**
 * Baseline configuration for every new tenant. Legal payroll values are PLACEHOLDERS marked
 * validated=false: they must be confirmed by a qualified Djibouti payroll specialist before production.
 */
export async function seedBaseline(db: TenantDb, opts: { adminEmail: string; adminPassword: string }) {
  if (await db.role.count()) return; // idempotent

  for (const r of SYSTEM_ROLES) await db.role.create({ data: { ...r, system: true } });
  const sa = await db.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  await db.user.create({ data: { email: opts.adminEmail.toLowerCase(), name: 'Administrateur', passwordHash: await bcrypt.hash(opts.adminPassword, 10), roles: { create: [{ roleId: sa.id }] } } });

  const settings: Record<string, unknown> = {
    'employee.matriculePrefix': 'S3',
    'app.timezone': 'Africa/Djibouti',
    'app.currency': 'DJF',
    'app.defaultLocale': 'fr',
    'attendance.lateToleranceMinutes': 5,
    'attendance.qualificationDelayDays': 3,
    'overtime.minimumMinutes': 15,
    'overtime.weeklyThresholdHours': 48, // client rule: overtime computed per week (Mon–Sun) beyond 48 h
    'overtime.tier1Hours': 8, // first 8 h beyond the threshold at OT_T1_RATE, the rest at OT_T2_RATE
    'attendance.presumePresent': true, // planned hours count as worked unless the controller records an exception
    'leave.weekendDays': [5],
    'payroll.approvalSteps': ['PAYROLL_REVIEW', 'HR_REVIEW', 'FINAL_APPROVAL'],
    'payroll.segregationOfDuties': false,
    'payroll.itsMethod': 'PROGRESSIVE', // or 'SLAB_AMOUNT' (fixed amount per slab)
    'departure.indemnityReasons': ['DISMISSAL'],
    'onboarding.defaultTasks': ['Remise du badge et de la tenue', "Visite médicale d'embauche", 'Formation sécurité site', 'Ouverture du dossier CNSS', 'Signature du contrat'],
    'security.sessionTtl': '8h',
    'security.passwordPolicy': { minLength: 10, upper: true, lower: true, digit: true },
    'retention.auditYears': 10,
    'retention.payrollYears': 10,
  };
  await db.setting.createMany({ data: Object.entries(settings).map(([key, value]) => ({ key, value: value as object })), skipDuplicates: true });

  await db.contractType.createMany({ data: [
    { code: 'CDI', name: 'Contrat à durée indéterminée', requiresEndDate: false, defaultProbationDays: 90 },
    { code: 'CDD', name: 'Contrat à durée déterminée', requiresEndDate: true, defaultProbationDays: 30 },
    { code: 'STAGE', name: 'Stage', requiresEndDate: true, defaultProbationDays: 0 },
    { code: 'JOURNALIER', name: 'Journalier / occasionnel', requiresEndDate: true, defaultProbationDays: 0 },
  ] });

  await db.absenceType.createMany({ data: [
    { code: 'ABS_INJ', name: 'Absence injustifiée', justified: false, paid: false, payrollRubricCode: 'ABS_NP' },
    { code: 'ABS_JNP', name: 'Absence autorisée non payée', justified: true, paid: false, payrollRubricCode: 'ABS_NP' },
    { code: 'ABS_JP', name: 'Absence autorisée payée', justified: true, paid: true },
    { code: 'MALADIE', name: 'Maladie (certificat)', justified: true, paid: true, active: false }, // replaced by MALADIE_IND (50 %) / MALADIE_0 (migration 0007)
    { code: 'AT', name: 'Accident du travail', justified: true, paid: false, payrollRubricCode: 'ABS_NP', indemnityRubricCode: 'IND_AT' },
    { code: 'CONGE', name: 'Congé payé', justified: true, paid: true },
    { code: 'CONGE_SS', name: 'Congé sans solde', justified: true, paid: false, payrollRubricCode: 'ABS_NP' },
    { code: 'EVAC_NP', name: 'Évacuation / départ anticipé non payé', justified: false, paid: false, payrollRubricCode: 'ABS_NP' },
    { code: 'MISE_A_PIED', name: 'Mise à pied', justified: true, paid: false, payrollRubricCode: 'ABS_NP' },
    { code: 'MALADIE_IND', name: 'Absence maladie 50 %', justified: true, paid: false, payrollRubricCode: 'ABS_NP', indemnityRubricCode: 'IND_MALADIE' },
  ], skipDuplicates: true });

  await db.leaveType.createMany({ data: [
    { code: 'CA', name: 'Congé annuel', annualDays: 0, accrualPerMonth: 2.5, carryForwardMax: 10, paid: true },
    { code: 'EXC', name: 'Congé exceptionnel (événement familial)', annualDays: 5, paid: true, exceptional: true },
    { code: 'MAT', name: 'Congé maternité', annualDays: 182, paid: true, exceptional: true },
    { code: 'CSS', name: 'Congé sans solde', annualDays: 0, paid: false },
  ] });

  const R = (code: string, label: string, kind: string, o: Record<string, unknown> = {}) => ({ code, label, kind, ...o });
  await db.payrollRubric.createMany({ data: [
    R('SAL_BASE', 'Salaire de base', 'EARNING', { nature: 'FIXED', calcMethod: 'SYSTEM', source: 'SYSTEM', displayOrder: 10, accountingCode: '6611', requiresApproval: false }),
    R('PRIME_TRANSPORT', 'Indemnité de transport', 'EARNING', { nature: 'FIXED', taxable: false, socialSubject: false, displayOrder: 20, accountingCode: '6612' }),
    R('PRIME_PANIER', 'Prime de panier', 'EARNING', { nature: 'FIXED', taxable: true, socialSubject: true, displayOrder: 21, accountingCode: '6612' }),
    R('PRIME_ANC', "Prime d'ancienneté", 'EARNING', { nature: 'FIXED', displayOrder: 22, accountingCode: '6612' }),
    R('PRIME_RDT', 'Prime de rendement', 'EARNING', { nature: 'VARIABLE', displayOrder: 30, accountingCode: '6613', source: 'IMPORT' }),
    R('PRIME_ARME', 'Prime port d\'arme', 'EARNING', { nature: 'FIXED', displayOrder: 31, accountingCode: '6613' }),
    R('HS_JOUR', 'Heures supplémentaires jour', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_DAY_RATE', displayOrder: 40, accountingCode: '6614', source: 'HR' }),
    R('HS_NUIT', 'Heures supplémentaires nuit', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_NIGHT_RATE', displayOrder: 41, accountingCode: '6614', source: 'HR' }),
    R('HS_REPOS', 'Heures supplémentaires repos', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_REST_RATE', displayOrder: 42, accountingCode: '6614', source: 'HR' }),
    R('HS_FERIE', 'Heures travaillées jour férié', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_HOLIDAY_RATE', displayOrder: 43, accountingCode: '6614', source: 'HR' }),
    R('HS_25', 'Heures supplémentaires majorées 25 %', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_T1_RATE', displayOrder: 44, accountingCode: '6614', source: 'HR' }),
    R('HS_50', 'Heures supplémentaires majorées 50 %', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', parameterCode: 'OT_T2_RATE', displayOrder: 45, accountingCode: '6614', source: 'HR' }),
    R('IND_MALADIE', 'Indemnité maladie (absence indemnisée)', 'EARNING', { calcMethod: 'QUANTITY_X_HOURLY', multiplier: 0.5, displayOrder: 51, accountingCode: '6611', source: 'HR' }),
    R('ABS_NP', 'Retenue absence non payée (heures)', 'EARNING', { sign: -1, calcMethod: 'QUANTITY_X_HOURLY', multiplier: 1, displayOrder: 50, accountingCode: '6611', source: 'HR' }),
    R('RAPPEL', 'Rappel de salaire', 'EARNING', { displayOrder: 60, accountingCode: '6611' }),
    R('REGUL', 'Régularisation', 'EARNING', { displayOrder: 61, accountingCode: '6611' }),
    R('AVN', 'Avantage en nature (logement)', 'BENEFIT', { nature: 'FIXED', displayOrder: 70, accountingCode: '6615' }),
    R('CNSS_SAL', 'Cotisation CNSS salariale', 'EMPLOYEE_CONTRIBUTION', { calcMethod: 'SYSTEM', source: 'SYSTEM', displayOrder: 80, accountingCode: '431', requiresApproval: false }),
    R('CNSS_PAT', 'Cotisation CNSS patronale', 'EMPLOYER_CONTRIBUTION', { calcMethod: 'SYSTEM', source: 'SYSTEM', displayOrder: 81, accountingCode: '6645', requiresApproval: false }),
    R('ITS', 'Impôt sur les traitements et salaires (ITS)', 'TAX', { calcMethod: 'SYSTEM', source: 'SYSTEM', displayOrder: 90, accountingCode: '447', requiresApproval: false }),
    R('AVANCE', 'Avance exceptionnelle', 'DEDUCTION', { taxable: false, socialSubject: false, displayOrder: 95, accountingCode: '425' }),
    R('PRET', 'Remboursement de prêt (échéance)', 'DEDUCTION', { taxable: false, socialSubject: false, displayOrder: 96, accountingCode: '425' }),
    R('RET_DIV', 'Autres retenues (SIAF, Arulos…)', 'DEDUCTION', { taxable: false, socialSubject: false, displayOrder: 97, accountingCode: '425' }),
    R('SAISIE', 'Saisie sur salaire', 'DEDUCTION', { taxable: false, socialSubject: false, displayOrder: 98, accountingCode: '427' }),
  ], skipDuplicates: true });
  await db.payrollBase.createMany({ data: [
    { code: 'BASE', name: 'Salaire de base', rubricCodes: ['SAL_BASE'] },
    { code: 'BASE_PRIMES', name: 'Salaire de base + primes fixes', rubricCodes: ['SAL_BASE', 'PRIME_PANIER', 'PRIME_ARME', 'PRIME_ANC'] },
  ], skipDuplicates: true });
  await db.payrollTemplate.create({ data: { code: 'AGENT', name: 'Agent de sécurité', description: 'Montants indicatifs — à ajuster', lines: { create: [{ rubricCode: 'PRIME_TRANSPORT', amount: 5000 }, { rubricCode: 'PRIME_PANIER', amount: 3000 }] } } });
  await db.payrollTemplate.create({ data: { code: 'AGENT_ARME', name: 'Agent de sécurité armé', description: 'Montants indicatifs — à ajuster', lines: { create: [{ rubricCode: 'PRIME_TRANSPORT', amount: 5000 }, { rubricCode: 'PRIME_PANIER', amount: 3000 }, { rubricCode: 'PRIME_ARME', amount: 10000 }] } } });

  const from = d('2025-01-01');
  const P = (code: string, label: string, value: number, notes = 'Valeur indicative — À VALIDER par un spécialiste de la paie à Djibouti') => ({ code, label, value, effectiveFrom: from, validated: false, notes });
  await db.payrollParameter.createMany({ data: [
    P('CNSS_EMPLOYEE_RATE', 'Taux CNSS part salariale', 0.04),
    P('CNSS_EMPLOYER_RATE', 'Taux CNSS part patronale', 0.157),
    P('CNSS_CEILING', 'Plafond mensuel CNSS (0 = aucun)', 0),
    P('ITS_ABATEMENT_RATE', 'Abattement forfaitaire ITS', 0),
    P('HOURS_PER_MONTH', 'Heures mensuelles de référence', 208, 'Paramètre interne'),
    P('DAYS_PER_MONTH', 'Jours mensuels de référence', 30, 'Paramètre interne'),
    P('OT_DAY_RATE', 'Majoration HS jour', 1.25),
    P('OT_NIGHT_RATE', 'Majoration HS nuit', 1.5),
    P('OT_REST_RATE', 'Majoration HS repos hebdomadaire', 1.5),
    P('OT_HOLIDAY_RATE', 'Majoration heures jour férié', 1.0, 'Règle client : travail des jours fériés payé double (salaire + 100 %)'),
    P('OT_T1_RATE', 'Majoration HS hebdomadaires : premières heures au-delà du seuil', 1.25, 'Règle client : au-delà de 48 h/semaine, les 8 premières heures à +25 %'),
    P('OT_T2_RATE', 'Majoration HS hebdomadaires : heures suivantes', 1.5, 'Règle client : au-delà des 8 premières heures supplémentaires, +50 %'),
    P('INDEMNITY_DAYS_PER_YEAR', 'Indemnité de licenciement (jours/an)', 10),
    P('INDEMNITY_MIN_YEARS', 'Ancienneté minimale pour indemnité (ans)', 1),
    P('SALARY_VARIATION_THRESHOLD', 'Seuil contrôle variation net vs mois précédent', 0.2, 'Paramètre de contrôle'),
    P('UNUSUAL_ITEM_FACTOR', 'Seuil élément inhabituel (x salaire de base)', 0.5, 'Paramètre de contrôle'),
  ], skipDuplicates: true });
  await db.taxBracket.createMany({ data: [
    { effectiveFrom: from, lowerBound: 0, upperBound: 30000, rate: 0.02 },
    { effectiveFrom: from, lowerBound: 30000, upperBound: 50000, rate: 0.15 },
    { effectiveFrom: from, lowerBound: 50000, upperBound: 150000, rate: 0.18 },
    { effectiveFrom: from, lowerBound: 150000, upperBound: 600000, rate: 0.2 },
    { effectiveFrom: from, lowerBound: 600000, upperBound: null, rate: 0.3 },
  ] });

  await db.workTimeRule.create({ data: { code: 'CONV-SEC', name: 'Convention gardiennage (paramétrable)', maxDailyHours: 12, maxWeeklyHours: 60, minRestHours: 11, effectiveFrom: from } });
  await db.shiftTemplate.createMany({ data: [
    { code: 'J12', name: 'Jour 12h', startTime: '06:00', endTime: '18:00', kind: 'ROTATING', color: '#21866C' },
    { code: 'N12', name: 'Nuit 12h', startTime: '18:00', endTime: '06:00', kind: 'ROTATING', isNight: true, color: '#142B4A' },
    { code: 'M8', name: 'Matin 8h', startTime: '06:00', endTime: '14:00', kind: 'STAGGERED', color: '#3B82A0' },
    { code: 'S8', name: 'Soir 8h', startTime: '14:00', endTime: '22:00', kind: 'STAGGERED', color: '#B7791F' },
    { code: 'ADM', name: 'Administratif', startTime: '07:00', endTime: '15:00', kind: 'FIXED', color: '#64748B' },
  ], skipDuplicates: true }); // M8/S8/N8 also come from migration 0004
  await db.rotationCycle.create({ data: { code: '2J2N2R', name: '2 jours / 2 nuits / 2 repos', pattern: ['J12', 'J12', 'N12', 'N12', 'REST', 'REST'] } });

  const year = new Date().getUTCFullYear();
  const hol: [string, string][] = [];
  for (const y of [year - 1, year, year + 1]) hol.push([`${y}-01-01`, "Jour de l'an"], [`${y}-05-01`, 'Fête du travail'], [`${y}-06-27`, "Fête de l'indépendance"], [`${y}-06-28`, "Lendemain de l'indépendance"], [`${y}-12-25`, 'Noël']);
  await db.publicHoliday.createMany({ data: hol.map(([dt, name]) => ({ date: d(dt), name })), skipDuplicates: true });

  await db.competency.createMany({ data: [
    ['SURV', 'Surveillance et rondes', 'Sécurité'], ['ACC', "Contrôle d'accès", 'Sécurité'], ['INC', 'Sécurité incendie', 'Sécurité'], ['SST', 'Secourisme (SST)', 'Sécurité'],
    ['ARM', 'Maniement des armes', 'Sécurité'], ['RADIO', 'Communication radio', 'Opérations'], ['LANG_EN', 'Anglais', 'Langues'], ['LANG_AR', 'Arabe', 'Langues'], ['CONDUITE', 'Conduite véhicule', 'Logistique'], ['XLS', 'Bureautique', 'Administration'],
  ].map(([code, name, category]) => ({ code, name, category })) });
}
