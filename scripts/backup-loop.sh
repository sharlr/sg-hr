#!/bin/sh
# Automated backups of the S3 control DB and every tenant DB (pg_dump custom format) with retention.
set -u
mkdir -p /backups
while true; do
  /bin/sh /scripts/backup-now.sh || echo "[backup] run failed"
  find /backups -name '*.dump' -mtime +"${BACKUP_RETENTION_DAYS:-14}" -delete 2>/dev/null
  sleep "${BACKUP_INTERVAL_SECONDS:-86400}"
done
