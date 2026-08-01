#!/bin/bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$SCRIPT_DIR/db-common.sh"
umask 077

require_command aws
require_command gzip
require_command node
require_command psql
require_command sed

CREATEDB_BIN=$(resolve_pg_command createdb)
DROPDB_BIN=$(resolve_pg_command dropdb)
PSQL_BIN=$(resolve_pg_command psql)
OBJECT_KEY=${1:-}
R2_TENANT_SLUG=${R2_TENANT_SLUG:-$(get_env_value TENANT_SLUG)}
if [ -z "$OBJECT_KEY" ] || [[ "$OBJECT_KEY" != "companies/${R2_TENANT_SLUG}/"* ]]; then
  echo "Usage: R2_TENANT_SLUG=company npm run db:verify:r2 -- companies/company/daily/file.sql.gz.enc"
  exit 1
fi

R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-$(get_env_value R2_ACCOUNT_ID)}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-$(get_env_value R2_ACCESS_KEY_ID)}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-$(get_env_value R2_SECRET_ACCESS_KEY)}
R2_BUCKET=${R2_BUCKET:-$(get_env_value R2_BUCKET)}
R2_BUCKET=${R2_BUCKET:-payroll-db-backups}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-$(get_env_value R2_ENDPOINT_URL)}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-"https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"}
R2_BACKUP_ENCRYPTION_KEY=${R2_BACKUP_ENCRYPTION_KEY:-$(get_env_value R2_BACKUP_ENCRYPTION_KEY)}
export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=${R2_REGION:-auto} R2_BACKUP_ENCRYPTION_KEY

DATABASE_OPERATION_URL=$(get_database_admin_url)
MAINTENANCE_URL=$(replace_database_in_url "$DATABASE_OPERATION_URL" postgres)
VERIFY_DATABASE="payroll_restore_verify_$(date +%Y%m%d%H%M%S)_$$"
VERIFY_URL=$(replace_database_in_url "$DATABASE_OPERATION_URL" "$VERIFY_DATABASE")
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/payroll-restore-test.XXXXXX")
DOWNLOADED_FILE="$TEMP_DIR/backup.download"
BACKUP_FILE="$TEMP_DIR/backup.sql.gz"
CHECKSUM_FILE="$TEMP_DIR/backup.sha256"
CREATED=false
cleanup() {
  if [ "$CREATED" = true ]; then "$DROPDB_BIN" --if-exists --force --maintenance-db="$MAINTENANCE_URL" "$VERIFY_DATABASE" >/dev/null; fi
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp "s3://$R2_BUCKET/$OBJECT_KEY" "$DOWNLOADED_FILE" --only-show-errors
aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp "s3://$R2_BUCKET/${OBJECT_KEY}.sha256" "$CHECKSUM_FILE" --only-show-errors
verify_sha256 "$CHECKSUM_FILE" "$DOWNLOADED_FILE"
if [[ "$OBJECT_KEY" == *.enc ]]; then
  node "$SCRIPT_DIR/backup-crypto.mjs" decrypt "$DOWNLOADED_FILE" "$BACKUP_FILE"
else
  mv "$DOWNLOADED_FILE" "$BACKUP_FILE"
fi
gzip -t "$BACKUP_FILE"

"$CREATEDB_BIN" --maintenance-db="$MAINTENANCE_URL" "$VERIFY_DATABASE"
CREATED=true
gzip -dc "$BACKUP_FILE" | sed \
  -e '/^DROP SCHEMA \(IF EXISTS \)\{0,1\}public;$/d' \
  -e '/^CREATE SCHEMA public;$/d' \
  -e '/^ALTER .* OWNER TO .*;$/d' | \
  "$PSQL_BIN" "$VERIFY_URL" --set ON_ERROR_STOP=on --single-transaction >/dev/null

"$PSQL_BIN" "$VERIFY_URL" --set ON_ERROR_STOP=on --tuples-only --no-align --command="
DO \$\$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Employee','Attendance','Payroll','Payslip','AuditLog','SystemSetting',
    'Branch','WorkLocation','Shift','LeaveType','LeaveBalance','LeaveRequest',
    'LeavePayrollAllocation','StatutoryRuleVersion','PayAdjustment',
    'FullAndFinalSettlement','NotificationOutbox','_prisma_migrations'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'Restore test failed: missing table %', table_name;
    END IF;
  END LOOP;
END
\$\$;
SELECT 'employees=' || count(*) FROM \"Employee\";
SELECT 'migrations=' || count(*) FROM \"_prisma_migrations\";
"
echo "Isolated restore verification passed for $OBJECT_KEY"
