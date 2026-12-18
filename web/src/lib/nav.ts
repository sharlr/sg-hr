import { BarChart3, Banknote, BriefcaseBusiness, Building2, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, Clock, FileBadge, FileCheck2, FileSpreadsheet, FileText, FolderOpen, GraduationCap, LayoutDashboard, LogOut, MapPin, Navigation, Receipt, Route, Scale, Settings, Shield, ShieldAlert, ShieldCheck, Siren, Sparkles, UserCheck, UserCog, UserMinus, UserPlus, Users, Wallet } from 'lucide-react';

export interface NavItem { href: string; key: string; perm: string; icon: React.ComponentType<{ className?: string }>; feature?: string }
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'nav.g.overview', items: [
    { href: '/dashboard', key: 'nav.dashboard', perm: 'dashboard.view', icon: LayoutDashboard },
    { href: '/reports', key: 'nav.reports', perm: 'reports.view', icon: BarChart3 },
  ] },
  { group: 'nav.g.hr', items: [
    { href: '/hr/overview', key: 'nav.hrOverview', perm: 'employees.view', icon: Sparkles },
    { href: '/recruitment', key: 'nav.recruitment', perm: 'recruitment.view', icon: UserPlus },
    { href: '/hr/employees', key: 'nav.employees', perm: 'employees.view', icon: Users },
    { href: '/hr/contracts', key: 'nav.contracts', perm: 'contracts.view', icon: FileBadge },
    { href: '/hr/admin', key: 'nav.hrAdmin', perm: 'hradmin.view', icon: BriefcaseBusiness },
    { href: '/hr/leave', key: 'nav.leave', perm: 'leave.view', icon: CalendarDays },
    { href: '/hr/training', key: 'nav.training', perm: 'training.view', icon: GraduationCap },
    { href: '/hr/careers', key: 'nav.careers', perm: 'careers.view', icon: Route },
    { href: '/hr/departures', key: 'nav.departures', perm: 'departures.view', icon: UserMinus },
  ] },
  { group: 'nav.g.ops', items: [
    { href: '/clients', key: 'nav.clients', perm: 'clients.view', icon: Building2 },
    { href: '/sites', key: 'nav.sites', perm: 'clients.view', icon: MapPin },
    { href: '/posts', key: 'nav.posts', perm: 'clients.view', icon: Shield },
    { href: '/planning/staffing', key: 'nav.staffing', perm: 'planning.view', icon: ClipboardList },
    { href: '/planning/schedule', key: 'nav.schedule', perm: 'planning.view', icon: CalendarClock },
  ] },
  { group: 'nav.g.control', items: [
    { href: '/attendance', key: 'nav.attendance', perm: 'attendance.view', icon: UserCheck },
    { href: '/attendance/absences', key: 'nav.absences', perm: 'qualification.view', icon: ClipboardCheck },
    { href: '/hr/qualification', key: 'nav.qualification', perm: 'qualification.view', icon: ShieldCheck },
    { href: '/attendance/overtime', key: 'nav.overtime', perm: 'overtime.view', icon: Clock },
  ] },
  { group: 'nav.g.field', items: [
    { href: '/gps', key: 'nav.gps', perm: 'gps.view', icon: Navigation, feature: 'GPS' },
    { href: '/patrols', key: 'nav.patrols', perm: 'patrols.view', icon: Route, feature: 'PATROLS' },
    { href: '/incidents', key: 'nav.incidents', perm: 'incidents.view', icon: Siren, feature: 'INCIDENTS' },
  ] },
  { group: 'nav.g.payroll', items: [
    { href: '/payroll/config', key: 'nav.payrollConfig', perm: 'payrollconfig.view', icon: Scale },
    { href: '/payroll/variables', key: 'nav.payrollVariables', perm: 'payroll.view', icon: Wallet },
    { href: '/payroll/loans', key: 'nav.loans', perm: 'payroll.view', icon: Banknote },
    { href: '/imports', key: 'nav.imports', perm: 'imports.view', icon: FileSpreadsheet },
    { href: '/payroll/calculation', key: 'nav.payrollCalc', perm: 'payroll.view', icon: Receipt },
    { href: '/payroll/anomalies', key: 'nav.payrollAnomalies', perm: 'payroll.view', icon: ShieldAlert },
    { href: '/payroll/closing', key: 'nav.closing', perm: 'payroll.view', icon: FileCheck2 },
    { href: '/payroll/payslips', key: 'nav.payslips', perm: 'payroll.view', icon: FileText },
    { href: '/payroll/transfers', key: 'nav.transfers', perm: 'payroll.view', icon: Banknote },
    { href: '/payroll/declarations', key: 'nav.declarations', perm: 'payroll.view', icon: FileBadge },
  ] },
  { group: 'nav.g.platform', items: [
    { href: '/documents', key: 'nav.documents', perm: 'documents.view', icon: FolderOpen },
    { href: '/admin/users', key: 'nav.users', perm: 'users.view', icon: UserCog },
    { href: '/admin/audit', key: 'nav.audit', perm: 'audit.view', icon: ShieldCheck },
    { href: '/admin/settings', key: 'nav.settings', perm: 'settings.view', icon: Settings },
    { href: '/admin/lists', key: 'nav.lists', perm: 'settings.view', icon: ClipboardList },
  ] },
];
export const LogoutIcon = LogOut;
