# Multi-User Upgrade - Stage 8 Implementation

## Scope

Stage 8 adds the frontend administration surface for the multi-user backend introduced in earlier stages.

## Implemented

- Expanded frontend role constants to include the new application roles.
- Added action-permission loading through `/api/settings/action-permissions/me`.
- Extended `RoleGuard` and sidebar filtering to support action permissions.
- Added `/users` route and User Management page:
  - list/search/filter users
  - create/edit users
  - activate/deactivate users
  - assign roles
  - assign permission overrides
  - reset user passwords
- Added `/roles` route and Roles & Permissions page:
  - list/search roles
  - create/edit role definitions
  - update action permission assignments
- Added typed frontend API clients for `/api/users` and `/api/roles`.

## Frontend Files

- `frontend/src/features/users/user.types.ts`
- `frontend/src/features/users/user.api.ts`
- `frontend/src/features/users/UsersPage.tsx`
- `frontend/src/features/roles/role.types.ts`
- `frontend/src/features/roles/role.api.ts`
- `frontend/src/features/roles/RolesPage.tsx`
- `frontend/src/features/settings/PermissionsProvider.tsx`
- `frontend/src/components/common/RoleGuard.tsx`
- `frontend/src/components/layout/Sidebar.tsx`
- `frontend/src/app/router.tsx`

## Notes

- Existing module-level permission behavior remains intact.
- New screens are gated by both legacy role membership and action permissions.
- `SUPER_ADMIN` retains frontend bypass behavior for action permissions, matching the backend authorization model.

