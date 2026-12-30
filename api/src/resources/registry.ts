import { FieldDef, ResourceDef } from './types';

const s = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'string', ...o });
const t = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'text', ...o });
const i = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'int', ...o });
const dec = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'decimal', ...o });
const b = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'boolean', ...o });
const dt = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'date', ...o });
const dtt = (name: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'datetime', ...o });
const e = (name: string, options: string[], o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'enum', options, ...o });
const ch = (name: string, list: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'choice', choiceList: list, ...o });
const chs = (name: string, list: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'choices', choiceList: list, ...o });
const r = (name: string, ref: string, o: Partial<FieldDef> = {}): FieldDef => ({ name, type: 'ref', ref, ...o });
const active = b('active', { default: true, list: true, filter: true });
const emp = (o: Partial<FieldDef> = {}) => r('employeeId', 'employees', { required: true, list: true, filter: true, ...o });

export const RESOURCES: ResourceDef[] = [
  // ── Organisation ──
  { name: 'companies', model: 'company', module: 'org', title: ['code', 'name'], search: ['code', 'name', 'taxId'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), s('legalForm', { list: true }), s('taxId', { list: true }), s('socialSecurityNo'), t('address'), s('currency', { default: 'DJF', list: true }), active] },
  { name: 'establishments', model: 'establishment', module: 'org', title: ['code', 'name'], search: ['code', 'name', 'city'], remove: 'active',
    fields: [r('companyId', 'companies', { required: true, list: true, filter: true }), s('code', { required: true, list: true }), s('name', { required: true, list: true }), s('city', { list: true }), t('address'), active] },
  { name: 'departments', model: 'department', module: 'org', title: ['code', 'name'], search: ['code', 'name'], remove: 'active',
    fields: [r('establishmentId', 'establishments', { required: true, list: true, filter: true }), s('code', { required: true, list: true }), s('name', { required: true, list: true }), active] },
  { name: 'categories', model: 'professionalCategory', module: 'org', title: ['code', 'name'], search: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), dec('minSalary', { list: true, sensitive: 'salary.view' }), active] },
  { name: 'positions', model: 'position', module: 'org', title: ['code', 'title'], search: ['code', 'title'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('title', { required: true, list: true }), r('categoryId', 'categories', { relation: 'category', list: true, filter: true }), active] },

  // ── Clients / sites / posts ──
  { name: 'clients', model: 'client', module: 'clients', title: ['code', 'name'], search: ['code', 'name', 'contactName'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), s('contactName', { list: true }), s('phone', { list: true }), { name: 'email', type: 'email' }, t('address'), s('contractRef'), active] },
  { name: 'sites', model: 'clientSite', module: 'clients', title: ['code', 'name'], search: ['code', 'name', 'city'], remove: 'active',
    fields: [r('clientId', 'clients', { required: true, list: true, filter: true }), s('code', { required: true, list: true }), s('name', { required: true, list: true }), s('city', { list: true }), t('address'), dec('latitude'), dec('longitude'), i('geofenceRadiusM', { default: 150 }), active] },
  { name: 'posts', model: 'securityPost', module: 'clients', title: ['code', 'name'], search: ['code', 'name'], remove: 'active',
    fields: [r('siteId', 'sites', { required: true, list: true, filter: true }), s('code', { required: true, list: true }), s('name', { required: true, list: true }), e('postType', ['STATIC', 'PATROL', 'RECEPTION', 'CCTV'], { default: 'STATIC', list: true, filter: true }), b('armed', { list: true }), t('description'), active] },

  // ── Employees (writes go through EmployeesService) ──
  { name: 'employees', model: 'employee', module: 'employees', title: ['matricule', 'lastName', 'firstName'], search: ['matricule', 'lastName', 'firstName', 'phone', 'email'],
    create: false, update: false, remove: false, baseWhere: { deletedAt: null }, sort: { field: 'matricule', dir: 'asc' },
    fields: [
      s('matricule', { list: true, readOnly: true }), s('lastName', { required: true, list: true }), s('firstName', { required: true, list: true }),
      r('companyId', 'companies', { list: true, filter: true }), r('establishmentId', 'establishments', { list: true, filter: true }), r('departmentId', 'departments', { list: true, filter: true }),
      r('positionId', 'positions', { list: true, filter: true }), r('categoryId', 'categories', { relation: 'category', filter: true }),
      dt('hireDate', { list: true }), dt('exitDate'), e('status', ['ACTIVE', 'SUSPENDED', 'EXITED'], { list: true, filter: true }), s('phone'),
      dec('baseSalary', { sensitive: 'salary.view' }),
    ] },
  { name: 'employee-history', model: 'employeeHistory', module: 'employees', title: ['kind', 'effectiveDate'], create: false, update: false, remove: false, employeeScoped: true, sort: { field: 'effectiveDate', dir: 'desc' },
    fields: [emp(), e('kind', ['HIRE', 'TRANSFER', 'SALARY_CHANGE', 'POSITION_CHANGE', 'STATUS_CHANGE', 'EXIT', 'UPDATE'], { list: true, filter: true }), dt('effectiveDate', { list: true }), t('reason', { list: true }), s('createdBy', { list: true }), { name: 'newValues', type: 'json', list: true, sensitive: 'employees.sensitive' }] },

  // ── Contracts ──
  { name: 'contract-types', model: 'contractType', module: 'contracts', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), b('requiresEndDate', { list: true }), i('defaultProbationDays', { list: true }), active] },
  { name: 'contracts', model: 'contract', module: 'contracts', title: ['reference'], search: ['reference', 'jobTitle'], employeeScoped: true, remove: false, sort: { field: 'startDate', dir: 'desc' },
    fields: [s('reference', { list: true, readOnly: true }), emp({ createOnly: true }), r('contractTypeId', 'contract-types', { required: true, list: true, filter: true, relation: 'contractType', createOnly: true }),
      dt('startDate', { required: true, list: true, createOnly: true }), dt('endDate', { list: true }), dt('probationEndDate', { list: true }), dt('probationRenewedUntil', { readOnly: true }), e('probationStatus', ['RENEWED', 'CONFIRMED'], { readOnly: true, list: true, filter: true }), dec('baseSalary', { required: true, sensitive: 'salary.view', list: true }),
      dec('weeklyHours', { default: 48 }), s('jobTitle'), e('status', ['DRAFT', 'ACTIVE', 'ENDED', 'TERMINATED'], { default: 'ACTIVE', list: true, filter: true }), r('renewalOfId', 'contracts', { relation: 'renewalOf', createOnly: true }), t('notes')] },
  { name: 'contract-amendments', model: 'contractAmendment', module: 'contracts', title: ['description'], remove: false, update: false,
    fields: [r('contractId', 'contracts', { required: true, list: true, filter: true }), dt('effectiveDate', { required: true, list: true }), t('description', { required: true, list: true }), dec('newSalary', { sensitive: 'salary.view', list: true }), dt('newEndDate', { list: true }), s('newJobTitle')] },

  // ── HR administration ──
  { name: 'disciplinary', model: 'disciplinaryRecord', module: 'hradmin', title: ['type', 'date'], employeeScoped: true, remove: false, sort: { field: 'date', dir: 'desc' },
    fields: [emp(), dt('date', { required: true, list: true }), e('type', ['WARNING', 'REPRIMAND', 'SUSPENSION', 'DISMISSAL'], { required: true, list: true, filter: true }), t('reason', { required: true, list: true }), t('sanction'), e('status', ['OPEN', 'NOTIFIED', 'CLOSED'], { default: 'OPEN', list: true, filter: true })] },
  { name: 'hr-requests', model: 'hrRequest', module: 'hradmin', title: ['type'], remove: false, sort: { field: 'createdAt', dir: 'desc' },
    fields: [r('employeeId', 'employees', { required: true, list: true, filter: true, relation: '' }), e('type', ['CERTIFICATE_EMPLOYMENT', 'SALARY_CERTIFICATE', 'ATTESTATION', 'OTHER'], { required: true, list: true, filter: true }), e('status', ['REQUESTED', 'ISSUED', 'REJECTED'], { default: 'REQUESTED', list: true, filter: true }), t('notes'), dtt('issuedAt', { readOnly: true, list: true })] },
  { name: 'onboarding-tasks', model: 'onboardingTask', module: 'recruitment', title: ['title'], employeeScoped: true, remove: 'hard',
    fields: [emp(), s('title', { required: true, list: true }), dt('dueDate', { list: true }), s('assignee', { list: true }), b('done', { list: true, filter: true })] },

  // ── Recruitment ──
  { name: 'requisitions', model: 'jobRequisition', module: 'recruitment', title: ['reference', 'title'], search: ['reference', 'title'], remove: false,
    fields: [s('reference', { required: true, list: true }), s('title', { required: true, list: true }), r('positionId', 'positions', { list: true, filter: true }), r('departmentId', 'departments', { relation: '' }), i('headcount', { default: 1, list: true }), t('description'), e('status', ['OPEN', 'ON_HOLD', 'FILLED', 'CLOSED'], { default: 'OPEN', list: true, filter: true }), dt('openedAt', { list: true })] },
  { name: 'candidates', model: 'candidate', module: 'recruitment', title: ['lastName', 'firstName'], search: ['lastName', 'firstName', 'email', 'phone', 'occupation', 'domains', 'skills', 'education', 'languages', 'drivingLicense', 'idNumber', 'jobSeekerNumber', 'notes'], remove: false, sort: { field: 'createdAt', dir: 'desc' },
    fields: [s('lastName', { required: true, list: true }), s('firstName', { required: true, list: true }), { name: 'email', type: 'email', list: true }, s('phone', { list: true }), s('occupation', { list: true, filter: true }), chs('domains', 'DOMAIN', { list: true }), chs('skills', 'SKILL', { list: true }),
      i('experienceYears', { list: true, filter: true }), ch('education', 'EDUCATION', { list: true }), chs('languages', 'LANGUAGE'), chs('drivingLicense', 'LICENCE'), s('availability'), { name: 'expectedSalary', type: 'money' }, t('notes'),
      e('gender', ['M', 'F']), dt('birthDate'), s('birthPlace'), ch('nationality', 'NATIONALITY'), e('maritalStatus', ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED']), s('idNumber'), s('jobSeekerNumber'), t('address'), s('source'), e('status', ['ACTIVE', 'HIRED', 'ARCHIVED'], { default: 'ACTIVE', list: true, filter: true, readOnly: true })] },
  { name: 'applications', model: 'application', module: 'recruitment', title: ['status'], remove: false, update: false, sort: { field: 'updatedAt', dir: 'desc' },
    fields: [r('candidateId', 'candidates', { required: true, list: true, filter: true }), r('requisitionId', 'requisitions', { list: true, filter: true }), e('status', ['RECEIVED', 'PRESELECTED', 'INTERVIEW', 'WRITTEN_TEST', 'TRAINING', 'EVALUATED', 'SELECTED', 'APPROVED', 'REJECTED', 'PENDING', 'HIRED'], { list: true, filter: true, readOnly: true }), i('score', { list: true }), i('testScore', { min: 0, max: 20, list: true }), t('notes')] },
  { name: 'interviews', model: 'interview', module: 'recruitment', title: ['scheduledAt'], remove: 'hard', sort: { field: 'scheduledAt', dir: 'desc' },
    fields: [r('applicationId', 'applications', { required: true, list: true, filter: true }), dtt('scheduledAt', { required: true, list: true }), s('location', { list: true }), s('interviewer', { list: true }), b('invitationSent', { list: true }), t('notes'), i('score', { min: 0, max: 20, list: true }), e('recommendation', ['HIRE', 'CONSIDER', 'REJECT'], { list: true })] },

  // ── Planning ──
  { name: 'shift-templates', model: 'shiftTemplate', module: 'planning', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), { name: 'startTime', type: 'time', required: true, list: true }, { name: 'endTime', type: 'time', required: true, list: true }, i('breakMinutes', { default: 0 }), e('kind', ['FIXED', 'VARIABLE', 'ROTATING', 'STAGGERED'], { default: 'FIXED', list: true }), b('isNight', { list: true }), { name: 'color', type: 'color', default: '#21866C' }, active] },
  { name: 'rotation-cycles', model: 'rotationCycle', module: 'planning', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), { name: 'pattern', type: 'strings', required: true, list: true }, active] },
  { name: 'teams', model: 'team', module: 'planning', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), r('siteId', 'sites', { relation: '', list: true }), r('cycleId', 'rotation-cycles', { relation: '', list: true }), active] },
  { name: 'public-holidays', model: 'publicHoliday', module: 'planning', title: ['date', 'name'], remove: 'hard', sort: { field: 'date', dir: 'asc' },
    fields: [dt('date', { required: true, list: true }), s('name', { required: true, list: true })] },
  { name: 'work-time-rules', model: 'workTimeRule', module: 'planning', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), dec('maxDailyHours', { required: true, list: true }), dec('maxWeeklyHours', { required: true, list: true }), dec('minRestHours', { required: true, list: true }), { name: 'nightStart', type: 'time', default: '21:00' }, { name: 'nightEnd', type: 'time', default: '05:00' }, dt('effectiveFrom', { required: true, list: true }), active] },
  { name: 'staffing-requirements', model: 'staffingRequirement', module: 'planning', title: ['startTime', 'endTime'], remove: 'active',
    fields: [r('postId', 'posts', { required: true, list: true, filter: true }), dt('validFrom', { required: true, list: true }), dt('validTo', { list: true }), { name: 'weekdays', type: 'ints', default: [1, 2, 3, 4, 5, 6, 7], list: true }, { name: 'startTime', type: 'time', required: true, list: true }, { name: 'endTime', type: 'time', required: true, list: true }, dec('headcount', { required: true, min: 0.5, list: true }), s('periodLabel', { list: true }), active] },
  { name: 'choice-items', model: 'choiceItem', module: 'settings', title: ['list', 'value'], search: ['value'], remove: 'hard', sort: { field: 'list', dir: 'asc' },
    fields: [e('list', ['DOMAIN', 'EDUCATION', 'LANGUAGE', 'LICENCE', 'SKILL', 'NATIONALITY', 'TRAINING_NATURE'], { required: true, list: true, filter: true }), s('value', { required: true, list: true }), i('sortOrder', { default: 0, list: true }), active] },
  { name: 'shift-swaps', model: 'shiftSwap', module: 'planning', title: ['status'], create: false, update: false, remove: false, sort: { field: 'createdAt', dir: 'desc' },
    fields: [s('assignmentId', { list: true }), r('fromEmployeeId', 'employees', { relation: '', list: true }), r('toEmployeeId', 'employees', { relation: '', list: true }), t('reason', { list: true }), e('status', ['REQUESTED', 'APPROVED', 'REJECTED'], { list: true, filter: true })] },

  // ── Attendance / qualification (read lists; writes via domain services) ──
  { name: 'absence-types', model: 'absenceType', module: 'qualification', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), b('justified', { list: true }), b('paid', { list: true }), s('payrollRubricCode', { list: true }), s('indemnityRubricCode', { list: true }), active] },
  { name: 'control-anomalies', model: 'controlAnomaly', module: 'attendance', title: ['type'], create: false, update: false, remove: false, employeeScoped: false, sort: { field: 'date', dir: 'desc' },
    fields: [e('type', ['NO_CONTROL', 'INCOMPLETE_CLOCKING', 'EVACUATION_NO_END', 'REPLACEMENT_INCOMPLETE', 'DOUBLE_ASSIGNMENT', 'TIME_INCONSISTENCY', 'ABSENCE_NOT_QUALIFIED'], { list: true, filter: true }), dt('date', { list: true, filter: true }), r('employeeId', 'employees', { list: true, filter: true }), e('severity', ['INFO', 'WARNING', 'CRITICAL'], { list: true, filter: true }), t('message', { list: true }), e('status', ['OPEN', 'RESOLVED', 'IGNORED'], { list: true, filter: true }), t('resolution')] },
  { name: 'qualifications', model: 'hrQualification', module: 'qualification', title: ['decision'], create: false, update: false, remove: false, sort: { field: 'at', dir: 'desc' },
    fields: [e('targetType', ['ABSENCE', 'EVACUATION', 'REPLACEMENT', 'OVERTIME', 'EVENT'], { list: true, filter: true }), s('targetId', { list: true }), e('decision', ['APPROVED', 'REJECTED', 'QUALIFIED'], { list: true, filter: true }), s('category', { list: true }), b('justified', { list: true }), b('paid', { list: true }), t('comment', { list: true }), s('by', { list: true }), dtt('at', { list: true })] },

  // ── Leave ──
  { name: 'leave-types', model: 'leaveType', module: 'leave', title: ['code', 'name'], remove: 'active',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), dec('annualDays', { list: true }), dec('accrualPerMonth', { list: true }), dec('carryForwardMax', { list: true }), b('paid', { default: true, list: true }), b('exceptional', { list: true }), active] },
  { name: 'leave-balances', model: 'leaveBalance', module: 'leave', title: ['year'], employeeScoped: true, remove: false, sort: { field: 'year', dir: 'desc' },
    fields: [emp(), r('leaveTypeId', 'leave-types', { required: true, list: true, filter: true }), i('year', { required: true, list: true, filter: true }), dec('entitled', { list: true }), dec('carried', { list: true }), dec('taken', { list: true, readOnly: true })] },

  // ── Training / careers ──
  { name: 'training-providers', model: 'trainingProvider', module: 'training', title: ['name'], remove: 'active',
    fields: [s('name', { required: true, list: true }), s('contact', { list: true }), { name: 'email', type: 'email', list: true }, s('phone', { list: true }), active] },
  { name: 'training-needs', model: 'trainingNeed', module: 'training', title: ['topic'], remove: false, sort: { field: 'createdAt', dir: 'desc' },
    fields: [r('employeeId', 'employees', { list: true, filter: true }), s('topic', { required: true, list: true }), e('priority', ['LOW', 'MEDIUM', 'HIGH'], { default: 'MEDIUM', list: true, filter: true }), e('status', ['REQUESTED', 'APPROVED', 'PLANNED', 'REJECTED', 'DONE'], { default: 'REQUESTED', list: true, filter: true }), i('planYear', { list: true, filter: true }), t('notes')] },
  { name: 'training-sessions', model: 'trainingSession', module: 'training', title: ['title'], search: ['title', 'nature', 'trainer'], remove: false, sort: { field: 'startDate', dir: 'desc' },
    fields: [s('title', { required: true, list: true }), e('kind', ['BASE', 'EPI', 'PS'], { list: true, filter: true }), s('trainer', { list: true }), r('providerId', 'training-providers', { list: true, filter: true }), dt('startDate', { required: true, list: true }), dt('endDate', { required: true, list: true }), ch('nature', 'TRAINING_NATURE', { list: true }), dec('durationHours', { list: true }), e('mode', ['INTERNAL', 'EXTERNAL'], { list: true, filter: true }), i('capacity', { default: 20 }), dec('cost', { sensitive: 'salary.view' }), e('status', ['PLANNED', 'ONGOING', 'COMPLETED', 'CANCELLED'], { default: 'PLANNED', list: true, filter: true }), s('certificationName'), i('validityMonths')] },
  { name: 'training-attendance', model: 'trainingAttendance', module: 'training', title: ['employeeId'], employeeScoped: true, remove: 'hard',
    fields: [r('sessionId', 'training-sessions', { required: true, list: true, filter: true }), emp(), b('attended', { list: true }), s('result', { list: true })] },
  { name: 'certifications', model: 'certification', module: 'training', title: ['name'], employeeScoped: true, search: ['name', 'issuer', 'number'], remove: 'hard', sort: { field: 'expiresAt', dir: 'asc' },
    fields: [emp(), s('name', { required: true, list: true, filter: true }), s('issuer', { list: true }), s('number'), dt('issuedAt', { required: true, list: true }), dt('expiresAt', { list: true })] },
  { name: 'competencies', model: 'competency', module: 'careers', title: ['code', 'name'], remove: 'hard',
    fields: [s('code', { required: true, list: true }), s('name', { required: true, list: true }), s('category', { list: true, filter: true })] },
  { name: 'employee-competencies', model: 'employeeCompetency', module: 'careers', title: ['level'], employeeScoped: true, remove: 'hard',
    fields: [emp(), r('competencyId', 'competencies', { required: true, list: true, filter: true }), i('level', { min: 1, max: 5, default: 1, list: true, filter: true }), dt('assessedAt', { list: true })] },
  { name: 'reviews', model: 'performanceReview', module: 'careers', title: ['year'], employeeScoped: true, remove: false, sort: { field: 'year', dir: 'desc' },
    fields: [emp(), i('year', { required: true, list: true, filter: true }), i('rating', { required: true, min: 1, max: 5, list: true }), t('objectives'), t('comments'), s('reviewer', { list: true }), e('status', ['DRAFT', 'COMPLETED'], { default: 'DRAFT', list: true, filter: true })] },

  // ── Payroll configuration ──
  { name: 'payroll-parameters', model: 'payrollParameter', module: 'payrollconfig', title: ['code', 'effectiveFrom'], remove: false, sort: { field: 'code', dir: 'asc' },
    fields: [s('code', { required: true, list: true, filter: true, createOnly: true }), s('label', { required: true, list: true }), dec('value', { required: true, list: true }), dt('effectiveFrom', { required: true, list: true, createOnly: true }), dt('effectiveTo', { list: true }), b('validated', { list: true, filter: true, readOnly: true }), s('validatedBy', { readOnly: true, list: true }), t('notes')] },
  { name: 'tax-brackets', model: 'taxBracket', module: 'payrollconfig', title: ['lowerBound'], remove: 'hard', sort: { field: 'lowerBound', dir: 'asc' },
    fields: [s('scheme', { default: 'ITS', list: true }), dt('effectiveFrom', { required: true, list: true, filter: true }), { name: 'lowerBound', type: 'money', required: true, list: true }, { name: 'upperBound', type: 'money', list: true }, { name: 'fixedAmount', type: 'money', default: 0, list: true }, { name: 'rate', type: 'percent', default: 0, list: true }, b('validated', { list: true, readOnly: true })] },
  { name: 'rubrics', model: 'payrollRubric', module: 'payrollconfig', title: ['code', 'label'], search: ['code', 'label'], remove: 'active', sort: { field: 'displayOrder', dir: 'asc' },
    fields: [s('code', { required: true, list: true, createOnly: true }), s('label', { required: true, list: true }),
      e('kind', ['EARNING', 'BENEFIT', 'DEDUCTION', 'EMPLOYEE_CONTRIBUTION', 'EMPLOYER_CONTRIBUTION', 'TAX', 'INFO'], { required: true, list: true, filter: true }),
      e('nature', ['FIXED', 'VARIABLE', 'CALCULATED'], { default: 'VARIABLE', list: true, filter: true }), e('calcMethod', ['AMOUNT', 'QUANTITY_X_HOURLY', 'QUANTITY_X_DAILY', 'PERCENT_OF_BASE', 'SYSTEM'], { default: 'AMOUNT', list: true }),
      dec('multiplier'), s('parameterCode'), b('taxable', { default: true, list: true }), b('socialSubject', { default: true, list: true }), i('sign', { default: 1 }), i('displayOrder', { default: 100 }), s('accountingCode'),
      e('source', ['ANY', 'IMPORT', 'HR', 'SYSTEM'], { default: 'ANY' }), b('requiresApproval', { default: true }), b('showOnPayslip', { default: true }),
      b('carryOver', { default: false, list: true, filter: true }), s('baseCode', { list: true }), active] },
  { name: 'payroll-bases', model: 'payrollBase', module: 'payrollconfig', title: ['code', 'name'], search: ['code', 'name'], remove: 'active', sort: { field: 'code', dir: 'asc' },
    fields: [s('code', { required: true, list: true, createOnly: true }), s('name', { required: true, list: true }), { name: 'rubricCodes', type: 'strings', required: true, list: true }, active] },
  { name: 'payroll-templates', model: 'payrollTemplate', module: 'payrollconfig', title: ['code', 'name'], search: ['code', 'name'], remove: 'active', sort: { field: 'code', dir: 'asc' },
    fields: [s('code', { required: true, list: true, createOnly: true }), s('name', { required: true, list: true }), t('description', { list: true }), active] },
  { name: 'payroll-template-lines', model: 'payrollTemplateLine', module: 'payrollconfig', title: ['rubricCode'], remove: 'hard', sort: { field: 'rubricCode', dir: 'asc' },
    fields: [r('templateId', 'payroll-templates', { required: true, list: true, filter: true }), s('rubricCode', { required: true, list: true, filter: true }), { name: 'amount', type: 'money', list: true }, dec('quantity', { list: true })] },
  { name: 'loans', model: 'employeeLoan', module: 'payroll', title: ['label'], employeeScoped: true, search: ['label', 'reference'], remove: false, sort: { field: 'createdAt', dir: 'desc' },
    fields: [emp(), e('kind', ['LOAN', 'ADVANCE', 'GARNISHMENT', 'OTHER'], { default: 'LOAN', required: true, list: true, filter: true }), s('reference', { list: true }), s('label', { required: true, list: true }),
      e('rubricCode', ['PRET', 'AVANCE', 'SAISIE', 'RET_DIV'], { default: 'PRET', required: true }), { name: 'principal', type: 'money', required: true, list: true, sensitive: 'salary.view' }, { name: 'installment', type: 'money', required: true, list: true, sensitive: 'salary.view' },
      dt('startDate', { required: true, list: true }), e('status', ['ACTIVE', 'SUSPENDED', 'CLOSED'], { default: 'ACTIVE', list: true, filter: true, readOnly: true }), t('notes')] },
  { name: 'fixed-elements', model: 'employeeFixedElement', module: 'payrollconfig', title: ['rubricCode'], employeeScoped: true, remove: 'hard',
    fields: [emp(), s('rubricCode', { required: true, list: true, filter: true }), dec('amount', { required: true, list: true, sensitive: 'salary.view' }), dt('startDate', { required: true, list: true }), dt('endDate', { list: true })] },

  // ── Platform ──
  { name: 'saved-reports', model: 'savedReport', module: 'reports', title: ['name'], remove: 'hard',
    fields: [s('name', { required: true, list: true }), { name: 'definition', type: 'json', required: true }, b('shared', { list: true }), s('ownerId', { readOnly: true })] },
  { name: 'login-events', model: 'loginEvent', module: 'audit', title: ['email'], create: false, update: false, remove: false, search: ['email', 'ip'], sort: { field: 'at', dir: 'desc' },
    fields: [s('email', { list: true }), b('success', { list: true, filter: true }), s('reason', { list: true }), s('ip', { list: true }), s('userAgent'), dtt('at', { list: true })] },

  // ── Product extensions (feature-flagged per tenant) ──
  { name: 'patrols', model: 'patrol', module: 'patrols', feature: 'PATROLS', title: ['code', 'name'], remove: 'active',
    fields: [r('siteId', 'sites', { required: true, list: true, filter: true }), s('code', { required: true, list: true }), s('name', { required: true, list: true }), { name: 'checkpoints', type: 'strings', required: true, list: true }, i('frequencyMinutes', { default: 120, list: true }), active] },
  { name: 'patrol-rounds', model: 'patrolRound', module: 'patrols', feature: 'PATROLS', title: ['startedAt'], remove: false, sort: { field: 'startedAt', dir: 'desc' },
    fields: [r('patrolId', 'patrols', { required: true, list: true, filter: true }), r('employeeId', 'employees', { relation: '', required: true, list: true }), dtt('startedAt', { required: true, list: true }), dtt('completedAt', { list: true }), { name: 'checkpointsDone', type: 'strings', list: true }, e('status', ['IN_PROGRESS', 'COMPLETED', 'MISSED'], { default: 'IN_PROGRESS', list: true, filter: true }), t('notes')] },
  { name: 'incidents', model: 'incident', module: 'incidents', feature: 'INCIDENTS', title: ['reference'], search: ['reference', 'description'], remove: false, sort: { field: 'occurredAt', dir: 'desc' },
    fields: [s('reference', { list: true, readOnly: true }), r('siteId', 'sites', { required: true, list: true, filter: true }), r('postId', 'posts', { relation: '' }), dtt('occurredAt', { required: true, list: true }),
      e('category', ['INTRUSION', 'THEFT', 'FIRE', 'MEDICAL', 'DAMAGE', 'OTHER'], { required: true, list: true, filter: true }), e('severity', ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], { default: 'LOW', list: true, filter: true }),
      t('description', { required: true, list: true }), t('actionsTaken'), e('status', ['OPEN', 'INVESTIGATING', 'CLOSED'], { default: 'OPEN', list: true, filter: true }), s('reportedBy', { readOnly: true, list: true })] },
];

export const RESOURCE_MAP = new Map(RESOURCES.map((x) => [x.name, x]));
