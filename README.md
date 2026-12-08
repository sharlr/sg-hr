# Super Gestion - HR

_Éditeur : **NEXUS RAJAN S.A.R.L**_

📘 **Guide de l'utilisateur (PDF, français) : [docs/guide/Guide_Utilisateur_Super_Gestion_HR.pdf](docs/guide/Guide_Utilisateur_Super_Gestion_HR.pdf)**

Multi-tenant ERP for HR, workforce planning, physical attendance control, payroll and reporting.
Default language French. English and Arabic (with RTL) are also supported. Timezone: Africa/Djibouti. Timestamps are stored in UTC.

> All data in the DEMO tenant is synthetic. It contains no real people, companies or salaries.

## Architecture

| Layer | Technology |
|---|---|
| Web | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, PWA manifest and service worker |
| API | NestJS 11 modular REST API, Zod DTO validation, Swagger at `/api/docs` |
| Data | PostgreSQL 17 + PostGIS 3.5, Prisma 6 |
| Jobs | Redis 7 + BullMQ, with a dedicated `worker` container |
| Deploy | Docker Compose project `s3-gestion` on an isolated network with its own volumes |

### Multi-tenancy: one database per tenant
- **Control database `s3_control`** holds only the tenant registry (`Tenant`, `TenantLog`).
- **Each tenant has its own PostgreSQL database**, named `s3_t_<code>` (for example `s3_t_demo`). It is built from `api/prisma/tenant/schema.prisma` and its migrations.
- **Provisioning** (`ProvisioningService`) runs these steps: `CREATE DATABASE`, then `prisma migrate deploy`, then baseline reference data, then optional demo data, then registration as ACTIVE.
- **On every API start**, pending migrations are applied to all tenants and the DEMO tenant is created if it does not exist. Both steps are idempotent.
- **Tenant identity** comes only from the signed JWT claim `tid`. Client-supplied headers are never trusted. Each tenant gets a cached Prisma client with a small connection limit, so 50+ tenants fit within PostgreSQL connection limits.
- **Background jobs** carry their tenant code, so the worker always opens the right database.

### Database-level invariants
These are enforced in `api/prisma/tenant/invariants.sql`, in addition to the service layer:
- unique employee number (`matricule`);
- no overlapping active contracts (exclusion constraint);
- no double assignment (overlapping shifts are refused);
- a shift that already has attendance facts cannot be re-timed or re-assigned;
- payroll data of a CLOSED period cannot be inserted, updated or deleted (triggers);
- the audit trail is append-only (trigger);
- absence deduplication key, payroll-variable idempotency key, and overtime dedup key;
- PostGIS geography columns, which support GPS geofencing.

## Run locally (Docker Desktop)

```bash
docker compose up -d --build          # postgres, redis, api, worker, web, backup
open http://127.0.0.1:19008           # web UI
open http://127.0.0.1:4300/api/docs   # Swagger
```

Secrets are in `.env`, which is generated locally and git-ignored. PostgreSQL and Redis are **not** published to the host.

## Production on a VPS

See [docs/deploy-vps.md](docs/deploy-vps.md) for Nginx, HTTPS, one login URL per organisation (`https://hr.nexusrajan.com/<tenant>`), and how to create organisations.

### DEMO accounts (tenant code `DEMO`, password from `.env` `DEMO_PASSWORD`, default `Demo@2026!`)
| Email | Role |
|---|---|
| admin@demo.s3 | SUPER_ADMIN |
| rh@demo.s3 | HR_MANAGER |
| gestion.rh@demo.s3 | HR_OFFICER |
| planning@demo.s3 | PLANNER |
| controleur@demo.s3 | CONTROLLER (facts only, no salary, no qualification) |
| paie@demo.s3 | PAYROLL_MANAGER |
| recrutement@demo.s3 | RECRUITER |
| manager@demo.s3 | MANAGER |
| audit@demo.s3 | AUDITOR (read-only + audit) |

### Create another tenant (its own database)
```bash
curl -X POST http://127.0.0.1:4300/api/platform/tenants \
  -H "x-platform-token: <PLATFORM_ADMIN_TOKEN from .env>" -H "content-type: application/json" \
  -d '{"code":"ACME","name":"ACME Sécurité","adminEmail":"admin@acme.dj","adminPassword":"ChangeMe#2026"}'
```

### Tests
```bash
docker compose --profile test run --rm api-test     # Jest: invariant + HTTP security tests on real PostgreSQL
```

### Backups
```bash
docker compose exec backup sh /scripts/backup-now.sh              # immediate dump of control + every tenant DB
docker compose exec backup sh /scripts/restore-test.sh s3_t_demo  # restore drill into a temporary DB + row-count check
```

See `docs/` for the environment report, the requirements traceability matrix, operations and rollback, and known deviations.
