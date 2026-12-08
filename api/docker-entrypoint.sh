#!/bin/sh
set -e
if [ "${PROCESS_ROLE:-api}" = "api" ]; then
  echo "[s3] applying control-database migrations"
  ./node_modules/.bin/prisma migrate deploy --schema prisma/control/schema.prisma
fi
exec node dist/main.js
