/**
 * Permission catalogue: <module>.<action>.
 * Actions: view, create, update, validate, export, delete (= deactivate / soft delete).
 * Special: employees.sensitive (identity/family/bank), salary.view (remuneration & payroll amounts),
 * payroll.close, payroll.reopen, audit.view, users.manage.
 */
export const MODULES = [
  'dashboard', 'org', 'clients', 'employees', 'contracts', 'hradmin', 'recruitment', 'training', 'careers', 'departures',
  'planning', 'attendance', 'qualification', 'overtime', 'leave', 'payroll', 'payrollconfig', 'imports', 'reports',
  'documents', 'users', 'audit', 'settings', 'gps', 'patrols', 'incidents',
] as const;
export const ACTIONS = ['view', 'create', 'update', 'validate', 'export', 'delete'] as const;
export const SPECIAL = ['employees.sensitive', 'salary.view', 'payroll.close', 'payroll.reopen', 'users.manage'];

export const ALL_PERMISSIONS: string[] = [
  ...MODULES.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`)),
  ...SPECIAL,
];

const all = (m: string) => `${m}.*`;
const ro = (...ms: string[]) => ms.map((m) => `${m}.view`);

export const SYSTEM_ROLES: { code: string; name: string; description: string; permissions: string[] }[] = [
  { code: 'SUPER_ADMIN', name: 'Super administrateur', description: 'Full access to the tenant', permissions: ['*'] },
  {
    code: 'HR_MANAGER', name: 'Responsable RH', description: 'HR administration, qualification, leave, recruitment, departures',
    permissions: [
      'dashboard.view', ...['employees', 'contracts', 'hradmin', 'recruitment', 'training', 'careers', 'departures', 'qualification', 'overtime', 'leave', 'documents', 'reports', 'imports'].map(all),
      'employees.sensitive', 'salary.view', ...ro('org', 'clients', 'planning', 'attendance', 'payroll', 'audit'), 'org.create', 'org.update',
    ],
  },
  {
    code: 'HR_OFFICER', name: 'Gestionnaire RH', description: 'Day-to-day HR operations',
    permissions: [
      'dashboard.view', 'employees.view', 'employees.create', 'employees.update', 'employees.export', 'employees.sensitive',
      'contracts.view', 'contracts.create', 'contracts.update', 'hradmin.view', 'hradmin.create', 'hradmin.update',
      'qualification.view', 'qualification.create', 'qualification.validate', 'leave.view', 'leave.create', 'leave.validate', 'leave.update',
      'training.view', 'training.create', 'training.update', 'careers.view', 'careers.create', 'careers.update', 'documents.view', 'documents.create',
      'overtime.view', 'overtime.validate', ...ro('org', 'clients', 'planning', 'attendance', 'recruitment', 'departures', 'reports'),
    ],
  },
  {
    code: 'PLANNER', name: 'Planificateur', description: 'Clients, sites, posts, staffing needs and schedules',
    permissions: ['dashboard.view', all('planning'), all('clients'), 'employees.view', ...ro('org', 'attendance', 'leave', 'reports'), 'leave.update', 'leave.validate', 'patrols.view', 'patrols.create', 'patrols.update'],
  },
  {
    code: 'CONTROLLER', name: 'Contrôleur terrain', description: 'Records physical attendance facts only',
    permissions: ['dashboard.view', 'attendance.view', 'attendance.create', 'planning.view', 'clients.view', 'employees.view', 'incidents.view', 'incidents.create', 'patrols.view', 'patrols.create', 'gps.view'],
  },
  {
    code: 'PAYROLL_MANAGER', name: 'Responsable paie', description: 'Payroll configuration, calculation, approval and closing',
    permissions: [
      'dashboard.view', all('payroll'), all('payrollconfig'), all('imports'), 'salary.view', 'employees.view', 'employees.sensitive', 'employees.export',
      'contracts.view', 'overtime.view', 'qualification.view', 'leave.view', 'reports.view', 'reports.export', 'documents.view', 'audit.view',
    ],
  },
  { code: 'RECRUITER', name: 'Chargé de recrutement', description: 'Candidates and recruitment workflow', permissions: ['dashboard.view', all('recruitment'), 'employees.view', 'org.view', 'documents.view', 'documents.create'] },
  { code: 'MANAGER', name: 'Manager opérationnel', description: 'Consults teams, schedules and approves leave', permissions: ['dashboard.view', 'employees.view', 'planning.view', 'attendance.view', 'leave.view', 'leave.validate', 'reports.view', 'incidents.view'] },
  { code: 'AUDITOR', name: 'Auditeur', description: 'Read-only access including audit trail', permissions: [...MODULES.map((m) => `${m}.view`), 'audit.view', 'reports.export'] },
];
