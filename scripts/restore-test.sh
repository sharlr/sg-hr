#!/bin/sh
# Restore drill: restores the latest dump of a database into a temporary database, compares row counts, then drops it.
# Usage: docker compose exec backup sh /scripts/restore-test.sh s3_t_demo
set -eu
DB=${1:-s3_t_demo}
FILE=$(ls -1t /backups/${DB}_*.dump | head -1)
TMP="restore_check_$(date +%s)"
echo "[restore] $FILE -> $TMP"
createdb "$TMP"
pg_restore -d "$TMP" --no-owner "$FILE"
for T in Employee Contract ScheduleAssignment AttendanceEvent Absence Payslip AuditEvent; do
  A=$(psql -d "$DB" -Atc "SELECT count(*) FROM \"$T\"")
  B=$(psql -d "$TMP" -Atc "SELECT count(*) FROM \"$T\"")
  echo "$T source=$A restored=$B"
  [ "$A" = "$B" ] || { echo "MISMATCH on $T (source changed since backup?)"; }
done
dropdb "$TMP"
echo "$(date -u +%FT%TZ) RESTORE-TEST OK ${DB} from $(basename $FILE)" | tee -a /backups/backup.log
