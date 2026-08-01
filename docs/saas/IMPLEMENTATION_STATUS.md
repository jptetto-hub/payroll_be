# SaaS Implementation Status and Release Gates

## Code foundations implemented

- Database-per-company tenant isolation with a separate control database.
- Portal-only company lifecycle, validity, subscription and vendor ownership.
- MFA-enforced vendor accounts and MFA-enforced company Admin accounts, with
  password recovery, login lockout and server-side device/session revocation.
- Time-limited, visible vendor support sessions with external audit actors.
- Immutable hash-chained audit entries for vendor and tenant operations.
- One action-permission system, `EMPLOYEE_USER` self service and no tenant
  vendor seed.
- Tenant-aware queues, worker schedules, notification outbox, migration
  tracking, per-company health checks and employee limits.
- Branch/location/department scope assignments enforced across direct IDs,
  bulk operations, reports, salary preview, payroll, payslips, attendance,
  advances and compliance operations.
- Leave accrual, carry-forward, manual/comp-off adjustment, paid-leave/LOP
  allocation, holiday/shift working calendars, payroll linkage, regularization
  approval and punch staging.
- Versioned maker-checker statutory rules, employee statutory profiles,
  approved pay adjustments, joining/exiting-prorated final settlements with
  salary payable, and encrypted bank batch files.
- Statutory/adjustment amounts in salary preview, payroll locking,
  cancellation/recalculation and payslip output.
- Encrypted company/control backups, checksums and automated isolated restore
  tests for both data planes.
- Tenant password recovery, login lockout, MFA for company Admins, session and
  device revocation, notification retries, tenant migration tracking and
  per-company health records.
- De-duplicated per-company health alerts and 30/7/1-day company or
  subscription expiry notifications through the platform webhook.
- Root-controlled per-company release gates with evidence, reviewer, and
  immutable audit records for statutory filing, biometric attendance, bank
  integration, subscription billing, and disaster recovery.
- Provider-neutral signed biometric ingestion with encrypted rotatable
  company secrets, timestamp validation, replay protection, idempotent punch
  import, and external-system audit attribution.
- Provider-neutral signed billing events with idempotency, subscription-state
  transitions, integer-minor-unit invoice/tax storage, and immutable audits.
- Write-only standby configuration that verifies PostgreSQL recovery/read-only
  state before saving, plus timed failover/PITR/logical-restore drill records.
- Employee tax declarations, declaration items, typed investment-proof
  upload/download, checksum verification, review status and self-service scope.
- Flexible-benefit plans and employee elections; contractor master data and
  contractor payments with review and payroll-effective periods.
- Configurable serial multi-level approvals with amount and organization
  conditions, minimum approvers, per-level permissions, due dates,
  self-approval prevention and immutable decisions.
- Versioned Form 16, Form 24Q, challan and statutory-bonus artifacts with
  validation results, maker-checker review, checksums and filing references.
- Provider-neutral outbound adapters for bank APIs, Zoho-style accounting,
  expense, people and analytics connectors, and WhatsApp document delivery.
  Credentials are encrypted/write-only, calls are idempotent and production
  outbound hosts are allowlisted.
- Timezone-aware biometric punch reconciliation with dry-run/apply modes that
  never overwrites manual or payroll-locked attendance.
- Installable employee PWA metadata and an app-shell service worker that never
  caches tenant API responses.
- A dedicated authenticated employee-attendance endpoint. The server derives
  employee identity from the session, so `attendance.view_all` is neither
  granted nor required for `EMPLOYEE_USER`.

These statements describe committed application code. They do not mean that
tenant migrations have been applied to a particular server, that an R2 restore
has been tested with production credentials, or that standby/PITR infrastructure
has been provisioned. Those are deployment checks.

## Release-gated integrations

These code paths stay disabled or marked `REVIEW_REQUIRED` until the stated
gate is completed:

| Capability | Release gate |
| --- | --- |
| EPF, ESI, PT, LWF, TDS, statutory bonus | A qualified Indian payroll/tax professional reviews every formula version and sample calculation. |
| Form 16, Form 24Q and challan filing | Validate schemas against the current government utility and complete filing acceptance tests. Current API output is review data, not a filing claim. |
| Biometric automatic attendance | Signed ingestion, encrypted credentials, reconciliation, replay protection and Admin Portal controls are implemented. Bind the physical device/provider adapter and pass signature, replay and reconciliation acceptance tests before marking the gate Ready. |
| Bank integration | Approved payroll can be submitted through the configured bank adapter. Keep it blocked until the bank accepts the format/API and idempotency/payment reconciliation tests pass. |
| Books, Expense, People and Analytics connectors | Provider-neutral outbound sync and run history are implemented. Configure the provider endpoint/credential and pass sandbox, idempotency and data-reconciliation tests. |
| WhatsApp documents | Provider-neutral document delivery, consent metadata and delivery audit records are implemented. Keep it blocked until the business account/template is approved and consent/webhook tests pass. |
| Subscription payments | Signed provider-neutral webhooks, invoice/tax storage and reconciliation records are implemented. Bind and certify the chosen provider's native webhook/refund mapping before marking the gate Ready. |
| Live failover/PITR | Standby verification and timed drill recording are implemented. Provision the second server/object archive and pass both failover and PITR drills before marking the gate Ready. |

Recruitment, performance management, project timesheets, AI assistants,
multi-country payroll and native app-store applications remain intentionally
out of scope. The employee web application is installable as a PWA; it is not
represented as a native iOS/Android application.

## Local verification completed on 2026-07-29

- Control schema update completed successfully.
- All tenant migrations completed successfully for the locally registered
  `engineered-hydraulic-solutions` company database.
- Backend, payroll frontend, and Admin Portal production builds passed.
- Prisma schema validation passed.
- SaaS architecture safeguards passed, including employee self attendance,
  proof integrity, conditional approval, release-gate, biometric-lock and PWA
  no-API-cache checks.

These local results do not represent external certification or provision a
production standby, WAL archive, physical biometric device, bank endpoint,
government filing utility, or billing-provider account. Those capabilities
remain blocked by their per-company release gates until real evidence is
recorded in the Admin Portal.
