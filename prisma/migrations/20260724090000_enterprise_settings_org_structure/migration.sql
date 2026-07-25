-- Enterprise settings, retention/backup policy, and structured organization data.

CREATE TYPE "DateSelectionMode" AS ENUM ('DEFAULT', 'CUSTOM');

ALTER TABLE "SystemSetting"
ADD COLUMN "dateSelectionMode" "DateSelectionMode" NOT NULL DEFAULT 'DEFAULT',
ADD COLUMN "auditLogRetentionDays" INTEGER,
ADD COLUMN "schedulerRetentionDays" INTEGER,
ADD COLUMN "retentionAutoCleanupEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "remoteBackupDeleteEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "backupAutoEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "dailyBackupRetention" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "weeklyBackupRetention" INTEGER NOT NULL DEFAULT 6,
ADD COLUMN "monthlyBackupRetention" INTEGER NOT NULL DEFAULT 4;

CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Designation" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "parentDesignationId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Designation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Employee"
ADD COLUMN "departmentId" TEXT,
ADD COLUMN "designationId" TEXT;

CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");
CREATE INDEX "Department_isActive_idx" ON "Department"("isActive");
CREATE INDEX "Department_name_idx" ON "Department"("name");
CREATE UNIQUE INDEX "Designation_departmentId_name_key" ON "Designation"("departmentId", "name");
CREATE INDEX "Designation_departmentId_idx" ON "Designation"("departmentId");
CREATE INDEX "Designation_parentDesignationId_idx" ON "Designation"("parentDesignationId");
CREATE INDEX "Designation_isActive_idx" ON "Designation"("isActive");
CREATE INDEX "Designation_name_idx" ON "Designation"("name");
CREATE INDEX "Employee_departmentId_idx" ON "Employee"("departmentId");
CREATE INDEX "Employee_designationId_idx" ON "Employee"("designationId");

ALTER TABLE "Designation"
ADD CONSTRAINT "Designation_departmentId_fkey"
FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Designation"
ADD CONSTRAINT "Designation_parentDesignationId_fkey"
FOREIGN KEY ("parentDesignationId") REFERENCES "Designation"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Employee"
ADD CONSTRAINT "Employee_departmentId_fkey"
FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Employee"
ADD CONSTRAINT "Employee_designationId_fkey"
FOREIGN KEY ("designationId") REFERENCES "Designation"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve all legacy employee values while linking them to the new master data.
INSERT INTO "Department" ("id", "name", "updatedAt")
SELECT gen_random_uuid()::text, normalized.name, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT btrim("department") AS name
  FROM "Employee"
  WHERE "department" IS NOT NULL AND btrim("department") <> ''
) AS normalized
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "Designation" ("id", "departmentId", "name", "updatedAt")
SELECT gen_random_uuid()::text, department."id", normalized.designation, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT btrim("department") AS department, btrim("designation") AS designation
  FROM "Employee"
  WHERE "department" IS NOT NULL
    AND btrim("department") <> ''
    AND "designation" IS NOT NULL
    AND btrim("designation") <> ''
) AS normalized
JOIN "Department" AS department ON department."name" = normalized.department
ON CONFLICT ("departmentId", "name") DO NOTHING;

UPDATE "Employee" AS employee
SET "departmentId" = department."id"
FROM "Department" AS department
WHERE department."name" = btrim(employee."department");

UPDATE "Employee" AS employee
SET "designationId" = designation."id"
FROM "Designation" AS designation
WHERE designation."departmentId" = employee."departmentId"
  AND designation."name" = btrim(employee."designation");
