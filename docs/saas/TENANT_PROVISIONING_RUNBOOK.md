# Tenant Provisioning and Backup Runbook

## Required inputs

Collect and validate:

- display and legal company names;
- immutable lowercase company slug;
- company code;
- registration and tax identifiers;
- registered address and payroll contact;
- country, three-letter currency code, and organization timezone;
- approved HTTP(S) company logo URL;
- database region and runtime region;
- first company Admin employee and contact;
- enabled modules and salary-structure policy.

## Provisioning sequence

1. Sign in to the Admin Portal as a platform `SUPER_ADMIN`.
2. Open **Companies**.
3. Submit the company details and first Admin credentials. Never assign `SUPER_ADMIN` to the customer Admin.
4. The API allocates a database named `payroll_<slug>`, runs `prisma migrate deploy`, creates the first Admin in that database, and marks the company `ACTIVE`.
5. Give users the company-bound payroll URL or organization code. The payroll
   application does not list or switch companies; every authenticated session
   is signed for one company and resolves its database server-side.
6. Configure timezone before importing attendance or enabling scheduler jobs.
7. Configure departments, designations, feature modes, work hours, salary structures, and retention policy.
8. Generate a manual full backup and confirm it appears below the tenant prefix.
9. Restore that backup into a temporary isolated verification database and run integrity checks.

## R2 object layout

```text
companies/
└── <company-slug>/
    ├── daily/
    ├── weekly/
    ├── monthly/
    └── full/
```

The backup script receives `R2_TENANT_SLUG`. Listing, restore, and delete operations validate the current prefix. An object key from another company must be rejected even if the caller knows the exact key.

Recommended bucket controls:

- server-side encryption;
- versioning or object lock for full backups where the provider supports it;
- separate write and restore credentials;
- no public bucket access;
- lifecycle policy aligned with product retention;
- immutable audit logging for restore/delete operations;
- alerts for a missing daily backup, unusual backup size, or failed restore verification.

## Restore workflow

1. Open a vendor incident/change ticket and identify the exact tenant.
2. Confirm company slug, database identifier, backup key, checksum, creation time, and retention class.
3. Put the tenant runtime into maintenance mode and stop writers/workers.
4. Take a pre-restore full backup.
5. Restore into a temporary verification database first.
6. Validate schema migrations, required tables, row counts, newest payroll, audit continuity, and company slug.
7. Obtain the required approval for production replacement.
8. Restore to the tenant database, restart services, clear tenant caches, and run smoke tests.
9. Record actor, reason, source key, before/after backup keys, timestamps, and verification result.

Never restore a backup based only on a filename. The company prefix and embedded company setting must agree with the target tenant.

## Offboarding

1. Disable new logins and payroll writes.
2. Complete final customer exports according to contract.
3. Take and verify the final backup.
4. Revoke runtime, database, Redis, and R2 credentials.
5. Move the tenant to the contracted retention state.
6. Delete only after legal/contractual retention and dual approval.
7. Preserve deletion evidence without retaining payroll content.

## Verification gate

A company is ready only after its database migration succeeds, its first Admin
can log in through the selected company, product context returns that company's
identity, and a verified backup exists below the correct company prefix.
