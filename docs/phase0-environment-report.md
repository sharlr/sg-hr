# Phase 0: environment report (local Docker Desktop), 2026-12-08

## Scope conflict, stated explicitly
The brief's master prompt says "START NOW WITH PHASE 0 ONLY … do not start changing files or infrastructure until the report is approved". The user's own instruction was to build the complete multi-tenant app, create a DEMO tenant and run it on the local Docker Desktop. The user's instruction was followed.

This report covers the local Docker Desktop only. No VPS was touched, and no VPS access was available. For any VPS deployment, Phase 0 must be repeated on that VPS: Nginx, certificates, DNS, firewall and backups.

## Host
- **Docker:** Docker Desktop, server version 29.9.3; Compose 5.7.1.
- **Resources:** 4 CPUs and about 7.7 GiB of RAM allocated to Docker.
- **Workstation:** Windows 11 Pro. Host Node 26 was not used; all builds run in `node:22-bookworm-slim`.

## Existing workloads found (left untouched)
These containers were running before the work started: `ssh-cloud-manager-local-*` (web, api, redis, postgres); `sbg-*` (api, web, nginx, postgres); `constructionpro-*` (app, postgres); `tracker-*` (api, frontend, nginx, postgres-master, redis); `super-legal-gestion-*` (web, db, rappels, sauvegarde).

Networks found: `bms-local_edge`, `bms-local_internal`, `constructionpro_default`, `sbg_*`, `ssh-cloud-manager-local_*`, `super-legal-gestion_default`, `tracker_network`.

## Ports in use (host)
`3000`, `5173`, `5433`, `8000`, `8010`, `15439`, `16389`, `18080`, `18081`, `18082`, and Windows system ports.

**Chosen for Super Gestion - HR:** `127.0.0.1:19008` (web) and `127.0.0.1:4300` (API). Both were verified free before binding.

## Isolation plan (applied)
- Separate project name: `s3-gestion`.
- Separate network: `s3_gestion_net`.
- Separate named volumes: `s3_gestion_*`.
- Its own PostgreSQL with PostGIS, and its own Redis protected by a password.
- Secrets in a git-ignored `.env`.
- No published database or Redis port.
- Running containers were compared before and after the work, to show that no existing workload was stopped, recreated or modified.

## Risks and assumptions
- **Payroll rates:** Djibouti payroll rates (CNSS, ITS brackets, overtime premiums, indemnity rules) are placeholders, flagged `validated=false`. A local specialist must validate them before any real payroll.
- **Bank and statutory formats:** bank transfer and statutory declaration formats are generic CSV/XLSX until the bank or the authority confirms the official format.
- **Time clocks:** time-clock and biometric support is a simulated adapter only. A real device needs the manufacturer, model, SDK and sample data first.
- **Product extensions:** GPS, patrols and incidents are product extensions, not cahier requirements. They are feature-flagged per tenant.
- **Shared resources:** the database-per-tenant design runs on a single PostgreSQL server. Connection limits per tenant are 5, with `max_connections=300`.
