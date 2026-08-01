# SaaS Product Foundation

## Purpose

This document describes the payroll application as a multi-company SaaS
product. The implemented tenancy model is **one shared application runtime with
one isolated PostgreSQL database per company**. A company database contains
only that company's employees, attendance, payroll, advances, payslips,
ledger, settings, roles, and audit history.

The related documents are:

- [Tenant provisioning and backup runbook](./TENANT_PROVISIONING_RUNBOOK.md)
- [Role hierarchy and default permission matrix](./ROLE_HIERARCHY_AND_PERMISSION_MATRIX.md)
- [Salary structures and optional product features](./SALARY_STRUCTURE_AND_FEATURE_POLICY.md)
- [10,000 employee operating model](./ENTERPRISE_WORK_ALLOCATION_MODEL.md)
- [Vendor company control and switching](./VENDOR_COMPANY_CONTROL.md)

## Implemented product boundaries

The tenant runtime now provides:

- a required Company Profile before payroll generation;
- an immutable company slug after onboarding;
- database-per-company isolation as the deployment contract;
- R2 backup keys below `companies/<company-slug>/...`;
- action-based RBAC with seven tenant roles, one central vendor role, and
  user-specific ALLOW/DENY exceptions;
- vendor-controlled `SUPER_ADMIN` protection;
- tenant `ADMIN` user, role, and permission administration without access to vendor backups or vendor identities;
- employee self-service scope through the single `EMPLOYEE_USER` role;
- current-week Monday-to-Saturday attendance change requests for self-service users;
- optional, disabled, or required salary structures with hierarchical rows;
- an Advance module company toggle;
- `MANUAL` attendance mode, with `BIOMETRIC` reserved for a later integration;
- payroll snapshots that include the selected salary structure breakdown.
- a local vendor control database with server-side company-to-database routing;
- a vendor-only company selector, provisioning screen, first-admin creation flow, and activation control;
- portal-based company identity provisioning with tenant-side identity edits blocked.

## Control plane versus tenant runtime

The repository now includes a local control database containing company metadata, database mappings, status, and vendor control records. It never stores payroll rows. Tenant payroll data remains in one PostgreSQL database per company.

The control database currently stores only:

- platform Super Admin accounts;
- company ID, slug, name, application title, and lifecycle status;
- server-side tenant database and optional read-database URLs;
- validity plan, validity dates, and manual-deactivation state;
- platform Super Admin-to-company ownership assignments;
- provisioning failure metadata.

It must never store salary rows, attendance, advances, payslips, or ledger transactions. A request is resolved to one tenant before the tenant runtime receives it. A connection pool must never be reused for another tenant without a verified tenant binding.

## Isolation rules

1. A company has one immutable `companySlug` after setup.
2. A company has exactly one tenant database URL stored server-side in the control database.
3. R2 object operations are restricted to `companies/<companySlug>/`.
4. Restore and delete reject keys outside the current company prefix.
5. Customer administrators never receive `SUPER_ADMIN`, `backup.manage`, `company.manage`, or infrastructure access. They may manage all tenant-scoped roles and permissions except those vendor-only keys.
6. Database credentials, R2 credentials, signing keys, and vendor support credentials stay in the vendor secret manager.
7. Tenant export is an application workflow; raw backup download and restore remain vendor operations.

## Company onboarding gate

Payroll generation is blocked until these fields exist:

- Company display name
- Company code
- Company slug

Completing those fields writes `setupCompletedAt`. The slug is then locked because it owns the database-to-backup relationship. Changing a slug after onboarding requires a vendor migration that moves the R2 prefix, updates the control-plane mapping, validates restores, and records an audit event.

## Delivery status

The current code foundation includes database provisioning, server-side tenant
routing, portal-based first-run initialization, product settings, role and
organization scopes, encrypted company-prefixed backups, first-company-Admin
creation, validity, subscription limits, activation/deactivation, company
selection at login, tenant-aware queues/workers, per-company health, and
automated tenant migration orchestration. Billing-provider integration,
biometric device connectivity, and actual cross-region infrastructure
provisioning remain release-gated external work.
