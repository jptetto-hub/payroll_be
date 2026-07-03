# Multi-User Upgrade Analysis

This is the Stage 1 checkpoint for the multi-user business-system upgrade. It is based on the current backend and frontend code in this workspace and should be reviewed before starting major schema, authentication, or payroll changes.

## 1. Architecture Summary

The backend is an Express + TypeScript API using Prisma/PostgreSQL, Redis-backed auth sessions, BullMQ payroll/payslip jobs, Zod validation, audit logging, rate limiting, and modular route/controller/service/repository layers. Core modules already exist for auth, employees, attendance, attendance requests, salary history, salary calculation, advances, payroll, payslips, ledger, scheduler, reports, audit logs, dashboard, settings, maintenance, and health.

The frontend is a Vite React + TypeScript app using React Router, React Query, Material UI, Axios, route guards, lazy-loaded feature pages, an auth provider, a permissions provider, and module-level route permissions.

The current system is not a simple single-user app. It already supports concurrent Admin/Super Admin operation, user sessions, role checks, configurable module permissions, duplicate attendance prevention, payroll active keys/versioning, payroll locking, audit logs, queues, reports, scheduler, backups, and employee self-service-style pages for the existing `USER` role.

## 2. Existing Authentication Flow

- Login is phone/password based in `backend/src/modules/auth/auth.service.ts`.
- The login identity is currently `Employee`, not a separate `User`.
- `Employee.password` stores the bcrypt hash.
- `Employee.role` uses Prisma enum values `USER`, `ADMIN`, `SUPER_ADMIN`.
- Successful login creates a Redis session through `AuthSessionService.create`.
- The JWT contains `id`, `phone`, `email`, `role`, and `sessionId`.
- `authMiddleware` verifies JWT, checks the Redis session, hydrates `req.user`, and renews bearer sessions.
- Frontend auth state is persisted in localStorage under `payroll_auth_user`; cookies are used for API session auth.

## 3. Existing Authorization And Permission Flow

- Hard role checks use `allowRoles(...roles)` in `backend/src/middlewares/rbac.middleware.ts`.
- Module permissions use `requireFeaturePermission(permission)` in `backend/src/middlewares/feature-permission.middleware.ts`.
- Module permission keys are stored in `SystemSetting.rolePermissions` and defined in `backend/src/modules/settings/role-permissions.ts`.
- Current configurable modules are `DASHBOARD`, `EMPLOYEES`, `ATTENDANCE`, `SALARY_HISTORY`, `SALARY_CALCULATION`, `ADVANCES`, `PAYROLL`, `PAYSLIPS`, `LEDGER`, `REPORTS`, `AUDIT_LOGS`, and `SETTINGS`.
- Frontend route checks use `ProtectedRoute`, `RoleGuard`, `frontend/src/config/permissions.ts`, and `PermissionsProvider`.
- Super Admin bypasses feature permission checks. Admin/User permissions are configurable by module.

## 4. Current Database Schema And Key Relationships

`Employee` is currently both payroll employee master and login account. It owns `password`, `role`, contact fields, payroll attributes, attendance, advances, salary histories, payrolls, payslips, ledger entries, attendance requests, dashboard summaries, and audit-log user/employee relations.

Important existing safety constraints:

- `Employee.employeeCode`, `Employee.email`, and `Employee.phone` are unique.
- `Attendance` has `@@unique([employeeId, date])`.
- `Payroll` has `@@unique([employeeId, periodStart, periodEnd, version])`.
- `Payroll.activePayrollKey` is unique for active payroll duplicate prevention.
- `Payslip.payrollId` is unique and payslip period/version is unique.
- `AdvanceManualDeduction` is unique per employee/period.
- `PayrollCarryForward`, `AdvancePayment`, `LedgerEntry`, and salary/payroll lock fields link financial state back to payrolls.

## 5. Current Admin/Super Admin Multi-User Handling

Admin and Super Admin are rows in `Employee` with elevated `role` values. Multiple users can log in concurrently because each login creates a Redis session keyed by a unique `sessionId`. Admin is generally restricted from managing Admin/Super Admin employees or generating payroll/attendance for elevated users. Super Admin can perform critical actions such as role changes, payroll cancellation/recalculation, bulk delete, scheduler/backup/system operations, and sensitive settings.

This behavior must be preserved during migration. Existing elevated `Employee` rows must remain login-capable until a separate `User` table is fully backfilled and the compatibility layer is proven.

## 6. Duplicate Prevention And Locking Mechanisms

- Attendance duplicate prevention is enforced by `Attendance.employeeId_date`.
- Attendance services also pre-check existing records for bulk flows.
- Payroll duplicate prevention uses `activePayrollKey`, active payroll checks, versioning, and transaction-level create handling.
- Salary history has an existing same-date check before create.
- Manual advance deductions have a unique employee/period constraint.
- Payslips are unique by payroll and by employee/period/version.
- Payroll generation locks attendance by setting `Attendance.lockedByPayrollId`.
- Payroll generation locks salary histories by setting `SalaryHistory.lockedFromPayrollId`.
- Advances and manual deductions are locked with `lockedByPayrollId`.
- The error middleware can return `409` only when services throw `AppError(..., 409)`; most duplicate Prisma errors are currently converted to generic errors.

## 7. Current Payroll Generation Flow

`PayrollService.generate`:

1. Loads the target employee and checks active status/role access.
2. Parses and validates payroll period according to salary type and settings.
3. Builds `activePayrollKey`.
4. Checks existing active payroll and latest version.
5. Calls salary calculation preview with `skipActivePayrollSnapshot`.
6. Creates payroll inside a Prisma transaction.
7. Locks attendance records for the payroll period.
8. Locks salary history records through the payroll end date.
9. Settles advances and manual deductions.
10. Applies carry-forward balances with guarded `updateMany` checks.
11. Creates carry-forward records if needed.
12. Creates ledger entries inside the transaction.
13. Queues or synchronously creates a payslip after the transaction.
14. Writes audit logs and invalidates read caches.

The existing transaction and active key are strong foundations. Remaining gaps are actor columns, approval/payment/cancel/reverse actor tracking, stricter expected-balance checks when settling advances, idempotent ledger creation keys, and action-level authorization.

## 8. Current Attendance Locking Flow

Attendance edits call payroll lock helpers before writing. Payroll generation sets `lockedByPayrollId` on attendance records within the payroll date range. Locked attendance is rejected with a business error unless payroll is cancelled/recalculated through allowed flows.

Current gaps are missing `createdByUserId`, `updatedByUserId`, approval/rejection actor fields, `lockedByUserId`, explicit attendance workflow statuses, and optimistic-lock conflict detection.

## 9. Current Audit Logging Flow

`AuditLog` stores `userId`, `employeeId`, action, module, entity ID, old/new data, IP, user agent, device info, request ID, session ID, status, and timestamps. `AuditLog.userId` currently relates to `Employee`, because users are employees today. Failed API requests are logged from `error.middleware.ts`; successful sensitive actions are logged from controllers/services.

The audit utility already sanitizes data and uses request context. The main migration risk is preserving historical `userId` references while introducing a real `User` model.

## 10. Risks Of Separating Login User From Employee

- Existing JWT `id` currently means `Employee.id`; after migration it would mean `User.id` unless compatibility is preserved.
- `Role.USER` ownership checks assume `req.user.id === employeeId`.
- Audit logs currently foreign-key `userId` to `Employee`.
- Attendance requests use `requestedById` and `approvedById` as `Employee` references.
- Payroll fields such as `cancelledById` and `recalculatedBy` are employee/user-like IDs with existing data semantics.
- Frontend `AuthUser.id` is used as the employee ID for "my" pages.
- Existing Admin/Super Admin rows include salary/payroll attributes that may be real employees or pure app users.
- A direct split could break login, self-service ownership, audit history, and Admin/Super Admin access.

## 11. Safest Migration Strategy

Use a phased, backward-compatible migration.

1. Add `User`, `RoleDefinition`, `Permission`, `UserRole`, and `UserPermission` tables without removing `Employee.password` or `Employee.role`.
2. Backfill one `User` for every login-capable `Employee`, preserving phone/email/password hash/status/role and linking `User.employeeId = Employee.id`.
3. Keep JWT payload backward-compatible during the transition by including both `userId` and `employeeId`, while keeping `id` mapped to the old employee ID until frontend ownership paths are updated.
4. Add `req.authUser` or extend `req.user` with `userId`, `employeeId`, `role`, `permissions`, and `legacyEmployeeId`.
5. Convert backend ownership checks to use `employeeId` for employee self-service and `userId` for acting user/audit ownership.
6. Add new user foreign-key columns as nullable first, backfill where possible, then migrate code to write them.
7. Keep old columns through at least one release. Do not drop or repurpose old `Employee.role`, `Employee.password`, `AuditLog.userId`, or attendance request actor columns until compatibility tests pass.
8. Only after all APIs/frontends use `User`, make employee login fields optional/deprecated and eventually remove them in a later migration.

Rollback is practical if the first release only adds tables/columns and dual-writes user IDs while preserving old employee-based login.

## 12. Module-By-Module Implementation Plan

Stage 2 database design:

- Add user/role/permission tables, action permission seed data, nullable actor columns, attendance version fields, and missing payroll actor fields.
- Add compatibility indexes and uniqueness constraints.
- Add migration script to backfill users from employees.

Stage 3 backend authorization:

- Add action-level permission service/middleware.
- Map existing module permissions to default action permissions.
- Preserve `allowRoles` behavior while new permissions are introduced.
- Add ownership helpers for employee self-service.

Stage 4 user/role management:

- Add user, role, and permission modules with validators, repositories, services, controllers, routes.
- Add activation/deactivation, reset password, role assignment, explicit permission assignment, and optional employee linking.

Stage 5 attendance:

- Add actor tracking, workflow fields, optimistic `version`, `409` stale update handling, approval/rejection/lock/reopen APIs, and audit coverage.

Stage 6 payroll:

- Add actor tracking for generated/approved/paid/cancelled/reversed/recalculated states.
- Harden advance/carry-forward settlement with expected-balance/version checks.
- Add idempotent ledger creation safeguards and approval/payment APIs.

Stage 7 salary/advance/ledger:

- Add actor fields, approval status where needed, stricter uniqueness and lock checks, and manual ledger adjustment permissions.

Stage 8 frontend permissions:

- Extend role constants, permission types, route mapping, sidebar visibility, and action button checks.
- Add User Management and Roles/Permissions pages.
- Preserve existing Admin/Super Admin routes and self-service routes.

Stage 9 reports/audit:

- Add filters by user/role/created-by/approved-by and action-permission checks for export.

Stage 10 tests/docs:

- Add migration, auth/RBAC, concurrency, payroll/ledger, and self-service tests plus rollout docs.

## 13. Expected Backend Files To Change

- `backend/prisma/schema.prisma`
- new `backend/prisma/migrations/*/migration.sql`
- `backend/prisma/seed.ts`
- `backend/src/types/express.d.ts`
- `backend/src/modules/auth/auth.service.ts`
- `backend/src/modules/auth/auth-session.service.ts`
- `backend/src/middlewares/auth.middleware.ts`
- `backend/src/middlewares/rbac.middleware.ts`
- `backend/src/middlewares/feature-permission.middleware.ts`
- new `backend/src/middlewares/permission.middleware.ts`
- new `backend/src/shared/auth/ownership.util.ts`
- new `backend/src/modules/users/*`
- new `backend/src/modules/roles/*`
- new `backend/src/modules/permissions/*`
- `backend/src/app.ts`
- `backend/src/routes.ts` if route aggregation is used there
- `backend/src/modules/settings/role-permissions.ts`
- `backend/src/modules/settings/settings.service.ts`
- `backend/src/modules/employees/*`
- `backend/src/modules/attendance/*`
- `backend/src/modules/attendance-requests/*`
- `backend/src/modules/salary-history/*`
- `backend/src/modules/advances/*`
- `backend/src/modules/payroll/*`
- `backend/src/modules/payslips/*`
- `backend/src/modules/ledger/*`
- `backend/src/modules/reports/*`
- `backend/src/modules/audit-logs/*`
- scheduler, worker, and processor files that generate payroll without an HTTP user context
- test scripts under `backend/scripts/*` and/or `backend/tests/*`

## 14. Expected Frontend Files To Change

- `frontend/src/config/roles.ts`
- `frontend/src/config/permissions.ts`
- `frontend/src/features/settings/permissions.types.ts`
- `frontend/src/features/settings/PermissionsProvider.tsx`
- `frontend/src/features/auth/AuthProvider.tsx`
- `frontend/src/types/auth.types.ts`
- `frontend/src/app/router.tsx`
- `frontend/src/components/layout/Sidebar.tsx`
- `frontend/src/components/layout/Topbar.tsx`
- `frontend/src/components/common/RoleGuard.tsx`
- new `frontend/src/features/users/*`
- new `frontend/src/features/roles/*`
- `frontend/src/features/employees/*`
- `frontend/src/features/attendance/*`
- `frontend/src/features/payroll/*`
- `frontend/src/features/advances/*`
- `frontend/src/features/salary-history/*`
- `frontend/src/features/ledger/*`
- `frontend/src/features/reports/*`
- `frontend/src/features/audit/*`
- `frontend/src/features/profile/*`
- API clients and query keys for new user/role/permission endpoints

## 15. Prisma Migration Plan

Migration A, additive:

- Add `AppUser` or `User` table with `id`, phone/email/name/passwordHash/status, `employeeId`, timestamps, last login fields, and indexes.
- Add role and permission tables with stable role codes and permission keys.
- Add user-role/user-permission mapping tables.
- Add nullable `createdByUserId`, `updatedByUserId`, `approvedByUserId`, `rejectedByUserId`, `lockedByUserId`, and timestamps to attendance.
- Add `version` to attendance.
- Add nullable generated/approved/paid/cancelled/reversed user IDs and timestamps to payroll.
- Add actor fields to salary history, advances, manual deductions, ledger adjustments, payslips/download audit if persisted.
- Add nullable `appUserId` or `actorUserId` to audit logs while retaining old `userId`.

Migration B, backfill:

- Create `User` rows from existing `Employee` rows.
- Preserve password hashes exactly.
- Link `User.employeeId` to the source employee.
- Create default roles and permissions.
- Assign existing role equivalents to users.
- Backfill actor user IDs where a clear employee-to-user mapping exists.

Migration C, enforcement after code rollout:

- Add unique constraints for active login identifiers on `User`.
- Tighten nullable fields only after all writes dual-write user IDs.
- Add conflict-detection indexes such as attendance `id/version`.
- Add ledger idempotency constraints if not already covered, for example payroll/type/reference uniqueness where valid.

Do not drop old login fields from `Employee` in the first production release.

## 16. API Compatibility Risks

- `/api/auth/login` response currently returns `employee`; frontend expects that shape.
- `/api/auth/me` currently returns employee profile fields.
- Existing "my" pages assume auth user ID is an employee ID.
- `Role` enum changes affect generated Prisma client, backend TypeScript, frontend role enums, route guards, and seed data.
- Existing module permissions are JSON-based; replacing them outright would break settings UI and feature guards.
- Routes currently mix app-level `authMiddleware` wrapping and router-level `authMiddleware`; migration should avoid duplicate side effects.
- Admin restrictions are role-name based and must continue to protect Super Admin accounts.
- Scheduler/worker payroll generation may not have an acting user and needs a system actor strategy.

## 17. Initial Role-Permission Direction

Keep existing `SUPER_ADMIN`, `ADMIN`, and `USER` exactly. Add new role definitions as data-backed roles first:

- `HR_MANAGER`
- `ATTENDANCE_MANAGER`
- `PAYROLL_MANAGER`
- `ACCOUNTANT`
- `MANAGEMENT_VIEWER`
- `EMPLOYEE_USER`

Map current module permissions to action permissions for compatibility. For example, `PAYROLL=true` grants `payroll.view` and existing Admin payroll actions; specific sensitive actions like `payroll.cancel`, `role.manage`, `permission.manage`, `backup.manage`, and `scheduler.manage` remain Super Admin by default unless explicitly assigned.

## 18. Recommendation Before Coding Stage 2

Start with additive database changes and a compatibility auth layer. Do not immediately move login away from `Employee`. The safest first implementation release should prove that:

- Existing Admin and Super Admin accounts still log in.
- Existing frontend routes still work.
- New user records are backfilled and linked.
- Audit logs can write both legacy employee user IDs and new app user IDs.
- New action permission checks can run alongside existing module checks.

