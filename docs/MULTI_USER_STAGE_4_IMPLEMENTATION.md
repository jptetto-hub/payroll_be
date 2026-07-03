# Multi-User Upgrade Stage 4 Implementation

Stage 4 adds backend User, Role, and Permission management APIs on top of the Stage 2/3 compatibility layer.

## New Backend Modules

- `src/modules/users/*`
- `src/modules/roles/*`

Both modules follow the existing route/controller/service/repository/validator structure.

## New API Endpoints

All endpoints require authentication, `SUPER_ADMIN`, and the relevant action permission.

### Users

- `GET /api/users`
- `POST /api/users`
- `GET /api/users/:id`
- `PATCH /api/users/:id`
- `PATCH /api/users/:id/status`
- `POST /api/users/:id/reset-password`
- `PUT /api/users/:id/roles`
- `PUT /api/users/:id/permissions`

User API capabilities:

- Create app users.
- Optionally link users to employees.
- Assign system or custom roles.
- Assign explicit permission allow/deny overrides.
- Activate/deactivate users.
- Reset passwords.
- Search/filter users.

### Roles And Permissions

- `GET /api/roles`
- `POST /api/roles`
- `GET /api/roles/:id`
- `PATCH /api/roles/:id`
- `PUT /api/roles/:id/permissions`
- `GET /api/roles/permissions`

Role API capabilities:

- List system and custom roles.
- Create custom roles.
- Update role name, description, and active status.
- Manage role permission matrix.
- List all action permissions.

## Protection Rules

- These route groups are `SUPER_ADMIN` only.
- Action permissions are also enforced:
  - `user.view`
  - `user.create`
  - `user.edit`
  - `user.deactivate`
  - `user.reset_password`
  - `role.manage`
  - `permission.manage`
- Users cannot deactivate their own account.
- `SUPER_ADMIN` users cannot be downgraded through the user update endpoint.
- `SUPER_ADMIN` role assignments cannot be removed from a Super Admin user through role assignment.
- System roles cannot be deactivated.
- The `SUPER_ADMIN` role must keep all permissions.

## Backward Compatibility

- Existing `Employee` login is still preserved.
- `AppUser` management does not remove or mutate legacy employee accounts unless explicitly linked.
- Existing Admin/Super Admin behavior remains gated by the legacy role checks plus action permissions.
- Existing frontend routes are not changed in this stage.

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

Stage 5 should improve attendance multi-user safety:

- Write `createdByUserId` and `updatedByUserId`.
- Add optimistic update checks using `version`.
- Return `409 Conflict` for stale edits.
- Add approve/reject/lock/reopen service methods and routes.
- Preserve existing attendance uniqueness and payroll lock behavior.

