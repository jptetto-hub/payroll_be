# Backup, Restore and Disaster Recovery

High availability, backups and point-in-time recovery solve different
failures. A standby helps when a server fails; it immediately copies accidental
deletion and therefore is not a backup.

## Implemented protection

- One database per company and a separate `payroll_control` database.
- AES-256-GCM application-layer encryption for R2 objects using
  `R2_BACKUP_ENCRYPTION_KEY` (minimum 32 characters).
- SHA-256 sidecar for every encrypted object.
- Prefix isolation at `companies/<slug>/...`.
- Separate encrypted control-plane backups at `platform-control/daily/...`.
- Isolated restore verification in a temporary PostgreSQL database; the live
  company database is not touched.
- Daily/weekly/monthly retention defaults of 7/4/12 plus five protected full
  restore points.
- Automated isolated restore verification after scheduled company and control
  database backups.
- Immutable vendor audit entries for restore operations.

Keep the encryption key in a secrets manager and separately escrow a recovery
copy. Losing the key makes encrypted backups unrecoverable.

## Commands

```bash
# One tenant backup
DATABASE_ADMIN_URL="postgresql://.../payroll_company" \
R2_TENANT_SLUG=company-slug \
npm run db:backup:r2

# Control-plane backup
npm run db:backup:control:r2

# Test the latest control-plane backup in a temporary database
npm run db:verify:control:r2

# Test one encrypted backup in a temporary database
DATABASE_ADMIN_URL="postgresql://.../payroll_company" \
R2_TENANT_SLUG=company-slug \
npm run db:verify:r2 -- companies/company-slug/daily/payroll_YYYY-MM-DD_HH-mm-ss.sql.gz.enc

# Approved restore (stop API and worker first)
DATABASE_ADMIN_URL="postgresql://.../payroll_company" \
R2_TENANT_SLUG=company-slug \
CONFIRM_DB_RESTORE=RESTORE_DATABASE \
ALLOW_PRODUCTION_DB_RESTORE=true \
npm run db:restore:r2 -- companies/company-slug/daily/payroll_YYYY-MM-DD_HH-mm-ss.sql.gz.enc
```

Legacy `.sql.gz` objects remain restorable but are reported as unencrypted.
New backups always use `.sql.gz.enc`.

## Live replication and PITR

Replicate the PostgreSQL cluster, not an individual mirror application per
company. Follow [PostgreSQL high availability](../../../deploy/postgresql/README.md)
to configure streaming replication and WAL-G archive/restore commands. Put the
standby in a separate failure domain and monitor replay lag through the Admin
Portal health record.

Targets for the initial production tier:

| Recovery path | RPO | RTO |
| --- | ---: | ---: |
| Automatic standby promotion | <= 60 seconds | <= 15 minutes |
| WAL point-in-time recovery | <= 5 minutes | <= 60 minutes |
| Encrypted R2 logical restore | <= 24 hours | <= 4 hours |

Measure these targets during quarterly recovery drills; do not treat them as
achieved until a timed drill passes.

## Restore procedure

1. Declare an incident and block payroll writes.
2. Decide whether failover, PITR or logical restore matches the failure.
3. Preserve the failed primary and current WAL/archive state.
4. Restore to a new database/cluster first.
5. Apply committed tenant migrations with `npm run tenant:migrate:all`.
6. Verify tenant counts, latest attendance/payroll, audit-chain continuity,
   payslips, reports and login.
7. Update the control-plane database mapping during an approved maintenance
   window.
8. Start API then worker; run per-company health checks.
9. Record actual RPO/RTO and corrective actions in the incident report.

Never restore directly over the only surviving copy and never use a standby as
the sole backup.
