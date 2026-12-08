# Requirements traceability: client cahier des charges (sections A–I) mapped to the implementation

Legend for the Tests column:
- **T-INV** = `api/test/invariants.spec.ts`
- **T-SEC** = `api/test/security.e2e.spec.ts`
- **—** = no automated test yet (verified manually or still to be covered in UAT)

## A. Ten non-negotiable requirements

| # | Requirement | Screens | API / service | DB model / constraint | Tests |
|---|---|---|---|---|---|
| 1 | Unique employee repository | Employee files (4) | `EmployeesService` (matricule sequence, duplicate-identity guard, immutable matricule) | `Employee.matricule @unique` | T-INV "same employee number after transfer" |
| 2 | Planning independent of HR and payroll | Team scheduling (14) | `calculatePeriod` never reads the schedule; payroll gate is the contract only | — | T-INV "pays employees without any schedule" |
| 3 | Physical controls and replacements | Attendance control (15), Absences & replacements (16) | `AttendanceService.record/replace` | `AttendanceEvent`, `Replacement`, `Absence` (separate linked rows) | T-INV "replacement does not erase original absence" |
| 4 | Controller, HR and payroll responsibilities kept separate | Role-aware menu | `AuthGuard` + `@Perm`; CONTROLLER role has no `qualification.*` and no `salary.view`; sensitive fields are stripped server-side | `Role.permissions` | T-SEC "controller cannot qualify / see salary" |
| 5 | HR absence entry without planning | HR qualification (17), Absences (16) | `POST /absences/manual` | `Absence.dedupKey @unique` + overlap check | T-INV "manual absence without schedule, duplicates refused" |
| 6 | Bulk imports | Excel imports (25) | `ImportsService` (upload → mapping → validation → BullMQ apply → selective re-import) | `ImportJob`, `ImportRow`; file SHA-256 idempotency | T-INV "no overwrite of unrelated fields", "duplicate/nonexistent matricules", "idempotent variables" |
| 7 | Reliable, configurable calculations | Payroll configuration (23) | `payroll-engine.ts` with effective-dated parameters, rubrics and tax brackets | `PayrollParameter`, `PayrollRubric`, `TaxBracket` | T-INV payroll amounts (absence deduction, overtime 1.25×) |
| 8 | Consistent reporting populations | Reports (32), Dashboard (1) | `populationWhere()`: one shared rule | — | T-INV "same filters → same population" (4 paths) |
| 9 | Complete audit trail | Audit log (35) | `AuditService`, ACCESS_DENIED logging, login events | `AuditEvent` (append-only trigger), `LoginEvent` | T-INV "audit append-only"; T-SEC ACCESS_DENIED |
| 10 | UAT before any feature is operational | — | Process requirement (Phase 6) | — | **Not done. Requires client representatives.** |

## B. Planning

| Requirement | Where it is implemented |
|---|---|
| Staffing needs by client, site, post, day and time slot; needs by business period | `StaffingRequirement` (`weekdays`, time slot, `periodLabel`) and Staffing screen (13) |
| Comparison of required vs planned, unfilled posts, under- and over-staffing alerts | `GET /planning/coverage` and the "Couverture" tab |
| Individual and collective schedules; fixed, variable, rotating and staggered hours; teams; cycles; rest days; night shifts | `ShiftTemplate.kind`, `RotationCycle` (REST days), `Team`, `POST /planning/generate-cycle` |
| Public holidays | `PublicHoliday` (used by overtime classification and leave-day counting) |
| Copying a period; change history | `POST /planning/copy`; `ScheduleChange` written on every create, update, cancel, publish, swap or copy |
| Day, week and month views | Schedule screen (14) |
| Legal working-time limits; overlap and duplicate checks; approved leave and absences | `PlanningService.checkConstraints` + `WorkTimeRule`; DB exclusion constraint `shift_no_overlap` |
| Replacements and swaps | `ShiftSwap` + approval (original shift cancelled and kept; new shift created) |
| Publication and notifications | `POST /planning/publish` → notifications to employees; changes to published shifts notify employees |
| Planning independence | No foreign key from HR or payroll to planning. Payroll ignores schedules. |

## C. Physical attendance control

| Requirement | Where it is implemented |
|---|---|
| Arrival, departure, late arrival, observed absence, evacuation with end time, replacement presence | `AttendanceEvent.type` + Attendance screen actions |
| Multiple events per day | No uniqueness constraint per employee and day (T-INV) |
| Future time-clock integration | `ClockProvider` adapter boundary + `SIMULATED` provider (`POST /attendance/device/SIMULATED`) |
| Plan vs actual comparison | `compare()`: lateness, early departure, absence, evacuation, worked minutes, deviation |
| Absence or evacuation never alters the planned shift | Services never update `ScheduleAssignment`; DB trigger `SHIFT_HAS_FACTS` (T-INV) |
| Anomaly detection | `POST /attendance/anomalies/detect` covers: NO_CONTROL, INCOMPLETE_CLOCKING, EVACUATION_NO_END, REPLACEMENT_INCOMPLETE, DOUBLE_ASSIGNMENT, TIME_INCONSISTENCY, ABSENCE_NOT_QUALIFIED |
| Overtime: day, night, rest day and public holiday; replacement origin; performed / validated / payable / recoverable | `calculateOvertime()`, `Overtime` buckets, `treatment`, `validatedMinutes`; configurable rates `OT_*_RATE` |
| HR qualification workspace | Screen (17): absences, evacuations, replacements, overtime, corrections with superseding history (`HrQualification`, `supersededById`) |
| Payroll interface: only approved items; lineage; no duplicates | `transmitToPayroll()` uses idempotency keys `ABS:<id>` and `OT:<id>:<bucket>`; `sourceRef` keeps lineage (T-INV) |

## D. Recruitment
| Requirement | Where it is implemented |
|---|---|
| Candidate database, CV documents, multi-criteria search, classification, history | Candidates, documents (`ownerType=CANDIDATE`), search over occupation, skills and experience |
| Workflow: preselection → interview invitation → notes → evaluation → approval; rejected and pending tracking; owner, timestamps, audit | `TRANSITIONS` state machine, `ApplicationEvent` history, `Interview` with invitations |
| Conversion to an employee without re-keying | `POST /recruitment/applications/:id/convert` creates employee, contract, onboarding tasks and notifications to HR, planning and payroll, in one transaction |

## E. HR management
Covered by:
- Employee profile tabs: identity, contacts, employment, contracts, assignment, attendance, absences, leave, training, skills, documents, history, payroll.
- Sensitive fields restricted by role (`employees.sensitive`, `salary.view`).
- Contracts: types, PDF printing, amendments, renewals, probation and expiry alerts, termination.
- HR administration: certificates as PDF, disciplinary records, history.
- Leave: accrual, carry-forward, requests, approval, transmission to payroll.
- Training: needs, plan, sessions, attendance, certifications with expiry.
- Careers and skills: competencies, reviews, search.
- Departures: indemnity calculated from validated parameters, final settlement, access deactivation, archiving, history preserved.

## F. Payroll
Covered by:
- Effective-dated configuration.
- Rubrics with configurable calculation, tax and social treatment, sign, source, approval requirement and accounting code.
- Imports.
- Calculation:
  - prorated against the contract;
  - reads approved variables only;
  - CNSS ceiling;
  - progressive ITS;
  - net pay.
- Controls:
  - previous-month variation;
  - duplicates;
  - no contract;
  - terminated employees included;
  - active employees missing;
  - unusual or negative amounts;
  - headcount reconciliation;
  - unvalidated legal parameters.
- Approval workflow with configurable steps; critical anomalies block approval.
- Lock (triggers) and audited reopen.
- Payslip PDFs.
- Bank CSV file.
- CNSS and ITS declarations.
- Payroll journal in Excel.

## G. Reporting
Covered by:
- Dashboards: HR, operations, recruitment and training indicators.
- Drill-down to records.
- Multi-criteria and historical extracts in Excel and PDF.
- Custom report builder with saved templates.
- Documented population rule, plus a consistency-check screen.

## H. Shared platform
Covered by:
- Permissions by module, action, company, establishment, department and confidentiality.
- Audit events with before and after values.
- Login history.
- Brute-force throttling.
- bcrypt password hashes.
- httpOnly session cookie.
- Daily backups and a restore drill script.
- Health checks.
- Structured error envelope.
- BullMQ with bounded retries.

## I. 36 screen families
Every family is reachable from the left navigation, filtered by role and feature flag. Routes are under `web/src/app/(app)/`:
- dashboard
- hr/overview
- recruitment
- hr/employees, plus `[id]` and `new`
- hr/contracts
- hr/admin
- hr/training
- hr/careers
- hr/departures
- clients
- sites
- posts
- planning/staffing
- planning/schedule
- attendance
- attendance/absences
- hr/qualification
- attendance/overtime
- hr/leave
- gps
- patrols
- incidents
- payroll/config
- payroll/variables
- imports
- payroll/calculation
- payroll/anomalies
- payroll/closing
- payroll/payslips
- payroll/transfers
- payroll/declarations
- reports
- documents
- admin/users
- admin/audit
- admin/settings
