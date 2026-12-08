# Operations: deployment, backup and restore, rollback, Nginx (manual step)

## Isolation guarantees (local Docker Desktop and future VPS)
- **Compose project:** `s3-gestion`.
- **Network:** `s3_gestion_net`.
- **Volumes:** `s3_gestion_pgdata`, `s3_gestion_redis`, `s3_gestion_files`, `s3_gestion_backups`.
- **Dedicated resources:** the stack runs its own PostgreSQL (with PostGIS) and its own Redis, with credentials from `.env`. No resource is shared with ERPNext, WordPress, BMS or any other stack.
- **Published ports:** only these two, both bound to localhost:
  - `127.0.0.1:19008` (web);
  - `127.0.0.1:4300` (API and Swagger).
  PostgreSQL and Redis are not published.
- **Port check:** before binding, verify that the ports are free (`netstat -ano | findstr :19008`). To change them, edit `docker-compose.yml`.

## Start, stop, upgrade
```bash
docker compose up -d --build        # build + start (migrations for control DB and every tenant run at API start)
docker compose ps
docker compose logs -f api worker
docker compose stop                 # stops ONLY s3-gestion containers
```

## Tenants
- Each tenant has its own database, `s3_t_<code>`. The registry is in `s3_control.Tenant`.
- **Create a tenant:** `POST /api/platform/tenants` with the header `x-platform-token`. See the README.
- **Migrations:** to add one, edit `api/prisma/tenant/schema.prisma` and create a new folder `api/prisma/tenant/migrations/000N_name/migration.sql`. Generate it with `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --script`. The next API start applies it to every active tenant.

## Backups
- **Schedule:** the `backup` service runs `pg_dump -Fc` for `s3_control` and every `s3_t_*` database every 24 h.
- **Retention:** 14 days, in volume `s3_gestion_backups`.
- **Log:** `/backups/backup.log`.
- **Immediate backup:** `docker compose exec backup sh /scripts/backup-now.sh`
- **Restore drill:** `docker compose exec backup sh /scripts/restore-test.sh s3_t_demo`. It restores the latest dump into a temporary database, compares row counts of the key tables, and drops the temporary database.
- **Full restore of a tenant** (destructive; get approval first):
  ```bash
  docker compose stop api worker
  docker compose exec backup sh -c 'dropdb s3_t_demo && createdb s3_t_demo && pg_restore -d s3_t_demo --no-owner /backups/s3_t_demo_<TS>.dump'
  docker compose start api worker
  ```
- **Off-site copy:** copy the volume content to off-site storage, for example `docker run --rm -v s3_gestion_backups:/b -v %CD%:/out alpine tar czf /out/s3-backups.tgz -C /b .`

## Rollback
1. **Application:** re-tag the previous images (`s3-gestion-api:<prev>`, `s3-gestion-web:<prev>`) and run `docker compose up -d`.
2. **Schema:** migrations are forward-only. Restore the pre-deployment dump if a migration must be undone (see above).

## Health and monitoring
- **Health endpoint:** `GET /api/health` checks the control DB and Redis. The Docker healthcheck uses it.
- **Logging:** structured Nest logs on stdout. PostgreSQL logs statements slower than 2 s (`log_min_duration_statement=2000`).
- **Background jobs:** BullMQ queues `s3:payroll` and `s3:imports` with 3 attempts and exponential backoff. Failures are visible in the payroll run status and in the import job status.

## Nginx / TLS (manual, separate step; not performed automatically)
Example vhost, to be added only after explicit approval:
```nginx
server {
  server_name s3.example.dj;
  location / { proxy_pass http://127.0.0.1:19008; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; client_max_body_size 20m; }
  # TLS via the existing certificate tooling; do not modify other vhosts.
}
```
The session cookie is marked `Secure` automatically when `X-Forwarded-Proto: https` is present.
