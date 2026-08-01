# Production Testing and Release Gate

Release only when every applicable mandatory gate below has evidence attached
to the release record. A build passing is necessary but is not proof of payroll
or statutory correctness.

## 1. Build, schema and architecture

```bash
cd backend
npm ci
npm run build
npm run test:saas-architecture
npx prisma validate
npm run tenant:migrate:all

cd ../frontend
npm ci
npm run build

cd ../admin-portal
npm ci
npm run build
```

- The control database and every active company report the expected schema.
- No default company, tenant vendor seed, payroll company editor, duplicate
  company switcher or legacy role-permission store remains.
- A queue payload without a valid tenant slug fails closed.

## 2. Tenant and authorization isolation

- A company credential works only with its own company slug.
- Deactivated, expired and subscription-blocked companies cannot log in.
- Company Admin has full tenant operations but cannot access backups, company
  activation, vendor identities or infrastructure secrets.
- `EMPLOYEE_USER` sees only self-service data.
- `EMPLOYEE_USER` attendance succeeds with `attendance.view_own` through
  `/api/attendance/my/range`; the same identity is denied `view_all` lists and
  cannot supply another employee ID.
- Branch, department and location managers cannot list, select, report on,
  calculate, pay, or export employees outside assigned scope.
- Changing a manager scope invalidates cached tenant reads immediately.
- Direct IDs, multi-select IDs, CSV/PDF exports and background jobs enforce the
  same boundary.

## 3. Vendor access

- Vendor Super Admin exists only in `payroll_control` and MFA is mandatory.
- Vendor company access begins in the Admin Portal with a reason/ticket and a
  short expiry; direct tenant password login is rejected.
- The payroll UI visibly identifies the support session and expiry.
- Assignment removal, company deactivation, vendor deactivation or session
  revocation takes effect on the next request.
- Vendor access, restores and permission changes produce hash-chained audit
  entries using an external actor, not a shadow employee.

## 4. Payroll correctness

Test weekly and monthly employees for joining/exiting proration, salary history
changes, OT segments across midnight in the organization timezone, late
deduction allocation, advances, arrears/adjustments, off-cycle processing,
recalculation, cancellation and payroll locks.

For every case, reconcile salary preview, generated payroll, payslip, ledger,
bank batch and reports to the same expected values. Include concurrency tests
where attendance, advances or adjustments change between preview and generate.

## 5. Attendance and workforce

- Leave accrual, carry-forward, balance exhaustion, LOP and comp-off scenarios
  match the approved policy.
- Holidays, shift effective dates, weekly off, breaks and night shifts calculate
  in the company timezone.
- Missed-punch regularization and attendance approvals respect payroll locks.
- Biometric mode remains hidden unless signed ingestion, replay protection,
  reconciliation and device acceptance tests pass.
- Reconciliation dry-run/apply produces the same result in the organization
  timezone, handles cross-midnight shifts and refuses payroll-locked or manual
  attendance conflicts.

## 6. Indian statutory release gate

A qualified Indian payroll/tax professional must review each versioned EPF,
ESI, PT, LWF, TDS and statutory-bonus rule, effective date, ceiling, rounding,
eligibility and sample result. Maker and checker must be different identities.

Form 16, Form 24Q and challan outputs remain `REVIEW_REQUIRED` until validated
against the current government utility and accepted in filing tests. Never
describe review data as a filed return.

Record passed `QUALIFIED_REVIEW` and `GOVERNMENT_UTILITY_ACCEPTANCE` evidence
from the last 180 days before marking statutory filing Ready. Validate artifact
schema version, required employee/company identifiers, checksum,
maker/checker separation and the external filing acknowledgement/reference.

## 7. Enterprise payroll workflows

- Employees can read/write only their own tax declarations, investment proof,
  benefit elections and approval requests; reviewers remain organization-
  scoped.
- Proof upload accepts only PDF/PNG/JPEG/WebP with matching magic bytes, an
  8 MB limit, tenant-isolated path, SHA-256 verification and duplicate checks.
- Conditional approval tests cover amount and organization conditions,
  multiple levels, minimum approvals, per-level permission, due date,
  duplicate decisions, no self-approval and rejection finalization.
- Contractor payments and benefit elections cannot bypass a matching active
  workflow through a direct review endpoint.
- Direct bank submission accepts only an approved batch and records an
  idempotent provider result.

## 8. Provider acceptance

- Bank: pass `PROVIDER_FORMAT_ACCEPTANCE`, `IDEMPOTENCY` and
  `PAYMENT_RECONCILIATION` in the last 180 days.
- Books/Expense/People/Analytics: pass `SANDBOX_SYNC`, `IDEMPOTENCY` and
  `DATA_RECONCILIATION`; verify tenant mapping and pagination/rate-limit retry.
- WhatsApp: pass `TEMPLATE_APPROVAL`, `CONSENT_FLOW` and `DELIVERY_WEBHOOK`;
  verify expiring document access and no plaintext credential exposure.
- Production rejects a provider endpoint outside `INTEGRATION_ALLOWED_HOSTS`.
- Failure, timeout and retry responses do not duplicate a payment, sync or
  document delivery.

## 9. Security

- MFA, reset-token expiry/single use, lockout, cookie security, idle timeout,
  session/device revocation and permission DENY precedence pass.
- Production errors omit Prisma paths, stacks, SQL and secrets.
- Rate limits cover tenant login, platform login, MFA, password reset, backup
  restore and support-session creation.
- Dependency, SAST, secret and container scans have no unaccepted critical or
  high finding.

## 10. Backup, recovery and availability

- Company and control backups are encrypted with separate managed keys,
  checksummed and stored under isolated prefixes.
- The latest backup is automatically restored into an isolated temporary
  database and validated.
- Daily, weekly and monthly retention matches policy.
- PostgreSQL streaming replication lag is monitored.
- A documented failover and WAL/PITR exercise records achieved maximum data
  loss and recovery time. A replica is not accepted as a backup.

## 11. Employee PWA

- The install prompt and app shell work over HTTPS on supported browsers.
- The service worker never stores `/api/` responses, proof files, payslips,
  payroll exports or authorization/session data.
- Online login, session revocation and tenant deactivation take effect exactly
  as in the normal web application. Offline payroll data is not supported.

## 12. Operations

- Per-company health shows database, migration, worker heartbeat, restore
  verification and replication state.
- Failed notification and payroll jobs retry with bounded attempts and alert on
  exhaustion.
- Subscription trial, limit, expiry warning, expiry blocking and reactivation
  paths pass.
- Load tests stay below agreed latency/error thresholds at target company and
  employee counts.

## Release decision

Record each gate as `PASS`, `NOT APPLICABLE`, or `BLOCKED`, with evidence and an
owner. Any failed tenant isolation, payroll accuracy, authorization, backup
restore, migration or enabled statutory gate blocks production release.
