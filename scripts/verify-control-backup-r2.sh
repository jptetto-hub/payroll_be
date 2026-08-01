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
R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-$(get_env_value R2_ACCOUNT_ID)}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-$(get_env_value R2_ACCESS_KEY_ID)}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-$(get_env_value R2_SECRET_ACCESS_KEY)}
R2_BUCKET=${R2_BUCKET:-$(get_env_value R2_BUCKET)}
R2_BUCKET=${R2_BUCKET:-payroll-db-backups}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-$(get_env_value R2_ENDPOINT_URL)}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-"https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"}
R2_BACKUP_ENCRYPTION_KEY=${R2_BACKUP_ENCRYPTION_KEY:-$(get_env_value R2_BACKUP_ENCRYPTION_KEY)}

if [ -z "$R2_ACCOUNT_ID" ] || [ -z "$R2_ACCESS_KEY_ID" ] || [ -z "$R2_SECRET_ACCESS_KEY" ]; then
  echo "R2 credentials are required"
  exit 1
fi
if [ "${#R2_BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
  echo "R2_BACKUP_ENCRYPTION_KEY must contain at least 32 characters"
  exit 1
fi

export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID
export AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=${R2_REGION:-auto}
export R2_BACKUP_ENCRYPTION_KEY
assert_r2_configuration "$R2_ACCOUNT_ID" "$R2_ENDPOINT_URL"

OBJECT_KEY=${1:-}
if [ -z "$OBJECT_KEY" ]; then
  OBJECT_KEY=$(aws --endpoint-url "$R2_ENDPOINT_URL" s3api list-objects-v2 \
    --bucket "$R2_BUCKET" --prefix "platform-control/daily/" \
    --query 'reverse(sort_by(Contents,&LastModified))[0].Key' --output text)
fi
if [ -z "$OBJECT_KEY" ] || [ "$OBJECT_KEY" = "None" ] || \
  [[ "$OBJECT_KEY" != platform-control/daily/*.sql.gz.enc ]]; then
  echo "A valid encrypted platform-control backup was not found"
  exit 1
fi

DATABASE_OPERATION_URL=$(get_database_admin_url)
MAINTENANCE_URL=$(replace_database_in_url "$DATABASE_OPERATION_URL" postgres)
VERIFY_DATABASE="payroll_control_verify_$(date +%Y%m%d%H%M%S)_$$"
VERIFY_URL=$(replace_database_in_url "$DATABASE_OPERATION_URL" "$VERIFY_DATABASE")
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/payroll-control-restore-test.XXXXXX")
DOWNLOADED_FILE="$TEMP_DIR/control.download"
BACKUP_FILE="$TEMP_DIR/control.sql.gz"
CHECKSUM_FILE="$TEMP_DIR/control.sha256"
CREATED=false

cleanup() {
  if [ "$CREATED" = true ]; then
    "$DROPDB_BIN" --if-exists --force --maintenance-db="$MAINTENANCE_URL" \
      "$VERIFY_DATABASE" >/dev/null
  fi
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp \
  "s3://$R2_BUCKET/$OBJECT_KEY" "$DOWNLOADED_FILE" --only-show-errors
aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp \
  "s3://$R2_BUCKET/${OBJECT_KEY}.sha256" "$CHECKSUM_FILE" --only-show-errors
verify_sha256 "$CHECKSUM_FILE" "$DOWNLOADED_FILE"
node "$SCRIPT_DIR/backup-crypto.mjs" decrypt "$DOWNLOADED_FILE" "$BACKUP_FILE"
gzip -t "$BACKUP_FILE"

"$CREATEDB_BIN" --maintenance-db="$MAINTENANCE_URL" "$VERIFY_DATABASE"
CREATED=true
gzip -dc "$BACKUP_FILE" | sed \
  -e '/^DROP SCHEMA \(IF EXISTS \)\{0,1\}public;$/d' \
  -e '/^CREATE SCHEMA public;$/d' \
  -e '/^ALTER .* OWNER TO .*;$/d' | \
  "$PSQL_BIN" "$VERIFY_URL" --set ON_ERROR_STOP=on --single-transaction >/dev/null

"$PSQL_BIN" "$VERIFY_URL" --set ON_ERROR_STOP=on --command="
DO \$\$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'platform_companies','platform_users','platform_auth_sessions',
    'platform_password_reset_tokens',
    'platform_company_admins','platform_support_sessions','platform_audit_logs',
    'platform_subscriptions','tenant_schema_versions','tenant_health_checks',
    'backup_verifications'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'Control restore test failed: missing table %', table_name;
    END IF;
  END LOOP;
END
\$\$;
" >/dev/null

echo "Isolated control-database restore verification passed for $OBJECT_KEY"
