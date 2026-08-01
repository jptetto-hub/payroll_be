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
require_command zgrep

PSQL_BIN=$(resolve_pg_command psql)
PRISMA_BIN="$BACKEND_DIR/node_modules/.bin/prisma"
R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-$(get_env_value R2_ACCOUNT_ID)}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-$(get_env_value R2_ACCESS_KEY_ID)}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-$(get_env_value R2_SECRET_ACCESS_KEY)}
R2_BUCKET=${R2_BUCKET:-$(get_env_value R2_BUCKET)}
R2_BUCKET=${R2_BUCKET:-payroll-db-backups}
R2_REGION=${R2_REGION:-$(get_env_value R2_REGION)}
R2_REGION=${R2_REGION:-auto}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-$(get_env_value R2_ENDPOINT_URL)}
R2_TENANT_SLUG=${R2_TENANT_SLUG:-$(get_env_value TENANT_SLUG)}
R2_BACKUP_ENCRYPTION_KEY=${R2_BACKUP_ENCRYPTION_KEY:-$(get_env_value R2_BACKUP_ENCRYPTION_KEY)}

if [ -z "${1:-}" ]; then
  echo "Usage: CONFIRM_DB_RESTORE=RESTORE_DATABASE npm run db:restore:r2 -- companies/company-slug/daily/payroll_YYYY-MM-DD_HH-mm-ss.sql.gz"
  exit 1
fi

OBJECT_KEY=$1

if [[ ! "${R2_TENANT_SLUG:-}" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "R2_TENANT_SLUG is required and must be a lowercase company slug"
  exit 1
fi

if [[ "$OBJECT_KEY" != "companies/${R2_TENANT_SLUG}/"* ]]; then
  echo "R2 restore blocked: object key does not belong to tenant ${R2_TENANT_SLUG}"
  exit 1
fi

if [ "${CONFIRM_DB_RESTORE:-}" != "RESTORE_DATABASE" ]; then
  echo "R2 restore blocked: set CONFIRM_DB_RESTORE=RESTORE_DATABASE"
  exit 1
fi

if [ "$(is_production_environment)" = "true" ] &&
  [ "${ALLOW_PRODUCTION_DB_RESTORE:-}" != "true" ]; then
  echo "Production R2 restore blocked: set ALLOW_PRODUCTION_DB_RESTORE=true"
  exit 1
fi

if [ -z "${R2_ACCOUNT_ID:-}" ]; then
  echo "R2_ACCOUNT_ID is required"
  exit 1
fi

if [ -z "${R2_ACCESS_KEY_ID:-}" ]; then
  echo "R2_ACCESS_KEY_ID is required"
  exit 1
fi

if [ -z "${R2_SECRET_ACCESS_KEY:-}" ]; then
  echo "R2_SECRET_ACCESS_KEY is required"
  exit 1
fi

if [ ! -x "$PRISMA_BIN" ]; then
  echo "Prisma CLI is missing: $PRISMA_BIN"
  exit 1
fi

export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID
export AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=$R2_REGION

R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-"https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"}
assert_r2_configuration "$R2_ACCOUNT_ID" "$R2_ENDPOINT_URL"
DATABASE_OPERATION_URL=$(get_database_admin_url)
DATABASE_TARGET=$(describe_database_target "$DATABASE_OPERATION_URL")
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/payroll-r2-restore.XXXXXX")
DOWNLOADED_FILE="$TEMP_DIR/restore.download"
BACKUP_FILE="$TEMP_DIR/restore.sql.gz"
CHECKSUM_FILE="$TEMP_DIR/restore.sha256"

cleanup() {
  rm -rf "$TEMP_DIR"
}

trap cleanup EXIT

echo "Downloading s3://$R2_BUCKET/$OBJECT_KEY..."
aws \
  --endpoint-url "$R2_ENDPOINT_URL" \
  s3 cp \
  "s3://$R2_BUCKET/$OBJECT_KEY" \
  "$DOWNLOADED_FILE" \
  --only-show-errors

if aws --endpoint-url "$R2_ENDPOINT_URL" s3api head-object \
  --bucket "$R2_BUCKET" --key "${OBJECT_KEY}.sha256" >/dev/null 2>&1; then
  aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp \
    "s3://$R2_BUCKET/${OBJECT_KEY}.sha256" "$CHECKSUM_FILE" --only-show-errors
  verify_sha256 "$CHECKSUM_FILE" "$DOWNLOADED_FILE"
elif [[ "$OBJECT_KEY" == *.enc ]]; then
  echo "R2 restore blocked: encrypted backup checksum is missing"
  exit 1
else
  echo "Warning: legacy backup has no checksum sidecar"
fi

if [[ "$OBJECT_KEY" == *.enc ]]; then
  if [ "${#R2_BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
    echo "R2_BACKUP_ENCRYPTION_KEY is required to restore encrypted backups"
    exit 1
  fi
  export R2_BACKUP_ENCRYPTION_KEY
  node "$SCRIPT_DIR/backup-crypto.mjs" decrypt "$DOWNLOADED_FILE" "$BACKUP_FILE"
else
  echo "Warning: restoring a legacy unencrypted backup"
  mv "$DOWNLOADED_FILE" "$BACKUP_FILE"
fi

gzip -t "$BACKUP_FILE"

if ! zgrep -Fq 'CREATE TABLE public._prisma_migrations' "$BACKUP_FILE"; then
  echo "R2 restore blocked: backup does not contain the Prisma migration table"
  exit 1
fi

if [ "${SKIP_PRE_RESTORE_BACKUP:-}" != "true" ]; then
  echo "Creating a local safety backup before R2 restore..."
  bash "$SCRIPT_DIR/backup-db.sh"
else
  echo "Skipping pre-restore backup because SKIP_PRE_RESTORE_BACKUP=true"
fi

echo "Restoring s3://$R2_BUCKET/$OBJECT_KEY into $DATABASE_TARGET..."
{
  # A snapshot can predate the live schema. Remove all current application
  # tables and enums inside the same transaction before replaying the dump.
  # This preserves the public schema itself (including its Supabase grants)
  # while preventing newer foreign keys from blocking older DROP statements.
  printf '%s\n' \
    'DO $restore$' \
    'DECLARE' \
    '  object_name text;' \
    'BEGIN' \
    '  FOR object_name IN' \
    '    SELECT tablename' \
    '    FROM pg_catalog.pg_tables' \
    "    WHERE schemaname = 'public'" \
    '  LOOP' \
    "    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', object_name);" \
    '  END LOOP;' \
    'END' \
    '$restore$;' \
    'DO $restore$' \
    'DECLARE' \
    '  object_name text;' \
    'BEGIN' \
    '  FOR object_name IN' \
    '    SELECT type_name.typname' \
    '    FROM pg_catalog.pg_type AS type_name' \
    '    JOIN pg_catalog.pg_namespace AS type_schema' \
    '      ON type_schema.oid = type_name.typnamespace' \
    "    WHERE type_schema.nspname = 'public'" \
    "      AND type_name.typtype IN ('d', 'e')" \
    '      AND NOT EXISTS (' \
    '        SELECT 1' \
    '        FROM pg_catalog.pg_depend AS dependency' \
    '        WHERE dependency.classid = type_name.tableoid' \
    '          AND dependency.objid = type_name.oid' \
    "          AND dependency.deptype = 'e'" \
    '      )' \
    '  LOOP' \
    "    EXECUTE format('DROP TYPE IF EXISTS public.%I CASCADE', object_name);" \
    '  END LOOP;' \
    'END' \
    '$restore$;'

  gzip -dc "$BACKUP_FILE" |
    sed \
      -e '/^DROP SCHEMA \(IF EXISTS \)\{0,1\}public;$/d' \
      -e '/^CREATE SCHEMA public;$/d' \
      -e '/^ALTER .* OWNER TO .*;$/d'
} |
  "$PSQL_BIN" \
    "$DATABASE_OPERATION_URL" \
    --set ON_ERROR_STOP=on \
    --single-transaction

echo "Applying pending Prisma migrations..."
DATABASE_URL="$DATABASE_OPERATION_URL" "$PRISMA_BIN" migrate deploy

"$PSQL_BIN" \
  "$DATABASE_OPERATION_URL" \
  --set ON_ERROR_STOP=on \
  --command="
DO \$\$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Employee',
    'AdvancePayment',
    'Attendance',
    'Payroll',
    'Payslip',
    'AppUser',
    'RoleDefinition',
    'Permission'
  ]
  LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      RAISE EXCEPTION 'Restore verification failed: missing table public.%', table_name;
    END IF;
  END LOOP;
END
\$\$;
"

echo "R2 restore completed."
