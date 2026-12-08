# Deviations, assumptions and open items (reported, not silently resolved)

| # | Topic | Decision / status |
|---|---|---|
| 1 | Phase order | The brief asked for Phase 0 only. The user explicitly asked for a complete build and a local run, and that was done. This is a local Docker Desktop deployment only; no VPS was touched. |
| 2 | Multi-tenancy | The S3 specification did not define tenancy. The user asked for one database per tenant: a control DB holds the registry, and there is one PostgreSQL database per tenant, all on the same PostgreSQL server. |
| 3 | shadcn/ui | Equivalent accessible components were hand-written in Tailwind (`web/src/components/ui.tsx`). The shadcn CLI was not used. The visual design tokens follow the brief: navy #142B4A, teal #21866C, pale grey #EAF0F5, amber and red. |
| 4 | Djibouti payroll rules | CNSS rates, ceiling, ITS brackets, overtime premiums and the indemnity rule are **placeholders** marked `validated=false`. Each calculation raises an `UNVALIDATED_RULES` anomaly until a qualified local specialist validates them. |
| 5 | "Valid contract covering the period" | Interpreted as follows: a non-draft contract that overlaps the period, with salary prorated to the covered days (30-day convention). An employee with no overlapping contract is blocked and listed as `NO_VALID_CONTRACT`. **Client confirmation required.** |
| 6 | Anomaly "absences recorded without changing theoretical hours" | Implemented as `ABSENCE_NOT_QUALIFIED`: an observed absence still not qualified by HR after N days (setting). Until then the theoretical hours are unchanged and there is no payroll effect. **Client to confirm the intended meaning.** |
| 7 | Bank transfer / statutory declarations | Generic CSV and XLSX outputs only. The bank format and the CNSS/ITS official formats must be confirmed before production use. |
| 8 | Time clock / biometrics | An adapter boundary with a `SIMULATED` provider only. No real device compatibility is claimed. |
| 9 | GPS / patrols / incidents | These are product extensions, not cahier requirements. They are feature-flagged per tenant. GPS is consent-referenced and accepted only during an assigned shift (time-bounded). Location uses PostGIS geography and geofence distance. |
| 10 | Employee bulk import | Updates **existing** employees only (selective, non-overwriting). New hires go through the employee form or the recruitment conversion. A "create" import mode for the initial data migration is still open. |
| 11 | Multi-day absences crossing payroll periods | They are transmitted in the period containing their start date. Splitting by period is still open. |
| 12 | Overtime classification | Excess minutes are split between day and night in proportion to the night share of actual worked time. Rest-day and public-holiday excess is classified entirely as such. Rates are configurable. |
| 13 | Session storage | The JWT is kept in an httpOnly SameSite=Lax cookie through the Next.js same-origin proxy. The token cannot be reached from client JavaScript. Revoking a session server-side before expiry (8 h) is still open. Deactivating a user blocks them within 15 s (permission cache). |
| 14 | Encryption at rest | Not configured at the application level. This depends on host disk encryption. TLS is handled by the reverse proxy (manual Nginx step). |
| 15 | Load / performance tests | The demo runs with 320 employees and 55 clients. A 1,000+ employee load test is still open. Bulk jobs run in a separate worker container, which does not block the API. |
| 16 | UAT | **Not performed.** Phase 6 requires client representatives. No module is declared production-ready. |
