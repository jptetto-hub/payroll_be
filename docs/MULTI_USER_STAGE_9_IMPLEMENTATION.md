# Multi-User Upgrade Stage 9 Implementation

## Scope

Stage 9 improves report and audit access control for the multi-user system.

## Implemented

- Added action-permission checks to report routes:
  - `report.view` for report reads.
  - `report.export` for CSV/Excel exports.
- Added `audit.view` checks to audit log routes and export.
- Added AppUser-aware audit filtering and export support:
  - `appUserId` query filter.
  - AppUser details in live audit list/detail/export responses.
  - AppUser name, phone, and email search support.
- Added AppUser relation metadata to Prisma for `AuditLog.appUserId`.
- Added report filters for employee role and actor user IDs where the report table supports them:
  - created, updated, approved, rejected, locked actor filters for attendance/advance reports.
  - generated, approved, paid, cancelled, reversed, recalculated actor filters for salary/all-in-one payroll reports.
- Updated frontend audit types/table/details/filter panel to display and filter AppUser audit identity.
- Updated frontend report filter types to accept the new actor filters.

## Notes

- Existing employee-based audit `userId` remains supported.
- Archive rows still expose `appUserId`; live audit rows additionally hydrate AppUser details.
- Report actor filters are optional and backward-compatible.

