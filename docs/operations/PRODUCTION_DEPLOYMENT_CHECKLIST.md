# Production Deployment Checklist

## Required services

- API: `npm run start`
- Tenant worker: `npm run worker`
- PostgreSQL primary plus a separately provisioned standby
- Redis with authentication and persistence
- Cloudflare R2 (or compatible S3 endpoint) for encrypted recovery points
- HTTPS reverse proxy, monitoring, alerting, and a notification webhook

Run the API and worker as separate processes. The worker discovers active
companies from the control database; every queue payload carries a tenant slug
and resolves that company again before execution.

## Required secrets and configuration

Set these in the deployment secret manager, never in a company-facing screen:

```dotenv
NODE_ENV=production
PORT=5000
CONTROL_DATABASE_URL="postgresql://USER:PASSWORD@PRIMARY:5432/payroll_control"
DATABASE_ADMIN_URL="postgresql://MIGRATION_USER:PASSWORD@PRIMARY:5432/postgres"
DATABASE_URL="postgresql://MIGRATION_USER:PASSWORD@PRIMARY:5432/postgres"
REDIS_URL="rediss://default:PASSWORD@REDIS:6379"
CORS_ORIGIN="https://payroll.example.com,https://vendor.example.com"
TRUST_PROXY_HOPS=1
JWT_SECRET="at-least-64-random-characters"
FIELD_ENCRYPTION_KEY="at-least-32-random-characters"
R2_BACKUP_ENCRYPTION_KEY="a-distinct-at-least-32-character-secret"
AUTH_COOKIE_NAME="payroll_session"
AUTH_IDLE_TIMEOUT_SECONDS=1800
BCRYPT_ROUNDS=12
APP_TIMEZONE=Asia/Kolkata
PLATFORM_APP_URL="https://payroll.example.com"
PLATFORM_ADMIN_PORTAL_URL="https://vendor.example.com"
NOTIFICATION_WEBHOOK_URL="https://notifications.example.com/payroll"
PLATFORM_NOTIFICATION_WEBHOOK_URL="https://notifications.example.com/vendor"
PLATFORM_ALERT_WEBHOOK_URL="https://notifications.example.com/operations"
REPLICATION_LAG_ALERT_SECONDS=60
NOTIFICATION_WEBHOOK_TOKEN="secret"
BILLING_WEBHOOK_SECRET="distinct-random-secret-at-least-32-characters"
INTEGRATION_WEBHOOK_MAX_SKEW_MS=300000
INTEGRATION_WEBHOOK_RATE_LIMIT_MAX=120
INTEGRATION_ALLOWED_HOSTS="exact.bank.host,exact.provider.host,graph.facebook.com"
INTEGRATION_REQUEST_TIMEOUT_MS=20000
DOCUMENT_STORAGE_DIR="/mnt/encrypted/payroll-documents"
EXPOSE_API_ERROR_STACKS=false
ENABLE_REDIS_CACHE=true
R2_AUTO_BACKUP_ENABLED=true
R2_CONTROL_BACKUP_ENABLED=true
R2_REMOTE_DELETE_ENABLED=false
R2_DAILY_RETENTION_DAYS=7
R2_WEEKLY_RETENTION_WEEKS=4
R2_MONTHLY_RETENTION_MONTHS=12
```

Also configure the R2 endpoint, bucket, access key and secret described in the
[backup runbook](../database/BACKUP_RESTORE_PLAN.md). Company database URLs,
R2 credentials and encryption keys must never be returned by an API.

## Release sequence

From `backend`:

```bash
npm ci
npm run build
npm run test:saas-architecture
npm run control:schema:ensure
npm run tenant:migrate:all
npm run tenant:migrate:status
```

Do **not** run `prisma migrate deploy` against `DATABASE_ADMIN_URL` or the
`postgres` maintenance database. The control schema is initialized and evolved
by the Admin Portal/backend control-plane initializer; it is not the tenant
Prisma schema. `tenant:migrate:all` resolves each registered company URL,
applies the Prisma migrations to that company database, and records its schema
status.
Do not serve new application code until every active company reports the
expected schema version.

Build the payroll frontend and Admin Portal with the production API URL, then
deploy API and worker. Verify both are running before enabling traffic.

## Mandatory release checks

- Vendor Super Admin signs in only to the Admin Portal and completes MFA.
- Company Admin completes MFA and cannot access backups, company activation,
  database URLs, or vendor accounts.
- Vendor entry into payroll uses a reasoned, expiring support session and the
  tenant UI displays its expiry.
- Cross-company login and cross-scope employee access are denied.
- Admin, employee, payroll lock, cancellation, maker-checker and approval
  workflows pass against a staging copy.
- Every active tenant migration succeeds; failed tenants remain unavailable to
  the new release until remediated.
- Queue jobs without a valid active tenant fail closed.
- Company and control backups are encrypted, checksummed and uploaded.
- `npm run db:verify:r2 -- <company-slug>` restores the latest company backup
  into an isolated temporary database and succeeds.
- A control-database recovery drill and PostgreSQL failover/PITR drill have
  documented achieved RPO/RTO.
- Alerts fire for migration failure, backup failure, restore verification
  failure, stale worker heartbeat, notification retries and replication lag.
- Current statutory rule versions have documented maker/checker approval and
  external Indian payroll/tax review before compliance is enabled.
- Form 16, Form 24Q and challan artifacts pass qualified review and current
  government-utility acceptance tests; evidence is recent and recorded.
- Investment-proof storage is persistent, encrypted, tenant-isolated and
  included in an approved backup/restore policy; checksum mismatch fails
  closed.
- Root vendor Super Admin records evidence for every capability release gate;
  biometric, billing, filing, bank, business-integration, WhatsApp and
  disaster-recovery capabilities remain blocked until their individual gate
  is Ready.
- Signed biometric and billing contract tests cover bad signatures, expired
  timestamps, event replay, provider retry, and unknown employees/companies.
- Biometric reconciliation covers organization timezone, cross-midnight
  shifts, unpaired punches, duplicate events, manual conflicts and payroll
  locks using dry-run before apply.
- Bank acceptance includes provider format/API, idempotency and payment
  reconciliation. Books/Expense/People/Analytics acceptance includes sandbox
  sync, idempotency and data reconciliation.
- WhatsApp acceptance includes an approved business template, recorded
  employee consent, delivery/failure webhook mapping and secure document URL
  expiry.
- Employee PWA is served only over HTTPS; its service worker never caches
  `/api/` responses or sensitive payroll documents.
- The Admin Portal accepts a read endpoint only after it reports PostgreSQL
  recovery mode and read-only transactions; database URLs remain write-only.
- Passed standby-failover and PITR drill records from the last 180 days exist
  before the disaster-recovery gate is marked Ready.

## Safe rollout

Start with one internal tenant, then a small pilot group. Monitor failed jobs,
database connections, request latency, backup verification and payroll totals.
Keep biometric ingestion and statutory filing output disabled until their
release gates in [implementation status](../saas/IMPLEMENTATION_STATUS.md) are
complete.
