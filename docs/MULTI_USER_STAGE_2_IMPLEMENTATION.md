# Multi-User Upgrade Stage 2 Implementation

Stage 2 adds the database foundation for real application users, data-backed roles, action-level permissions, and actor tracking without removing the existing Employee-based login path.

## What Changed

- Added `AppUser`, `RoleDefinition`, `Permission`, `UserRoleAssignment`, `RolePermission`, and `UserPermissionAssignment` Prisma models.
- Expanded the legacy `Role` enum with planned roles while preserving `SUPER_ADMIN`, `ADMIN`, and `USER`.
- Added additive enums for user status, permission effect, attendance workflow status, and approval status.
- Added nullable actor and workflow fields to attendance, salary history, advances, manual deductions, payroll, payslips, ledger entries, and audit logs.
- Added a Prisma migration that:
  - Creates the new identity and permission tables.
  - Seeds system roles and action permissions.
  - Assigns default role-permission mappings.
  - Backfills `AppUser` rows from existing `Employee` rows.
  - Preserves existing password hashes and legacy roles.
  - Backfills `AuditLog.appUserId` where historical `AuditLog.userId` maps to an employee-backed app user.
- Updated `prisma/seed.ts` so new databases receive the same system roles, permissions, and Super Admin shadow `AppUser`.
- Fixed backend cron imports to use dynamic `node-cron` imports so the backend build works with the installed ESM package.

## Migration File

`prisma/migrations/20260703090000_add_app_users_roles_permissions/migration.sql`

This migration is intentionally additive. It does not drop or rename:

- `Employee.password`
- `Employee.role`
- existing `AuditLog.userId`
- attendance request actor employee references
- payroll cancellation/recalculation legacy fields

## Compatibility Notes

Current login still uses `Employee` through `AuthService.login`. The new `AppUser` table is ready for the next stage, where authentication can dual-read or migrate gradually while keeping `employeeId` available for self-service ownership checks.

Existing Admin and Super Admin users remain represented as employees and are backfilled as linked app users by phone number.

## Verification

Commands run:

```bash
npx prisma validate
npm run build
```

Result:

- Prisma schema validation passed.
- Backend build passed after Prisma client generation.

Note: `npm install` was required because `backend/node_modules` was missing. npm reported existing dependency audit warnings, but no package versions were changed manually.

## Next Stage

Stage 3 should introduce the compatibility authorization layer:

- Extend `req.user` with `appUserId` and `employeeId`.
- Add an action-level permission service and middleware.
- Preserve existing `allowRoles` and module-level permissions during rollout.
- Begin dual-writing actor fields for high-value flows like attendance create/update and payroll generate/cancel/recalculate.

