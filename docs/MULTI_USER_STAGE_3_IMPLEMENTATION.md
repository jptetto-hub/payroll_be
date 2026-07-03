# Multi-User Upgrade Stage 3 Implementation

Stage 3 introduces the backend compatibility authorization layer. The existing Employee-based login and role/module guards remain active, while the new `AppUser` and action-permission foundation from Stage 2 is now available during requests.

## What Changed

- Login still validates the existing `Employee.phone` and `Employee.password`.
- Successful login now ensures a linked `AppUser` exists for that employee.
- JWT session payloads now include:
  - legacy `id` as the employee ID
  - `employeeId`
  - `appUserId`
  - phone, email, role, and session ID
- `req.user.id` remains the legacy employee ID for compatibility with existing self-service and ownership logic.
- `req.user.employeeId` and `req.user.appUserId` are now available for new code.
- Older JWTs without `appUserId` can resolve the linked app user by `employeeId` during the compatibility window.
- Audit logging accepts and writes `appUserId` while preserving existing `userId` and `employeeId` fields.
- Added `PermissionService` to resolve action-level permissions from:
  - role permissions
  - explicit user allow/deny overrides
  - legacy role fallback
  - Super Admin full-access bypass
- Added `requireActionPermission(permission)` middleware.
- Added `/api/settings/action-permissions/me` to return action-level permissions for the current user.
- Hardened `/api/settings/permissions/me` so future roles receive backward-compatible module flags derived from action permissions instead of `undefined`.

## Initial Action Enforcement

Action permission middleware is now applied to high-value write routes while preserving existing role and module checks:

- Employee create/edit/status/role management
- Attendance create/bulk create/edit/delete
- Payroll generate/recalculate/cancel
- Advance create/edit/delete and manual deductions
- Settings, work-hour settings, and permission updates

This is intentionally conservative. Existing Admin and Super Admin access remains protected by the old role gates and now also passes through the new action-permission layer.

## Compatibility Guarantees

- Existing Admin and Super Admin users still authenticate through `Employee`.
- Existing frontend auth data can keep using employee-shaped login responses.
- Existing `USER` self-service routes still work because `req.user.id` remains the employee ID.
- Existing module permission settings are not removed.
- Existing audit history is not rewritten or invalidated.

## Verification

Commands run:

```bash
npx prisma validate
npm run build
```

Result:

- Prisma schema validation passed.
- Backend build passed.

## Next Stage

Stage 4 should add the user, role, and permission management APIs:

- user list/create/update/deactivate/reset password
- role list/create/update
- permission matrix APIs
- user-role and user-permission assignment APIs
- Super Admin protection rules
- pagination, filtering, search, audit logs, and Zod validation

