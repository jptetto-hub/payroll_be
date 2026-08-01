-- Company ADMIN receives every tenant operation. Backup administration and
-- vendor-owned company lifecycle/identity controls remain SUPER_ADMIN-only.
DELETE FROM "RolePermission" AS role_permission
USING "RoleDefinition" AS role_definition
WHERE role_permission."roleId" = role_definition."id"
  AND role_definition."code" = 'ADMIN';

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" = 'ADMIN'
  AND permission."key" NOT IN ('backup.manage', 'company.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
