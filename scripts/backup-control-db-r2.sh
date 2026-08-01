#!/bin/bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$SCRIPT_DIR/db-common.sh"
umask 077

require_command aws
require_command gzip
require_command node
require_command psql
require_command zgrep

PG_DUMP_BIN=$(resolve_pg_command pg_dump)
PSQL_BIN=$(resolve_pg_command psql)
CONTROL_DATABASE_URL=${CONTROL_DATABASE_URL:-$(get_env_value CONTROL_DATABASE_URL)}
R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-$(get_env_value R2_ACCOUNT_ID)}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-$(get_env_value R2_ACCESS_KEY_ID)}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-$(get_env_value R2_SECRET_ACCESS_KEY)}
R2_BUCKET=${R2_BUCKET:-$(get_env_value R2_BUCKET)}
R2_BUCKET=${R2_BUCKET:-payroll-db-backups}
R2_REGION=${R2_REGION:-$(get_env_value R2_REGION)}
R2_REGION=${R2_REGION:-auto}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-$(get_env_value R2_ENDPOINT_URL)}
R2_BACKUP_ENCRYPTION_KEY=${R2_BACKUP_ENCRYPTION_KEY:-$(get_env_value R2_BACKUP_ENCRYPTION_KEY)}

if [ -z "$CONTROL_DATABASE_URL" ]; then echo "CONTROL_DATABASE_URL is required"; exit 1; fi
if [ -z "$R2_ACCOUNT_ID" ] || [ -z "$R2_ACCESS_KEY_ID" ] || [ -z "$R2_SECRET_ACCESS_KEY" ]; then
  echo "R2 credentials are required"; exit 1
fi
if [ "${#R2_BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
  echo "R2_BACKUP_ENCRYPTION_KEY must contain at least 32 characters"; exit 1
fi

export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID
export AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=$R2_REGION
export R2_BACKUP_ENCRYPTION_KEY
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-"https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"}
assert_r2_configuration "$R2_ACCOUNT_ID" "$R2_ENDPOINT_URL"
assert_pg_dump_compatible "$CONTROL_DATABASE_URL" "$PG_DUMP_BIN" "$PSQL_BIN"

TIMESTAMP=$(date +"%Y-%m-%d_%H-%M-%S")
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/payroll-control-backup.XXXXXX")
PLAIN_FILE="$TEMP_DIR/platform_control_${TIMESTAMP}.sql.gz"
ENCRYPTED_FILE="${PLAIN_FILE}.enc"
OBJECT_KEY="platform-control/daily/platform_control_${TIMESTAMP}.sql.gz.enc"
trap 'rm -rf "$TEMP_DIR"' EXIT

"$PG_DUMP_BIN" --format=plain --clean --if-exists --schema=public \
  --no-owner --no-privileges "$CONTROL_DATABASE_URL" | gzip -9 > "$PLAIN_FILE"
gzip -t "$PLAIN_FILE"
for table_name in platform_companies platform_users platform_company_admins \
  platform_auth_sessions platform_password_reset_tokens \
  platform_support_sessions platform_audit_logs platform_subscriptions \
  tenant_schema_versions tenant_health_checks backup_verifications; do
  if ! zgrep -Fq "CREATE TABLE public.$table_name" "$PLAIN_FILE"; then
    echo "Control backup failed: missing table $table_name"; exit 1
  fi
done

node "$SCRIPT_DIR/backup-crypto.mjs" encrypt "$PLAIN_FILE" "$ENCRYPTED_FILE"
write_sha256 "$ENCRYPTED_FILE"
aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp "$ENCRYPTED_FILE" \
  "s3://$R2_BUCKET/$OBJECT_KEY" --only-show-errors
aws --endpoint-url "$R2_ENDPOINT_URL" s3 cp "${ENCRYPTED_FILE}.sha256" \
  "s3://$R2_BUCKET/${OBJECT_KEY}.sha256" --only-show-errors
aws --endpoint-url "$R2_ENDPOINT_URL" s3api head-object --bucket "$R2_BUCKET" \
  --key "$OBJECT_KEY" >/dev/null
echo "Encrypted platform control backup verified: s3://$R2_BUCKET/$OBJECT_KEY"
