-- SaaS tenant-runtime foundation.
-- Each tenant database stores one company profile. Cross-company isolation is
-- provided by a separate database and R2 prefix per company.

CREATE TYPE "AttendanceMode" AS ENUM ('MANUAL', 'BIOMETRIC');
CREATE TYPE "SalaryStructureMode" AS ENUM ('DISABLED', 'OPTIONAL', 'REQUIRED');
CREATE TYPE "SalaryComponentType" AS ENUM ('EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION', 'INFORMATION');
CREATE TYPE "SalaryComponentCalculationType" AS ENUM ('FIXED', 'PERCENTAGE_OF_BASE');

ALTER TABLE "SystemSetting"
ADD COLUMN "companyName" TEXT,
ADD COLUMN "companyLegalName" TEXT,
ADD COLUMN "companySlug" TEXT,
ADD COLUMN "companyCode" TEXT,
ADD COLUMN "registrationNumber" TEXT,
ADD COLUMN "taxIdentificationNumber" TEXT,
ADD COLUMN "payrollContactEmail" TEXT,
ADD COLUMN "payrollContactPhone" TEXT,
ADD COLUMN "addressLine1" TEXT,
ADD COLUMN "addressLine2" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "postalCode" TEXT,
ADD COLUMN "country" TEXT NOT NULL DEFAULT 'India',
ADD COLUMN "currencyCode" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN "companyLogoUrl" TEXT,
ADD COLUMN "advancesEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "attendanceMode" "AttendanceMode" NOT NULL DEFAULT 'MANUAL',
ADD COLUMN "salaryStructureMode" "SalaryStructureMode" NOT NULL DEFAULT 'OPTIONAL',
ADD COLUMN "setupCompletedAt" TIMESTAMP(3);

-- Preserve the current installation as an already-onboarded tenant. Empty
-- tenant databases have no SystemSetting row and must complete onboarding in
-- Settings before the first payroll is generated.
UPDATE "SystemSetting"
SET "companyName" = COALESCE("companyName", 'Shobika Hydraulics'),
    "companyLegalName" = COALESCE("companyLegalName", 'Shobika Hydraulics'),
    "companySlug" = COALESCE("companySlug", 'shobika-hydraulics'),
    "companyCode" = COALESCE("companyCode", 'SH'),
    "setupCompletedAt" = COALESCE("setupCompletedAt", CURRENT_TIMESTAMP);

CREATE TABLE "SalaryStructure" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalaryStructure_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalaryStructureComponent" (
  "id" TEXT NOT NULL,
  "salaryStructureId" TEXT NOT NULL,
  "parentId" TEXT,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "componentType" "SalaryComponentType" NOT NULL,
  "calculationType" "SalaryComponentCalculationType" NOT NULL,
  "value" DECIMAL(12,4) NOT NULL DEFAULT 0,
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "isTaxable" BOOLEAN NOT NULL DEFAULT false,
  "affectsGross" BOOLEAN NOT NULL DEFAULT true,
  "affectsNet" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalaryStructureComponent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Employee" ADD COLUMN "salaryStructureId" TEXT;

CREATE UNIQUE INDEX "SalaryStructure_code_key" ON "SalaryStructure"("code");
CREATE INDEX "SalaryStructure_isActive_idx" ON "SalaryStructure"("isActive");
CREATE INDEX "SalaryStructure_name_idx" ON "SalaryStructure"("name");
CREATE INDEX "SalaryStructure_createdAt_idx" ON "SalaryStructure"("createdAt");
CREATE UNIQUE INDEX "SalaryStructureComponent_salaryStructureId_code_key"
  ON "SalaryStructureComponent"("salaryStructureId", "code");
CREATE INDEX "SalaryStructureComponent_salaryStructureId_displayOrder_idx"
  ON "SalaryStructureComponent"("salaryStructureId", "displayOrder");
CREATE INDEX "SalaryStructureComponent_parentId_idx" ON "SalaryStructureComponent"("parentId");
CREATE INDEX "SalaryStructureComponent_componentType_idx" ON "SalaryStructureComponent"("componentType");
CREATE INDEX "Employee_salaryStructureId_idx" ON "Employee"("salaryStructureId");

ALTER TABLE "SalaryStructureComponent"
ADD CONSTRAINT "SalaryStructureComponent_salaryStructureId_fkey"
FOREIGN KEY ("salaryStructureId") REFERENCES "SalaryStructure"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SalaryStructureComponent"
ADD CONSTRAINT "SalaryStructureComponent_parentId_fkey"
FOREIGN KEY ("parentId") REFERENCES "SalaryStructureComponent"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Employee"
ADD CONSTRAINT "Employee_salaryStructureId_fkey"
FOREIGN KEY ("salaryStructureId") REFERENCES "SalaryStructure"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Permission" (
  "id", "key", "module", "action", "description", "isSystem", "createdAt", "updatedAt"
)
VALUES
  (gen_random_uuid()::text, 'company.view', 'company', 'view', 'View company profile and enabled product modules.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'company.manage', 'company', 'manage', 'Manage company profile and product module settings.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary_structure.view', 'salary_structure', 'view', 'View salary structures and employee assignments.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary_structure.manage', 'salary_structure', 'manage', 'Create and maintain salary structures.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'role.view', 'role', 'view', 'View assignable tenant roles.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'role.assign', 'role', 'assign', 'Assign approved roles to tenant users.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- SUPER_ADMIN keeps every permission. ADMIN owns tenant operations and can
-- assign approved roles, but never receives backup or permission-definition
-- administration through these defaults.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" = 'SUPER_ADMIN'
  AND permission."key" IN ('company.view', 'company.manage', 'salary_structure.view', 'salary_structure.manage', 'role.view', 'role.assign')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" = 'ADMIN'
  AND permission."key" IN (
    'company.view', 'company.manage',
    'salary_structure.view', 'salary_structure.manage',
    'role.view', 'role.assign',
    'user.view', 'user.create', 'user.edit', 'user.deactivate', 'user.reset_password'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role_definition."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" AS role_definition
CROSS JOIN "Permission" AS permission
WHERE role_definition."code" IN ('HR_MANAGER', 'PAYROLL_MANAGER', 'ACCOUNTANT', 'MANAGEMENT_VIEWER')
  AND permission."key" IN ('company.view', 'salary_structure.view')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
