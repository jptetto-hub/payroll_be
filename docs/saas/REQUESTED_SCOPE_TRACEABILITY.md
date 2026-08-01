# Requested SaaS Scope Traceability

This matrix maps the agreed keep, improve, remove, and avoid decisions to the
current codebase. **Implemented** means the application foundation is present
and builds. **Release-gated** means external infrastructure, provider
certification, or legal validation is still required before production use.

## Keep

| Decision | Status | Implementation |
| --- | --- | --- |
| Database per company | Implemented | The control database resolves an explicit tenant database for each authenticated request and queued job. There is no runtime default tenant. |
| Central Admin Portal | Implemented | Platform initialization, vendor accounts, company creation/profile/ownership, activation, validity, subscriptions, migrations, health and support entry live only in the Admin Portal. |
| Core payroll | Implemented | Payroll, attendance, timezone-aware overtime, advances, late deductions, salary calculation, approvals, locking and cancellation remain the tenant application core. |
| Salary structures and pay cycles | Implemented | Optional/required salary structures and weekly/monthly employees are company-configurable. |
| Documents and audit | Implemented | Company-branded payslips, salary/report PDFs, ledger and hash-chained actor-aware audit records remain available. |
| Company configuration | Implemented | Branding, logo, title, timezone and feature settings are tenant-specific. Sensitive platform settings are excluded. |
| Backups | Implemented foundation | Company-specific and control-database R2 backups use encryption, checksums, retention and automatic isolated restore verification. |
| Admin/vendor separation | Implemented | Vendor Super Admins exist only in the control database; Company Admins cannot manage backups, activation or vendor identities. |

## Improve

| Area | Status | Implementation or release gate |
| --- | --- | --- |
| Vendor access | Implemented | Root-controlled vendor users, mandatory MFA, revocable device sessions, password recovery, expiring reason/ticket-based support sessions and external audit actors. |
| Company authorization | Implemented | One role/action permission system, `USER` merged into `EMPLOYEE_USER`, and company/branch/department/location/self scopes enforced server-side. |
| Indian statutory payroll | Release-gated | Versioned maker-checker EPF, ESI, PT, LWF, TDS and statutory-bonus rules are implemented. A qualified payroll/tax review is required before enabling production formulas. |
| Compliance outputs | Release-gated | Review datasets exist, but Form 16, Form 24Q and challan files cannot be represented as filing-ready until validated against current government utilities. |
| IT declarations and investment proof | Implemented | Employees create declarations/items, upload validated PDF/image proof, submit for review and see only their own records. Reviewers receive scoped records; files use tenant-isolated paths and checksum verification. |
| Flexible benefit plans | Implemented foundation | Admin/Payroll defines plans/components; employees elect benefits; elections support submission, review, effective dates and optional conditional approval. Payroll formula acceptance remains a company policy responsibility. |
| Contractor payroll | Implemented foundation | Contractor master data, tax identity, payment periods, invoice/reference, gross/tax/net amounts, review state and conditional approval are available. Statutory/legal classification remains an external compliance responsibility. |
| Conditional approvals | Implemented | Serial multi-level workflows support entity type, amount, branch/department/location, salary type, category and requester-role conditions, minimum approvals, due dates, per-level permissions and no self-approval by default. |
| Payroll variations | Implemented foundation | Approved arrears, retro pay, reimbursements, claims, bonus, variable pay, recovery, off-cycle run types, joining/exiting proration and full-and-final salary payable are modeled and calculated. |
| Bank payments | Release-gated | Approved-payroll-only encrypted batches plus direct provider-adapter submission are implemented with idempotency/run history. Activation requires bank format/API acceptance and reconciliation evidence. |
| Books/Expense/People/Analytics integrations | Release-gated | Encrypted write-only connector configuration, scoped outbound payload, dry-run/preview, idempotent push and sync history are implemented. Provider-specific OAuth/contracts and sandbox acceptance are still required. |
| WhatsApp documents | Release-gated | Audited document-delivery requests and a provider adapter are implemented. Activation requires an approved WhatsApp business account/template, employee consent and delivery-webhook tests. |
| Leave and workforce | Implemented foundation | Leave types, accrual, carry-forward, comp-off, paid leave/LOP, holidays, shifts, breaks, night shifts, assignments and attendance regularization are available. |
| Biometric attendance | Release-gated | Signed provider-neutral ingestion, encrypted company secrets, replay protection, idempotent punch imports and timezone-aware dry-run/apply reconciliation exist. Automatic mode stays blocked until the physical adapter passes acceptance tests. |
| Employee self-service | Implemented foundation | Employees are self-scoped for attendance, leave/request, payslip, tax declaration, benefit election and payroll-related records. Attendance uses `/api/attendance/my/range`; it never requires `attendance.view_all`. |
| Employee mobile access | Implemented PWA | The responsive employee application has installable PWA metadata and an app-shell service worker that never caches tenant APIs. A native app-store application and offline payroll data are intentionally not claimed. |
| SaaS plans and expiry | Implemented foundation | Plan/status/limits/trials, validity enforcement, 30/7/1-day notifications, signed idempotent billing events and integer-minor-unit invoice/tax storage exist. The selected provider's native adapter and reconciliation certification remain release-gated. |
| Authentication security | Implemented | MFA, recovery, lockout, short server-side sessions, device listing/revocation and support-session revocation are available. |
| Tenant operations | Implemented foundation | Automated company provisioning/migrations, schema versions, tenant-aware workers, notification retries, health cards and degraded-health alerts are available. |
| Availability and recovery | Release-gated | Standby/PITR templates, write-only verified standby configuration, lag monitoring and immutable timed drill records exist. A second server/WAL archive must be provisioned and both failover and PITR drills must pass. |
| Verification | Partially runtime-gated | Builds, Prisma validation and static architecture safeguards pass. Cross-tenant, payroll and recovery integration suites require running PostgreSQL/Redis and staging credentials. |

## Remove or consolidate

| Decision | Status |
| --- | --- |
| Company lifecycle in payroll application | Removed; Admin Portal is the only control surface. |
| Duplicate company switching/platform pages | Removed. Vendors enter tenants only through an expiring Admin Portal support session. |
| `npm run platform:bootstrap` | Removed. First initialization is performed once through the Admin Portal. |
| Default-company and tenant vendor seed fallbacks | Removed. Missing tenant context fails closed. |
| Duplicate module/action permissions | Consolidated into action permissions and scoped access. |
| `USER` and `EMPLOYEE_USER` duplication | Migrated to `EMPLOYEE_USER`; the legacy role is removed. |
| Unfinished biometric UI | Hidden until its release gate is completed. |
| Sensitive database/backup/environment values | Restricted to backend secrets and redacted from company-facing APIs. |

## Architecture decisions

- Continue with database-per-company now; do not migrate prematurely to a
  shared tenant-ID database.
- Keep the platform control database separate from company data and back it up
  separately.
- Replicate the PostgreSQL cluster/server for availability instead of building
  an individual mirroring mechanism for every company database.
- Keep backups and replication as separate safeguards: replication handles
  server availability, while backups/PITR recover deletion, corruption and
  incorrect changes.
- Keep recruitment, performance management, project timesheets, AI assistants,
  multi-country payroll and native mobile apps outside the initial release.

The authoritative production gates are listed in
[Implementation Status](./IMPLEMENTATION_STATUS.md) and the deployment sequence
is in the [Production Deployment Checklist](../operations/PRODUCTION_DEPLOYMENT_CHECKLIST.md).
