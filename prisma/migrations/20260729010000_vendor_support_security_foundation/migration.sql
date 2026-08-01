-- Vendor identities live only in payroll_control. Tenant databases retain
-- immutable actor snapshots on audit entries, never vendor login records.
CREATE TYPE "AuditActorType" AS ENUM ('TENANT_USER', 'VENDOR_SUPPORT', 'SYSTEM');

ALTER TABLE "SystemSetting" DROP COLUMN IF EXISTS "rolePermissions";
ALTER TABLE "SystemSetting" ADD COLUMN "requireAdminMfa" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "AppUser"
  ADD COLUMN "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecretEncrypted" TEXT,
  ADD COLUMN "mfaPendingSecretEncrypted" TEXT,
  ADD COLUMN "mfaPendingExpiresAt" TIMESTAMP(3);

CREATE TABLE "AuthSessionRecord" (
  id TEXT PRIMARY KEY,
  "appUserId" TEXT,
  "externalActorId" TEXT,
  "actorType" "AuditActorType" NOT NULL DEFAULT 'TENANT_USER',
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "deviceInfo" TEXT,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthSessionRecord_appUserId_fkey" FOREIGN KEY ("appUserId") REFERENCES "AppUser"(id) ON DELETE CASCADE
);
CREATE INDEX "AuthSessionRecord_appUserId_revokedAt_expiresAt_idx" ON "AuthSessionRecord"("appUserId", "revokedAt", "expiresAt");
CREATE INDEX "AuthSessionRecord_externalActorId_revokedAt_expiresAt_idx" ON "AuthSessionRecord"("externalActorId", "revokedAt", "expiresAt");
CREATE INDEX "AuthSessionRecord_lastSeenAt_idx" ON "AuthSessionRecord"("lastSeenAt");

CREATE TABLE "PasswordResetToken" (
  id TEXT PRIMARY KEY,
  "appUserId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "requestedIp" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_appUserId_fkey" FOREIGN KEY ("appUserId") REFERENCES "AppUser"(id) ON DELETE CASCADE
);
CREATE INDEX "PasswordResetToken_appUserId_expiresAt_idx" ON "PasswordResetToken"("appUserId", "expiresAt");

CREATE TABLE "NotificationOutbox" (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  template TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "NotificationOutbox_status_availableAt_idx" ON "NotificationOutbox"(status, "availableAt");

ALTER TABLE "AuditLog"
  ADD COLUMN "actorType" "AuditActorType" NOT NULL DEFAULT 'TENANT_USER',
  ADD COLUMN "externalActorId" TEXT,
  ADD COLUMN "actorDisplayName" TEXT,
  ADD COLUMN "supportSessionId" TEXT,
  ADD COLUMN "previousHash" TEXT,
  ADD COLUMN "entryHash" TEXT;

ALTER TABLE "AuditLogArchive"
  ADD COLUMN "actorType" "AuditActorType" NOT NULL DEFAULT 'TENANT_USER',
  ADD COLUMN "externalActorId" TEXT,
  ADD COLUMN "actorDisplayName" TEXT,
  ADD COLUMN "supportSessionId" TEXT,
  ADD COLUMN "previousHash" TEXT,
  ADD COLUMN "entryHash" TEXT;

CREATE UNIQUE INDEX "AuditLog_entryHash_key" ON "AuditLog"("entryHash");
CREATE INDEX "AuditLog_actorType_externalActorId_createdAt_idx"
  ON "AuditLog"("actorType", "externalActorId", "createdAt");
CREATE INDEX "AuditLog_supportSessionId_idx" ON "AuditLog"("supportSessionId");
CREATE INDEX "AuditLogArchive_actorType_externalActorId_idx"
  ON "AuditLogArchive"("actorType", "externalActorId");
CREATE INDEX "AuditLogArchive_supportSessionId_idx"
  ON "AuditLogArchive"("supportSessionId");

-- Remove legacy vendor shadow identities without touching company employees.
UPDATE "AuditLog" audit
SET "actorType" = 'VENDOR_SUPPORT',
    "externalActorId" = COALESCE(audit."externalActorId", audit."appUserId", audit."userId"),
    "actorDisplayName" = COALESCE(
      audit."actorDisplayName",
      (SELECT name FROM "AppUser" WHERE id = audit."appUserId"),
      (SELECT name FROM "Employee" WHERE id = audit."userId"),
      'Legacy Vendor Super Admin'
    ),
    "userId" = NULL,
    "appUserId" = NULL,
    "employeeId" = NULL
WHERE audit."appUserId" IN (
        SELECT id FROM "AppUser" WHERE phone LIKE 'vendor:%' OR "legacyRole" = 'SUPER_ADMIN'
      )
   OR audit."userId" IN (
        SELECT id FROM "Employee"
        WHERE "employeeCode" LIKE 'VENDOR-%' OR "employeeCode" = 'PLATFORM-OWNER' OR role = 'SUPER_ADMIN'
      )
   OR audit."employeeId" IN (
        SELECT id FROM "Employee"
        WHERE "employeeCode" LIKE 'VENDOR-%' OR "employeeCode" = 'PLATFORM-OWNER' OR role = 'SUPER_ADMIN'
      );

DELETE FROM "UserRoleAssignment"
WHERE "userId" IN (
  SELECT id FROM "AppUser"
  WHERE phone LIKE 'vendor:%' OR "legacyRole" = 'SUPER_ADMIN'
);
DELETE FROM "UserPermissionAssignment"
WHERE "userId" IN (
  SELECT id FROM "AppUser"
  WHERE phone LIKE 'vendor:%' OR "legacyRole" = 'SUPER_ADMIN'
);
DELETE FROM "AppUser"
WHERE phone LIKE 'vendor:%' OR "legacyRole" = 'SUPER_ADMIN';
DELETE FROM "Employee"
WHERE "employeeCode" LIKE 'VENDOR-%'
   OR "employeeCode" = 'PLATFORM-OWNER'
   OR role = 'SUPER_ADMIN';
DELETE FROM "RolePermission"
WHERE "roleId" IN (SELECT id FROM "RoleDefinition" WHERE code = 'SUPER_ADMIN');
DELETE FROM "RoleDefinition" WHERE code = 'SUPER_ADMIN';

-- Merge the legacy USER role into EMPLOYEE_USER and remove the duplicate enum
-- value. Action permissions remain the only authorization source.
UPDATE "Employee" SET role = 'EMPLOYEE_USER' WHERE role = 'USER';
UPDATE "AppUser" SET "legacyRole" = 'EMPLOYEE_USER' WHERE "legacyRole" = 'USER';
INSERT INTO "RolePermission" (id, "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, employee_role.id, rp."permissionId", CURRENT_TIMESTAMP
FROM "RolePermission" rp
JOIN "RoleDefinition" legacy_role ON legacy_role.id = rp."roleId" AND legacy_role.code = 'USER'
JOIN "RoleDefinition" employee_role ON employee_role.code = 'EMPLOYEE_USER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
INSERT INTO "UserRoleAssignment" (id, "userId", "roleId", "createdAt")
SELECT gen_random_uuid()::text, ura."userId", employee_role.id, CURRENT_TIMESTAMP
FROM "UserRoleAssignment" ura
JOIN "RoleDefinition" legacy_role ON legacy_role.id = ura."roleId" AND legacy_role.code = 'USER'
JOIN "RoleDefinition" employee_role ON employee_role.code = 'EMPLOYEE_USER'
ON CONFLICT ("userId", "roleId") DO NOTHING;
DELETE FROM "UserRoleAssignment"
WHERE "roleId" IN (SELECT id FROM "RoleDefinition" WHERE code = 'USER');
DELETE FROM "RolePermission"
WHERE "roleId" IN (SELECT id FROM "RoleDefinition" WHERE code = 'USER');
DELETE FROM "RoleDefinition" WHERE code = 'USER';

ALTER TABLE "Employee" ALTER COLUMN role DROP DEFAULT;
ALTER TABLE "AppUser" ALTER COLUMN "legacyRole" DROP DEFAULT;
CREATE TYPE "Role_v2" AS ENUM (
  'ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'ATTENDANCE_MANAGER',
  'PAYROLL_MANAGER', 'ACCOUNTANT', 'MANAGEMENT_VIEWER', 'EMPLOYEE_USER'
);
ALTER TABLE "Employee" ALTER COLUMN role TYPE "Role_v2" USING (role::text::"Role_v2");
ALTER TABLE "AppUser" ALTER COLUMN "legacyRole" TYPE "Role_v2" USING ("legacyRole"::text::"Role_v2");
DROP TYPE "Role";
ALTER TYPE "Role_v2" RENAME TO "Role";
ALTER TABLE "Employee" ALTER COLUMN role SET DEFAULT 'EMPLOYEE_USER';
ALTER TABLE "AppUser" ALTER COLUMN "legacyRole" SET DEFAULT 'EMPLOYEE_USER';

CREATE OR REPLACE FUNCTION prevent_tenant_audit_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'tenant audit logs are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tenant_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_tenant_audit_mutation();
