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

R2_ACCOUNT_ID=${R2_ACCOUNT_ID:-$(get_env_value R2_ACCOUNT_ID)}
R2_ACCESS_KEY_ID=${R2_ACCESS_KEY_ID:-$(get_env_value R2_ACCESS_KEY_ID)}
R2_SECRET_ACCESS_KEY=${R2_SECRET_ACCESS_KEY:-$(get_env_value R2_SECRET_ACCESS_KEY)}
R2_BUCKET=${R2_BUCKET:-$(get_env_value R2_BUCKET)}
R2_BUCKET=${R2_BUCKET:-payroll-db-backups}
R2_REGION=${R2_REGION:-$(get_env_value R2_REGION)}
R2_REGION=${R2_REGION:-auto}
R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-$(get_env_value R2_ENDPOINT_URL)}
R2_WEEKLY_BACKUP_DAY=${R2_WEEKLY_BACKUP_DAY:-$(get_env_value R2_WEEKLY_BACKUP_DAY)}
R2_WEEKLY_BACKUP_DAY=${R2_WEEKLY_BACKUP_DAY:-7}
R2_MONTHLY_BACKUP_DAY=${R2_MONTHLY_BACKUP_DAY:-$(get_env_value R2_MONTHLY_BACKUP_DAY)}
R2_MONTHLY_BACKUP_DAY=${R2_MONTHLY_BACKUP_DAY:-01}
R2_BACKUP_MODE=${R2_BACKUP_MODE:-scheduled}
R2_TENANT_SLUG=${R2_TENANT_SLUG:-$(get_env_value TENANT_SLUG)}
R2_BACKUP_ENCRYPTION_KEY=${R2_BACKUP_ENCRYPTION_KEY:-$(get_env_value R2_BACKUP_ENCRYPTION_KEY)}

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

if [[ ! "${R2_TENANT_SLUG:-}" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "R2_TENANT_SLUG is required and must be a lowercase company slug"
  exit 1
fi

if [ "${#R2_BACKUP_ENCRYPTION_KEY}" -lt 32 ]; then
  echo "R2_BACKUP_ENCRYPTION_KEY is required and must contain at least 32 characters"
  exit 1
fi
export R2_BACKUP_ENCRYPTION_KEY

export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID
export AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=$R2_REGION

R2_ENDPOINT_URL=${R2_ENDPOINT_URL:-"https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"}
assert_r2_configuration "$R2_ACCOUNT_ID" "$R2_ENDPOINT_URL"
DATABASE_OPERATION_URL=$(get_database_admin_url)
DATABASE_TARGET=$(describe_database_target "$DATABASE_OPERATION_URL")
TIMESTAMP=$(date +"%Y-%m-%d_%H-%M-%S")
DAILY_BACKUP_DATE=$(date -d "yesterday" +"%Y-%m-%d" 2>/dev/null || date -v-1d +"%Y-%m-%d")
DAILY_BACKUP_TIME=$(date +"%H-%M-%S")
DAY_OF_WEEK=$(date +"%u")
DAY_OF_MONTH=$(date +"%d")
PREVIOUS_ISO_WEEK=$(node -e 'const d = new Date(); d.setDate(d.getDate() - 7); const copy = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = copy.getUTCDay() || 7; copy.setUTCDate(copy.getUTCDate() + 4 - day); const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1)); const week = Math.ceil((((copy.getTime() - yearStart.getTime()) / 86400000) + 1) / 7); console.log(`${copy.getUTCFullYear()}-${String(week).padStart(2, "0")}`);')
PREVIOUS_MONTH=$(node -e 'const d = new Date(); d.setMonth(d.getMonth() - 1, 1); console.log(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);')
TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/payroll-r2-backup.XXXXXX")
PLAIN_BACKUP_FILE="$TEMP_DIR/payroll_${TIMESTAMP}.sql.gz"
BACKUP_FILE="${PLAIN_BACKUP_FILE}.enc"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"
PERMISSION_CHECK_FILE="$TEMP_DIR/r2-permission-check.txt"
BACKUP_PREFIX="companies/${R2_TENANT_SLUG}"
PERMISSION_CHECK_KEY="${BACKUP_PREFIX}/.permission-check/upload-${TIMESTAMP}.txt"

cleanup() {
  rm -rf "$TEMP_DIR"
}

trap cleanup EXIT

upload_backup() {
  local object_key=$1

  echo "Uploading s3://$R2_BUCKET/$object_key..."
  aws \
    --endpoint-url "$R2_ENDPOINT_URL" \
    s3 cp \
    "$BACKUP_FILE" \
    "s3://$R2_BUCKET/$object_key" \
    --only-show-errors

  aws \
    --endpoint-url "$R2_ENDPOINT_URL" \
    s3 cp \
    "$CHECKSUM_FILE" \
    "s3://$R2_BUCKET/${object_key}.sha256" \
    --only-show-errors

  aws \
    --endpoint-url "$R2_ENDPOINT_URL" \
    s3api head-object \
    --bucket "$R2_BUCKET" \
    --key "$object_key" \
    >/dev/null

  echo "Verified R2 object: s3://$R2_BUCKET/$object_key"
}

assert_r2_upload_allowed() {
  printf "payroll R2 upload permission check\n" > "$PERMISSION_CHECK_FILE"

  if ! aws \
    --endpoint-url "$R2_ENDPOINT_URL" \
    s3 cp \
    "$PERMISSION_CHECK_FILE" \
    "s3://$R2_BUCKET/$PERMISSION_CHECK_KEY" \
    --only-show-errors; then
    echo "R2 upload permission check failed."
    echo "Create an R2 API token with Object Read & Write access for bucket: $R2_BUCKET"
    exit 1
  fi

  if ! aws \
    --endpoint-url "$R2_ENDPOINT_URL" \
    s3 rm \
    "s3://$R2_BUCKET/$PERMISSION_CHECK_KEY" \
    --only-show-errors; then
    echo "R2 permission check object could not be deleted: s3://$R2_BUCKET/$PERMISSION_CHECK_KEY"
    exit 1
  fi
}

assert_r2_upload_allowed
assert_pg_dump_compatible "$DATABASE_OPERATION_URL" "$PG_DUMP_BIN" "$PSQL_BIN"

echo "Creating compressed SQL backup from $DATABASE_TARGET..."
"$PG_DUMP_BIN" \
  --format=plain \
  --clean \
  --if-exists \
  --schema=public \
  --no-owner \
  --no-privileges \
  "$DATABASE_OPERATION_URL" |
  gzip -9 > "$PLAIN_BACKUP_FILE"

if [ ! -s "$PLAIN_BACKUP_FILE" ]; then
  echo "R2 backup failed: compressed SQL file is empty"
  exit 1
fi

gzip -t "$PLAIN_BACKUP_FILE"

for table_name in \
  AdvancePayment \
  AdvanceManualDeduction \
  AppUser \
  Attendance \
  AttendanceRequest \
  AuditLog \
  AuditLogArchive \
  DashboardSummary \
  Department \
  Designation \
  Employee \
  LedgerEntry \
  Payroll \
  PayrollCarryForward \
  Permission \
  Payslip \
  RoleDefinition \
  RolePermission \
  SalaryHistory \
  SchedulerRun \
  SchedulerRunItem \
  SystemSetting \
  UserPermissionAssignment \
  UserRoleAssignment \
  WorkHourSetting \
  WorkerHeartbeat \
  SalaryStructure \
  SalaryStructureComponent \
  Branch \
  WorkLocation \
  Shift \
  ShiftAssignment \
  Holiday \
  LeaveType \
  LeaveBalance \
  LeaveRequest \
  LeavePayrollAllocation \
  AttendancePunch \
  AttendanceRegularization \
  StatutoryRuleVersion \
  EmployeeStatutoryProfile \
  PayrollStatutoryLine \
  PayAdjustment \
  FullAndFinalSettlement \
  BankPaymentBatch \
  NotificationOutbox \
  _prisma_migrations
do
  if ! zgrep -Fq "CREATE TABLE public.\"$table_name\"" "$PLAIN_BACKUP_FILE" &&
    ! zgrep -Fq "CREATE TABLE public.$table_name" "$PLAIN_BACKUP_FILE"; then
    echo "R2 backup failed: required table is missing from SQL dump: $table_name"
    exit 1
  fi
done

node "$SCRIPT_DIR/backup-crypto.mjs" encrypt "$PLAIN_BACKUP_FILE" "$BACKUP_FILE"
write_sha256 "$BACKUP_FILE"
mv "${BACKUP_FILE}.sha256" "$CHECKSUM_FILE"
rm -f "$PLAIN_BACKUP_FILE"

if [ "$R2_BACKUP_MODE" = "daily" ] || [ "$R2_BACKUP_MODE" = "scheduled" ]; then
  upload_backup "${BACKUP_PREFIX}/daily/payroll_${DAILY_BACKUP_DATE}_${DAILY_BACKUP_TIME}.sql.gz.enc"
fi

if [ "$R2_BACKUP_MODE" = "full" ] || [ "$R2_BACKUP_MODE" = "scheduled" ]; then
  upload_backup "${BACKUP_PREFIX}/full/payroll_${DAILY_BACKUP_DATE}_${DAILY_BACKUP_TIME}.sql.gz.enc"
fi

if [ "$R2_BACKUP_MODE" = "weekly" ] ||
  { [ "$R2_BACKUP_MODE" = "scheduled" ] && [ "$DAY_OF_WEEK" = "$R2_WEEKLY_BACKUP_DAY" ]; }; then
  upload_backup "${BACKUP_PREFIX}/weekly/payroll_week_${PREVIOUS_ISO_WEEK}.sql.gz.enc"
fi

if [ "$R2_BACKUP_MODE" = "monthly" ] ||
  { [ "$R2_BACKUP_MODE" = "scheduled" ] && [ "$DAY_OF_MONTH" = "$R2_MONTHLY_BACKUP_DAY" ]; }; then
  upload_backup "${BACKUP_PREFIX}/monthly/payroll_${PREVIOUS_MONTH}.sql.gz.enc"
fi

echo "Cloudflare R2 backup completed."
