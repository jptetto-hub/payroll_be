-- Stage 2 additive multi-user foundation.
-- Existing Employee-based login remains intact; this migration adds the new
-- application-user and action-permission layer beside it.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PermissionEffect" AS ENUM ('ALLOW', 'DENY');

-- CreateEnum
CREATE TYPE "AttendanceWorkflowStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'LOCKED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- ExtendEnum
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'HR_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ATTENDANCE_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'PAYROLL_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MANAGEMENT_VIEWER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'EMPLOYEE_USER';

-- ExtendEnum
ALTER TYPE "PayrollStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE "PayrollStatus" ADD VALUE IF NOT EXISTS 'CALCULATED';
ALTER TYPE "PayrollStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "PayrollStatus" ADD VALUE IF NOT EXISTS 'REVERSED';

-- CreateTable
CREATE TABLE "AppUser" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "legacyRole" "Role" NOT NULL DEFAULT 'USER',
    "lastLoginAt" TIMESTAMP(3),
    "lastPasswordChangeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleDefinition" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRoleAssignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPermissionAssignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "effect" "PermissionEffect" NOT NULL DEFAULT 'ALLOW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermissionAssignment_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "SalaryHistory"
ADD COLUMN "createdByUserId" TEXT,
ADD COLUMN "updatedByUserId" TEXT,
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Attendance"
ADD COLUMN "workflowStatus" "AttendanceWorkflowStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "createdByUserId" TEXT,
ADD COLUMN "updatedByUserId" TEXT,
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "rejectedByUserId" TEXT,
ADD COLUMN "rejectedAt" TIMESTAMP(3),
ADD COLUMN "rejectionReason" TEXT,
ADD COLUMN "lockedByUserId" TEXT,
ADD COLUMN "lockedAt" TIMESTAMP(3);

-- Preserve visible workflow semantics for already payroll-locked attendance.
UPDATE "Attendance"
SET "workflowStatus" = 'LOCKED',
    "lockedAt" = COALESCE("updatedAt", "createdAt")
WHERE "lockedByPayrollId" IS NOT NULL;

-- AlterTable
ALTER TABLE "AttendanceRequest"
ADD COLUMN "rejectedByUserId" TEXT,
ADD COLUMN "rejectedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AdvancePayment"
ADD COLUMN "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN "createdByUserId" TEXT,
ADD COLUMN "updatedByUserId" TEXT,
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "rejectedByUserId" TEXT,
ADD COLUMN "rejectedAt" TIMESTAMP(3),
ADD COLUMN "rejectionReason" TEXT;

-- AlterTable
ALTER TABLE "Payroll"
ADD COLUMN "recalculatedByUserId" TEXT,
ADD COLUMN "generatedByUserId" TEXT,
ADD COLUMN "generatedAt" TIMESTAMP(3),
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "paidByUserId" TEXT,
ADD COLUMN "paidAt" TIMESTAMP(3),
ADD COLUMN "cancelledByUserId" TEXT,
ADD COLUMN "reversedByUserId" TEXT,
ADD COLUMN "reversedAt" TIMESTAMP(3),
ADD COLUMN "reverseReason" TEXT;

UPDATE "Payroll"
SET "generatedAt" = "createdAt"
WHERE "generatedAt" IS NULL;

UPDATE "Payroll"
SET "paidAt" = COALESCE("updatedAt", "createdAt")
WHERE "status" = 'PAID' AND "paidAt" IS NULL;

-- AlterTable
ALTER TABLE "AdvanceManualDeduction"
ADD COLUMN "createdByUserId" TEXT,
ADD COLUMN "updatedByUserId" TEXT,
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED';

-- AlterTable
ALTER TABLE "Payslip"
ADD COLUMN "generatedByUserId" TEXT,
ADD COLUMN "downloadedByUserId" TEXT,
ADD COLUMN "downloadedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LedgerEntry"
ADD COLUMN "isSystemGenerated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "createdByUserId" TEXT,
ADD COLUMN "approvedByUserId" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "adjustmentReason" TEXT;

UPDATE "LedgerEntry"
SET "isSystemGenerated" = true
WHERE "payrollId" IS NOT NULL;

-- AlterTable
ALTER TABLE "AuditLog"
ADD COLUMN "appUserId" TEXT;

-- AlterTable
ALTER TABLE "AuditLogArchive"
ADD COLUMN "appUserId" TEXT;

-- Indexes and constraints for new tables.
CREATE UNIQUE INDEX "AppUser_phone_key" ON "AppUser"("phone");
CREATE INDEX "AppUser_employeeId_idx" ON "AppUser"("employeeId");
CREATE INDEX "AppUser_legacyRole_idx" ON "AppUser"("legacyRole");
CREATE INDEX "AppUser_status_idx" ON "AppUser"("status");
CREATE INDEX "AppUser_status_legacyRole_idx" ON "AppUser"("status", "legacyRole");
CREATE INDEX "AppUser_name_idx" ON "AppUser"("name");
CREATE INDEX "AppUser_createdAt_idx" ON "AppUser"("createdAt");

CREATE UNIQUE INDEX "RoleDefinition_code_key" ON "RoleDefinition"("code");
CREATE INDEX "RoleDefinition_isSystem_idx" ON "RoleDefinition"("isSystem");
CREATE INDEX "RoleDefinition_isActive_idx" ON "RoleDefinition"("isActive");
CREATE INDEX "RoleDefinition_createdAt_idx" ON "RoleDefinition"("createdAt");

CREATE UNIQUE INDEX "Permission_key_key" ON "Permission"("key");
CREATE INDEX "Permission_module_idx" ON "Permission"("module");
CREATE INDEX "Permission_action_idx" ON "Permission"("action");
CREATE INDEX "Permission_module_action_idx" ON "Permission"("module", "action");
CREATE INDEX "Permission_isSystem_idx" ON "Permission"("isSystem");

CREATE UNIQUE INDEX "UserRoleAssignment_userId_roleId_key" ON "UserRoleAssignment"("userId", "roleId");
CREATE INDEX "UserRoleAssignment_userId_idx" ON "UserRoleAssignment"("userId");
CREATE INDEX "UserRoleAssignment_roleId_idx" ON "UserRoleAssignment"("roleId");
CREATE INDEX "UserRoleAssignment_createdAt_idx" ON "UserRoleAssignment"("createdAt");

CREATE UNIQUE INDEX "RolePermission_roleId_permissionId_key" ON "RolePermission"("roleId", "permissionId");
CREATE INDEX "RolePermission_roleId_idx" ON "RolePermission"("roleId");
CREATE INDEX "RolePermission_permissionId_idx" ON "RolePermission"("permissionId");
CREATE INDEX "RolePermission_createdAt_idx" ON "RolePermission"("createdAt");

CREATE UNIQUE INDEX "UserPermissionAssignment_userId_permissionId_key" ON "UserPermissionAssignment"("userId", "permissionId");
CREATE INDEX "UserPermissionAssignment_userId_idx" ON "UserPermissionAssignment"("userId");
CREATE INDEX "UserPermissionAssignment_permissionId_idx" ON "UserPermissionAssignment"("permissionId");
CREATE INDEX "UserPermissionAssignment_effect_idx" ON "UserPermissionAssignment"("effect");
CREATE INDEX "UserPermissionAssignment_createdAt_idx" ON "UserPermissionAssignment"("createdAt");

-- Indexes for additive actor/workflow fields.
CREATE INDEX "SalaryHistory_createdByUserId_idx" ON "SalaryHistory"("createdByUserId");
CREATE INDEX "SalaryHistory_updatedByUserId_idx" ON "SalaryHistory"("updatedByUserId");
CREATE INDEX "SalaryHistory_approvedByUserId_idx" ON "SalaryHistory"("approvedByUserId");

CREATE INDEX "Attendance_workflowStatus_idx" ON "Attendance"("workflowStatus");
CREATE INDEX "Attendance_employeeId_date_version_idx" ON "Attendance"("employeeId", "date", "version");
CREATE INDEX "Attendance_createdByUserId_idx" ON "Attendance"("createdByUserId");
CREATE INDEX "Attendance_updatedByUserId_idx" ON "Attendance"("updatedByUserId");
CREATE INDEX "Attendance_approvedByUserId_idx" ON "Attendance"("approvedByUserId");
CREATE INDEX "Attendance_rejectedByUserId_idx" ON "Attendance"("rejectedByUserId");
CREATE INDEX "Attendance_lockedByUserId_idx" ON "Attendance"("lockedByUserId");

CREATE INDEX "AttendanceRequest_rejectedByUserId_idx" ON "AttendanceRequest"("rejectedByUserId");

CREATE INDEX "AdvancePayment_approvalStatus_idx" ON "AdvancePayment"("approvalStatus");
CREATE INDEX "AdvancePayment_createdByUserId_idx" ON "AdvancePayment"("createdByUserId");
CREATE INDEX "AdvancePayment_updatedByUserId_idx" ON "AdvancePayment"("updatedByUserId");
CREATE INDEX "AdvancePayment_approvedByUserId_idx" ON "AdvancePayment"("approvedByUserId");
CREATE INDEX "AdvancePayment_rejectedByUserId_idx" ON "AdvancePayment"("rejectedByUserId");

CREATE INDEX "Payroll_generatedByUserId_idx" ON "Payroll"("generatedByUserId");
CREATE INDEX "Payroll_approvedByUserId_idx" ON "Payroll"("approvedByUserId");
CREATE INDEX "Payroll_paidByUserId_idx" ON "Payroll"("paidByUserId");
CREATE INDEX "Payroll_cancelledByUserId_idx" ON "Payroll"("cancelledByUserId");
CREATE INDEX "Payroll_reversedByUserId_idx" ON "Payroll"("reversedByUserId");
CREATE INDEX "Payroll_recalculatedByUserId_idx" ON "Payroll"("recalculatedByUserId");

CREATE INDEX "AdvanceManualDeduction_createdByUserId_idx" ON "AdvanceManualDeduction"("createdByUserId");
CREATE INDEX "AdvanceManualDeduction_updatedByUserId_idx" ON "AdvanceManualDeduction"("updatedByUserId");
CREATE INDEX "AdvanceManualDeduction_approvedByUserId_idx" ON "AdvanceManualDeduction"("approvedByUserId");
CREATE INDEX "AdvanceManualDeduction_approvalStatus_idx" ON "AdvanceManualDeduction"("approvalStatus");

CREATE INDEX "Payslip_generatedByUserId_idx" ON "Payslip"("generatedByUserId");
CREATE INDEX "Payslip_downloadedByUserId_idx" ON "Payslip"("downloadedByUserId");

CREATE INDEX "LedgerEntry_isSystemGenerated_idx" ON "LedgerEntry"("isSystemGenerated");
CREATE INDEX "LedgerEntry_createdByUserId_idx" ON "LedgerEntry"("createdByUserId");
CREATE INDEX "LedgerEntry_approvedByUserId_idx" ON "LedgerEntry"("approvedByUserId");
CREATE INDEX "LedgerEntry_payrollId_type_referenceId_idx" ON "LedgerEntry"("payrollId", "type", "referenceId");

CREATE INDEX "AuditLog_appUserId_idx" ON "AuditLog"("appUserId");
CREATE INDEX "AuditLogArchive_appUserId_idx" ON "AuditLogArchive"("appUserId");

-- Foreign keys for new identity and permission tables only. Actor columns stay
-- nullable and unenforced during compatibility rollout so historical data and
-- old Employee-based audit references are not invalidated.
ALTER TABLE "AppUser" ADD CONSTRAINT "AppUser_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "UserRoleAssignment" ADD CONSTRAINT "UserRoleAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserRoleAssignment" ADD CONSTRAINT "UserRoleAssignment_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "RoleDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "RoleDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPermissionAssignment" ADD CONSTRAINT "UserPermissionAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPermissionAssignment" ADD CONSTRAINT "UserPermissionAssignment_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed system role definitions.
INSERT INTO "RoleDefinition" ("id", "code", "name", "description", "isSystem", "isActive", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'SUPER_ADMIN', 'Super Admin', 'Full system access.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ADMIN', 'Admin', 'Existing administrator role with operational access.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'USER', 'User', 'Legacy employee self-service role.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'HR_MANAGER', 'HR Manager', 'Employee profile and attendance workflow access without default payroll visibility.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ATTENDANCE_MANAGER', 'Attendance Manager', 'Attendance operations access without default payroll visibility.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'PAYROLL_MANAGER', 'Payroll Manager', 'Payroll, salary, payslip, and deduction operations access.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ACCOUNTANT', 'Accountant', 'Finance, ledger, advance settlement, and payroll payment visibility.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'MANAGEMENT_VIEWER', 'Management Viewer', 'Read-only management reporting role.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'EMPLOYEE_USER', 'Employee User', 'Employee self-service role linked to a payroll employee.', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- Seed action-level permissions.
INSERT INTO "Permission" ("id", "key", "module", "action", "description", "isSystem", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'dashboard.view', 'dashboard', 'view', 'View dashboard.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'employee.view', 'employee', 'view', 'View employees.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'employee.create', 'employee', 'create', 'Create employees.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'employee.edit', 'employee', 'edit', 'Edit employees.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'employee.deactivate', 'employee', 'deactivate', 'Activate or deactivate employees.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'employee.delete', 'employee', 'delete', 'Delete employees.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.view_all', 'attendance', 'view_all', 'View all attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.view_own', 'attendance', 'view_own', 'View own attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.create', 'attendance', 'create', 'Create attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.edit', 'attendance', 'edit', 'Edit attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.delete', 'attendance', 'delete', 'Delete attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.approve', 'attendance', 'approve', 'Approve attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.reject', 'attendance', 'reject', 'Reject attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.lock', 'attendance', 'lock', 'Lock attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'attendance.reopen', 'attendance', 'reopen', 'Reopen locked attendance.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary.view', 'salary', 'view', 'View salary history and salary values.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary.create', 'salary', 'create', 'Create salary revisions.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary.edit', 'salary', 'edit', 'Edit salary revisions.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'salary.delete', 'salary', 'delete', 'Delete salary revisions.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'advance.view', 'advance', 'view', 'View advances.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'advance.create', 'advance', 'create', 'Create advances.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'advance.edit', 'advance', 'edit', 'Edit advances.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'advance.approve', 'advance', 'approve', 'Approve advances.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'advance.delete', 'advance', 'delete', 'Delete advances.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.view', 'payroll', 'view', 'View payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.generate', 'payroll', 'generate', 'Generate payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.approve', 'payroll', 'approve', 'Approve payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.mark_paid', 'payroll', 'mark_paid', 'Mark payroll paid.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.cancel', 'payroll', 'cancel', 'Cancel payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.reverse', 'payroll', 'reverse', 'Reverse payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payroll.recalculate', 'payroll', 'recalculate', 'Recalculate payroll.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payslip.view', 'payslip', 'view', 'View payslips.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payslip.download', 'payslip', 'download', 'Download payslips.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'payslip.generate', 'payslip', 'generate', 'Generate payslips.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ledger.view', 'ledger', 'view', 'View ledger.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ledger.adjust', 'ledger', 'adjust', 'Create ledger adjustments.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ledger.export', 'ledger', 'export', 'Export ledger.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'report.view', 'report', 'view', 'View reports.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'report.export', 'report', 'export', 'Export reports.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'audit.view', 'audit', 'view', 'View audit logs.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'user.view', 'user', 'view', 'View application users.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'user.create', 'user', 'create', 'Create application users.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'user.edit', 'user', 'edit', 'Edit application users.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'user.deactivate', 'user', 'deactivate', 'Activate or deactivate application users.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'user.reset_password', 'user', 'reset_password', 'Reset user passwords.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'role.manage', 'role', 'manage', 'Manage roles.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'permission.manage', 'permission', 'manage', 'Manage permissions.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'settings.manage', 'settings', 'manage', 'Manage settings.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'backup.manage', 'backup', 'manage', 'Manage backups.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'scheduler.manage', 'scheduler', 'manage', 'Manage scheduler.', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Assign role defaults. SUPER_ADMIN receives all permissions.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
CROSS JOIN "Permission" p
WHERE rd."code" = 'SUPER_ADMIN'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- ADMIN preserves broad existing operational permissions but not Super Admin-only controls.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view',
  'employee.view', 'employee.create', 'employee.edit', 'employee.deactivate',
  'attendance.view_all', 'attendance.create', 'attendance.edit', 'attendance.approve', 'attendance.reject', 'attendance.lock',
  'salary.view', 'salary.create',
  'advance.view', 'advance.create', 'advance.edit', 'advance.approve',
  'payroll.view', 'payroll.generate',
  'payslip.view', 'payslip.download', 'payslip.generate',
  'ledger.view', 'ledger.export',
  'report.view', 'report.export',
  'audit.view',
  'settings.manage'
)
WHERE rd."code" = 'ADMIN'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Legacy USER and EMPLOYEE_USER self-service defaults.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view',
  'attendance.view_own',
  'advance.view',
  'payslip.view',
  'payslip.download',
  'ledger.view'
)
WHERE rd."code" IN ('USER', 'EMPLOYEE_USER')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- New role defaults.
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view', 'employee.view', 'employee.create', 'employee.edit', 'employee.deactivate',
  'attendance.view_all', 'attendance.create', 'attendance.edit', 'attendance.approve', 'attendance.reject'
)
WHERE rd."code" = 'HR_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view', 'attendance.view_all', 'attendance.create', 'attendance.edit', 'attendance.approve', 'attendance.reject'
)
WHERE rd."code" = 'ATTENDANCE_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view', 'salary.view', 'salary.create', 'salary.edit',
  'advance.view', 'advance.approve',
  'payroll.view', 'payroll.generate', 'payroll.approve', 'payroll.mark_paid', 'payroll.recalculate',
  'payslip.view', 'payslip.download', 'payslip.generate',
  'ledger.view', 'report.view', 'report.export'
)
WHERE rd."code" = 'PAYROLL_MANAGER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view', 'advance.view', 'advance.approve',
  'payroll.view', 'payroll.mark_paid',
  'payslip.view', 'payslip.download',
  'ledger.view', 'ledger.adjust', 'ledger.export',
  'report.view', 'report.export'
)
WHERE rd."code" = 'ACCOUNTANT'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, rd."id", p."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" rd
JOIN "Permission" p ON p."key" IN (
  'dashboard.view', 'attendance.view_all', 'payroll.view', 'ledger.view', 'report.view'
)
WHERE rd."code" = 'MANAGEMENT_VIEWER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Backfill AppUser rows from existing Employee login rows. Password hashes are
-- copied as-is so existing passwords remain valid once auth dual-read is enabled.
INSERT INTO "AppUser" ("id", "employeeId", "name", "email", "phone", "password", "status", "legacyRole", "createdAt", "updatedAt")
SELECT
  gen_random_uuid()::text,
  e."id",
  e."name",
  e."email",
  e."phone",
  e."password",
  e."status"::text::"UserStatus",
  e."role",
  e."createdAt",
  e."updatedAt"
FROM "Employee" e
WHERE NOT EXISTS (
  SELECT 1 FROM "AppUser" u WHERE u."phone" = e."phone"
);

-- Assign each backfilled user their legacy role definition.
INSERT INTO "UserRoleAssignment" ("id", "userId", "roleId", "createdAt")
SELECT gen_random_uuid()::text, u."id", rd."id", CURRENT_TIMESTAMP
FROM "AppUser" u
JOIN "RoleDefinition" rd ON rd."code" = u."legacyRole"::text
ON CONFLICT ("userId", "roleId") DO NOTHING;

-- Backfill new audit user references where historical AuditLog.userId pointed
-- to an Employee with a newly-created AppUser.
UPDATE "AuditLog" al
SET "appUserId" = u."id"
FROM "AppUser" u
WHERE al."userId" = u."employeeId"
  AND al."appUserId" IS NULL;

UPDATE "AuditLogArchive" ala
SET "appUserId" = u."id"
FROM "AppUser" u
WHERE ala."userId" = u."employeeId"
  AND ala."appUserId" IS NULL;

