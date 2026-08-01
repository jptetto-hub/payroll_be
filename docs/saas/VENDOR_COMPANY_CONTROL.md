# Vendor Company Control

The Admin Portal is the only company-control surface. Vendor Super Admins live
only in `payroll_control`; they are never copied into a company database and
never appear as employees or tenant users.

## First run

1. Start PostgreSQL, Redis and the backend.
2. Open the Admin Portal on port `5174`.
3. The one-time initialization screen creates the root vendor Super Admin.
4. Enrol MFA before using control-plane operations.
5. Create a company. Provisioning creates `payroll_<slug>`, applies every
   committed tenant migration, creates the first company `ADMIN`, and records
   subscription/validity state in `payroll_control`.

No CLI bootstrap and no local vendor seed are part of this workflow.

Only the root platform owner can create or activate/deactivate other vendor
Super Admins. Every vendor sign-in creates a server-side eight-hour device
session. **My Sessions** in the Admin Portal lists IP/browser activity and can
revoke a device immediately. Password recovery uses a single-use 30-minute
notification link and revokes all platform and tenant support sessions after a
successful reset.

## Company access

Company users sign in only to their configured organization code. They cannot
list or switch companies. Company Admins control company operations, users,
roles and permissions except these vendor-only concerns:

- company creation, identity, logo and validity;
- subscription and employee limits;
- vendor accounts and assignments;
- backup, restore and infrastructure configuration.

A vendor enters a company only by selecting **Open audited vendor support
session** in the Admin Portal, recording a reason/ticket and choosing a maximum
60-minute duration. The one-time link creates a visible support banner in the
payroll application. Every request rechecks the vendor account, MFA,
assignment, company activation and support-session expiry.

## Audit boundary

Vendor access uses an external audit actor (`VENDOR_SUPPORT`), not a shadow
employee. Control-plane and tenant audit entries are append-only hash chains.
Vendor access, support-session creation/revocation, restores, company changes,
subscription changes and permission changes must be retained and monitored.

## Environment boundary

Only the backend receives `CONTROL_DATABASE_URL`, `DATABASE_ADMIN_URL`, tenant
database URLs, R2 credentials and encryption keys. Browsers receive none of
them. Company database URLs are resolved server-side from the authenticated
organization context.
