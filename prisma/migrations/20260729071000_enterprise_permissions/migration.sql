-- Permissions for enterprise payroll, self-service, integrations and biometric reconciliation.
INSERT INTO "Permission" ("id", "key", "module", "action", "description", "isSystem", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'enterprise.view', 'enterprise', 'view', 'View enterprise payroll workspace', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'tax_declaration.view_own', 'tax_declaration', 'view_own', 'View own tax declarations', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'tax_declaration.submit', 'tax_declaration', 'submit', 'Submit own tax declarations and proofs', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'tax_declaration.manage', 'tax_declaration', 'manage', 'Manage employee tax declarations', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'benefit.view', 'benefit', 'view', 'View flexible benefit plans', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'benefit.elect', 'benefit', 'elect', 'Create own benefit elections', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'benefit.manage', 'benefit', 'manage', 'Manage benefit plans and elections', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'contractor.manage', 'contractor', 'manage', 'Manage contractors', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'contractor_payment.manage', 'contractor_payment', 'manage', 'Manage contractor payments', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'approval.view_own', 'approval', 'view_own', 'View own approval requests', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'approval.review', 'approval', 'review', 'Review conditional approvals', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'approval.manage', 'approval', 'manage', 'Configure conditional approval workflows', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'integration.manage', 'integration', 'manage', 'Configure tenant integrations', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'integration.run', 'integration', 'run', 'Run tenant integrations', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'document_delivery.manage', 'document_delivery', 'manage', 'Send and monitor employee documents', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'compliance.artifact.manage', 'compliance', 'artifact_manage', 'Generate and approve compliance artifacts', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.punch.reconcile', 'attendance', 'punch_reconcile', 'Reconcile attendance punches', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET
  "module" = EXCLUDED."module",
  "action" = EXCLUDED."action",
  "description" = EXCLUDED."description",
  "isSystem" = true,
  "updatedAt" = CURRENT_TIMESTAMP;

-- Company Admin receives every tenant permission except vendor-only controls.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" = 'ADMIN'
  AND permission."key" IN (
    'enterprise.view', 'tax_declaration.view_own', 'tax_declaration.submit',
    'tax_declaration.manage', 'benefit.view', 'benefit.elect', 'benefit.manage',
    'contractor.manage', 'contractor_payment.manage', 'approval.view_own',
    'approval.review', 'approval.manage', 'integration.manage', 'integration.run',
    'document_delivery.manage', 'compliance.artifact.manage', 'attendance.punch.reconcile'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" IN (
  'enterprise.view', 'tax_declaration.view_own', 'tax_declaration.submit',
  'benefit.view', 'benefit.elect', 'approval.view_own'
)
WHERE role_definition."code" = 'EMPLOYEE_USER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" IN (
  'enterprise.view', 'tax_declaration.manage', 'benefit.manage',
  'approval.review', 'document_delivery.manage'
)
WHERE role_definition."code" = 'HR_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" IN (
  'approval.review', 'attendance.punch.reconcile'
)
WHERE role_definition."code" = 'ATTENDANCE_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" IN (
  'enterprise.view', 'tax_declaration.manage', 'benefit.manage',
  'contractor.manage', 'contractor_payment.manage', 'approval.review',
  'integration.run', 'document_delivery.manage', 'compliance.artifact.manage'
)
WHERE role_definition."code" = 'PAYROLL_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" IN (
  'enterprise.view', 'tax_declaration.manage', 'benefit.manage',
  'contractor.manage', 'contractor_payment.manage', 'approval.review',
  'integration.manage', 'integration.run', 'document_delivery.manage',
  'compliance.artifact.manage'
)
WHERE role_definition."code" = 'ACCOUNTANT'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
JOIN "Permission" AS permission ON permission."key" = 'enterprise.view'
WHERE role_definition."code" = 'MANAGEMENT_VIEWER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

