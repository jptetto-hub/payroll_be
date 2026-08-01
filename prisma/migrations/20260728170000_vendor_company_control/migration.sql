-- Vendor-controlled company branding. Tenant administrators can view these
-- values, but only the vendor SUPER_ADMIN API path can change them.
ALTER TABLE "SystemSetting"
ADD COLUMN "companyAppTitle" TEXT,
ADD COLUMN "companyTagline" TEXT;

UPDATE "SystemSetting"
SET "companyAppTitle" = COALESCE("companyAppTitle", "companyName", 'Payroll Management'),
    "companyTagline" = COALESCE("companyTagline", 'Payroll & Attendance Management');

-- Company identity is vendor-owned. Remove the earlier tenant ADMIN default
-- while preserving SUPER_ADMIN ownership.
DELETE FROM "RolePermission" AS role_permission
USING "RoleDefinition" AS role_definition, "Permission" AS permission
WHERE role_permission."roleId" = role_definition."id"
  AND role_permission."permissionId" = permission."id"
  AND permission."key" = 'company.manage'
  AND role_definition."code" <> 'SUPER_ADMIN';
