-- Separate employee self-service reads from organization-wide module reads.

INSERT INTO "Permission" (
  "id", "key", "module", "action", "description", "isSystem", "createdAt", "updatedAt"
)
VALUES
  (gen_random_uuid()::text, 'advance.view_all', 'advance', 'view_all', 'View advances for all permitted employees', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payslip.view_all', 'payslip', 'view_all', 'View payslips for all permitted employees', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ledger.view_all', 'ledger', 'view_all', 'View ledger records for all permitted employees', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT
  gen_random_uuid()::text,
  role_definition."id",
  permission."id",
  CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" IN ('ADMIN', 'PAYROLL_MANAGER', 'ACCOUNTANT')
  AND permission."key" IN ('advance.view_all', 'payslip.view_all', 'ledger.view_all')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT
  gen_random_uuid()::text,
  role_definition."id",
  permission."id",
  CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" = 'MANAGEMENT_VIEWER'
  AND permission."key" = 'ledger.view_all'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
