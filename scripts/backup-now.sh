#!/bin/sh
# Dump s3_control + all s3_t_* tenant databases. Usage (from host):
#   docker compose exec backup sh /scripts/backup-now.sh
set -eu
TS=$(date -u +%Y%m%dT%H%M%SZ)
DBS=$(psql -d postgres -Atc "SELECT datname FROM pg_database WHERE datname = 's3_control' OR datname LIKE 's3\_t\_%' ESCAPE '\' ORDER BY 1")
for DB in $DBS; do
  pg_dump -d "$DB" -Fc -f "/backups/${DB}_${TS}.dump"
  echo "$(date -u +%FT%TZ) OK ${DB} $(stat -c %s /backups/${DB}_${TS}.dump) bytes" | tee -a /backups/backup.log
done
