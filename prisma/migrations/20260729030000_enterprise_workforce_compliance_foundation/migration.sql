-- Enterprise workforce, scoped access, leave/shift, compliance and payment foundations.
CREATE TYPE "AccessScopeType" AS ENUM ('COMPANY', 'BRANCH', 'DEPARTMENT', 'LOCATION', 'SELF');
CREATE TYPE "AccrualFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'ANNUAL', 'NONE');
CREATE TYPE "PunchDirection" AS ENUM ('IN', 'OUT', 'UNKNOWN');
CREATE TYPE "PunchSource" AS ENUM ('BIOMETRIC', 'API', 'IMPORT', 'MANUAL');
CREATE TYPE "PunchStatus" AS ENUM ('PENDING', 'MATCHED', 'DUPLICATE', 'REJECTED');
CREATE TYPE "StatutoryRuleType" AS ENUM ('EPF', 'ESI', 'PT', 'LWF', 'TDS', 'STATUTORY_BONUS');
CREATE TYPE "RuleVersionStatus" AS ENUM ('DRAFT', 'REVIEWED', 'ACTIVE', 'RETIRED');
CREATE TYPE "PayrollRunType" AS ENUM ('REGULAR', 'OFF_CYCLE', 'FULL_AND_FINAL', 'ARREAR');
CREATE TYPE "PayAdjustmentType" AS ENUM ('ARREAR', 'RETROACTIVE_PAY', 'REIMBURSEMENT', 'CLAIM', 'BONUS', 'VARIABLE_PAY', 'RECOVERY');
CREATE TYPE "BankPaymentStatus" AS ENUM ('DRAFT', 'GENERATED', 'SUBMITTED', 'PROCESSED', 'FAILED', 'CANCELLED');

CREATE TABLE "Branch" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "stateCode" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Branch_name_idx" ON "Branch"("name");
CREATE INDEX "Branch_isActive_idx" ON "Branch"("isActive");

CREATE TABLE "WorkLocation" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "branchId" TEXT NOT NULL REFERENCES "Branch"("id") ON DELETE RESTRICT,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "timezone" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkLocation_branchId_name_key" UNIQUE ("branchId", "name")
);
CREATE INDEX "WorkLocation_branchId_idx" ON "WorkLocation"("branchId");
CREATE INDEX "WorkLocation_isActive_idx" ON "WorkLocation"("isActive");

ALTER TABLE "Employee"
  ADD COLUMN "branchId" TEXT,
  ADD COLUMN "locationId" TEXT,
  ADD COLUMN "managerId" TEXT,
  ADD COLUMN "exitDate" TIMESTAMP(3),
  ADD CONSTRAINT "Employee_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL,
  ADD CONSTRAINT "Employee_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "WorkLocation"("id") ON DELETE SET NULL,
  ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL;
CREATE INDEX "Employee_branchId_idx" ON "Employee"("branchId");
CREATE INDEX "Employee_locationId_idx" ON "Employee"("locationId");
CREATE INDEX "Employee_managerId_idx" ON "Employee"("managerId");

CREATE TABLE "AppUserScopeAssignment" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "userId" TEXT NOT NULL REFERENCES "AppUser"("id") ON DELETE CASCADE,
  "scopeType" "AccessScopeType" NOT NULL,
  "scopeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppUserScopeAssignment_user_scope_key" UNIQUE ("userId", "scopeType", "scopeId")
);
CREATE INDEX "AppUserScopeAssignment_userId_idx" ON "AppUserScopeAssignment"("userId");
CREATE INDEX "AppUserScopeAssignment_scope_idx" ON "AppUserScopeAssignment"("scopeType", "scopeId");

CREATE TABLE "LeaveType" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "paid" BOOLEAN NOT NULL DEFAULT true,
  "annualEntitlement" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "accrualFrequency" "AccrualFrequency" NOT NULL DEFAULT 'MONTHLY',
  "carryForwardEnabled" BOOLEAN NOT NULL DEFAULT false,
  "maxCarryForward" DECIMAL(6,2),
  "lopWhenExhausted" BOOLEAN NOT NULL DEFAULT true,
  "compOff" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "LeaveType_isActive_idx" ON "LeaveType"("isActive");

CREATE TABLE "LeaveBalance" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "leaveTypeId" TEXT NOT NULL REFERENCES "LeaveType"("id") ON DELETE CASCADE,
  "year" INTEGER NOT NULL,
  "opening" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "accrued" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "used" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "adjusted" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "carried" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeaveBalance_employee_type_year_key" UNIQUE ("employeeId", "leaveTypeId", "year")
);
CREATE INDEX "LeaveBalance_employee_year_idx" ON "LeaveBalance"("employeeId", "year");

CREATE TABLE "LeaveRequest" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "leaveTypeId" TEXT NOT NULL REFERENCES "LeaveType"("id") ON DELETE RESTRICT,
  "fromDate" TIMESTAMP(3) NOT NULL,
  "toDate" TIMESTAMP(3) NOT NULL,
  "days" DECIMAL(6,2) NOT NULL,
  "reason" TEXT,
  "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
  "reviewerId" TEXT REFERENCES "Employee"("id") ON DELETE SET NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewerNote" TEXT,
  "payrollId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "LeaveRequest_employee_dates_idx" ON "LeaveRequest"("employeeId", "fromDate", "toDate");
CREATE INDEX "LeaveRequest_status_date_idx" ON "LeaveRequest"("status", "fromDate");

CREATE TABLE "Holiday" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "locationId" TEXT REFERENCES "WorkLocation"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "optional" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Holiday_date_idx" ON "Holiday"("date");
CREATE INDEX "Holiday_location_date_idx" ON "Holiday"("locationId", "date");

CREATE TABLE "Shift" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "breakMinutes" INTEGER NOT NULL DEFAULT 0,
  "graceMinutes" INTEGER NOT NULL DEFAULT 0,
  "crossesMidnight" BOOLEAN NOT NULL DEFAULT false,
  "weeklyOffDays" JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Shift_isActive_idx" ON "Shift"("isActive");

CREATE TABLE "ShiftAssignment" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "shiftId" TEXT NOT NULL REFERENCES "Shift"("id") ON DELETE RESTRICT,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ShiftAssignment_employee_dates_idx" ON "ShiftAssignment"("employeeId", "effectiveFrom", "effectiveTo");
CREATE INDEX "ShiftAssignment_shiftId_idx" ON "ShiftAssignment"("shiftId");

CREATE TABLE "AttendancePunch" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "externalEventId" TEXT,
  "deviceId" TEXT,
  "punchedAt" TIMESTAMP(3) NOT NULL,
  "direction" "PunchDirection" NOT NULL,
  "source" "PunchSource" NOT NULL,
  "status" "PunchStatus" NOT NULL DEFAULT 'PENDING',
  "rawPayload" JSONB,
  "reconciledAt" TIMESTAMP(3),
  "attendanceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendancePunch_source_event_key" UNIQUE ("source", "externalEventId")
);
CREATE INDEX "AttendancePunch_employee_time_idx" ON "AttendancePunch"("employeeId", "punchedAt");
CREATE INDEX "AttendancePunch_status_time_idx" ON "AttendancePunch"("status", "punchedAt");

CREATE TABLE "AttendanceRegularization" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "attendanceDate" TIMESTAMP(3) NOT NULL,
  "requestedCheckIn" TIMESTAMP(3),
  "requestedCheckOut" TIMESTAMP(3),
  "reason" TEXT NOT NULL,
  "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
  "reviewerId" TEXT REFERENCES "Employee"("id") ON DELETE SET NULL,
  "reviewedAt" TIMESTAMP(3),
  "reviewerNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AttendanceRegularization_employee_date_idx" ON "AttendanceRegularization"("employeeId", "attendanceDate");
CREATE INDEX "AttendanceRegularization_status_date_idx" ON "AttendanceRegularization"("status", "attendanceDate");

ALTER TABLE "Payroll"
  ADD COLUMN "otherEarnings" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "statutoryDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "otherDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "statutoryBreakdown" JSONB,
  ADD COLUMN "payrollRunType" "PayrollRunType" NOT NULL DEFAULT 'REGULAR';
ALTER TABLE "Payslip"
  ADD COLUMN "statutoryBreakdown" JSONB,
  ADD COLUMN "otherEarnings" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "statutoryDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "otherDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE "StatutoryRuleVersion" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "ruleType" "StatutoryRuleType" NOT NULL,
  "jurisdiction" TEXT NOT NULL DEFAULT 'IN',
  "stateCode" TEXT,
  "version" INTEGER NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "formula" JSONB NOT NULL,
  "status" "RuleVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "createdBy" TEXT,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "checksum" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StatutoryRuleVersion_identity_key" UNIQUE ("ruleType", "jurisdiction", "stateCode", "version")
);
CREATE INDEX "StatutoryRuleVersion_active_idx" ON "StatutoryRuleVersion"("ruleType", "status", "effectiveFrom");

CREATE TABLE "EmployeeStatutoryProfile" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL UNIQUE REFERENCES "Employee"("id") ON DELETE CASCADE,
  "pan" TEXT,
  "uan" TEXT,
  "esiNumber" TEXT,
  "ptStateCode" TEXT,
  "taxRegime" TEXT,
  "pfEnabled" BOOLEAN NOT NULL DEFAULT false,
  "esiEnabled" BOOLEAN NOT NULL DEFAULT false,
  "ptEnabled" BOOLEAN NOT NULL DEFAULT false,
  "lwfEnabled" BOOLEAN NOT NULL DEFAULT false,
  "tdsEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "PayrollStatutoryLine" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "payrollId" TEXT NOT NULL REFERENCES "Payroll"("id") ON DELETE CASCADE,
  "ruleVersionId" TEXT NOT NULL REFERENCES "StatutoryRuleVersion"("id") ON DELETE RESTRICT,
  "ruleType" "StatutoryRuleType" NOT NULL,
  "employeeAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "employerAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "earningAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxableAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "calculation" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PayrollStatutoryLine_payroll_type_key" UNIQUE ("payrollId", "ruleType")
);
CREATE INDEX "PayrollStatutoryLine_rule_idx" ON "PayrollStatutoryLine"("ruleVersionId");

CREATE TABLE "PayAdjustment" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE CASCADE,
  "payrollId" TEXT REFERENCES "Payroll"("id") ON DELETE SET NULL,
  "type" "PayAdjustmentType" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "taxable" BOOLEAN NOT NULL DEFAULT true,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "description" TEXT NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "submittedBy" TEXT,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "evidenceUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PayAdjustment_employee_period_idx" ON "PayAdjustment"("employeeId", "periodStart", "periodEnd");
CREATE INDEX "PayAdjustment_status_period_idx" ON "PayAdjustment"("status", "periodStart");

CREATE TABLE "FullAndFinalSettlement" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT,
  "payrollId" TEXT UNIQUE REFERENCES "Payroll"("id") ON DELETE SET NULL,
  "lastWorkingDay" TIMESTAMP(3) NOT NULL,
  "payableDays" DECIMAL(6,2) NOT NULL,
  "noticeRecovery" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "leaveEncashment" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "gratuity" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "otherEarnings" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "otherDeductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "netPayable" DECIMAL(12,2) NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "FullAndFinal_employee_date_idx" ON "FullAndFinalSettlement"("employeeId", "lastWorkingDay");

CREATE TABLE "BankPaymentBatch" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "reference" TEXT NOT NULL UNIQUE,
  "paymentDate" TIMESTAMP(3) NOT NULL,
  "bankFormat" TEXT NOT NULL,
  "status" "BankPaymentStatus" NOT NULL DEFAULT 'DRAFT',
  "totalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "itemCount" INTEGER NOT NULL DEFAULT 0,
  "fileChecksum" TEXT,
  "generatedBy" TEXT,
  "generatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "BankPaymentBatch_date_status_idx" ON "BankPaymentBatch"("paymentDate", "status");

CREATE TABLE "BankPaymentItem" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "batchId" TEXT NOT NULL REFERENCES "BankPaymentBatch"("id") ON DELETE CASCADE,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT,
  "payrollId" TEXT NOT NULL REFERENCES "Payroll"("id") ON DELETE RESTRICT,
  "accountName" TEXT NOT NULL,
  "accountNumberEncrypted" TEXT NOT NULL,
  "ifsc" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" "BankPaymentStatus" NOT NULL DEFAULT 'DRAFT',
  "errorMessage" TEXT,
  CONSTRAINT "BankPaymentItem_batch_payroll_key" UNIQUE ("batchId", "payrollId")
);
CREATE INDEX "BankPaymentItem_employee_idx" ON "BankPaymentItem"("employeeId");
CREATE INDEX "BankPaymentItem_payroll_idx" ON "BankPaymentItem"("payrollId");

ALTER TABLE "SystemSetting"
  ADD COLUMN "leaveManagementEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "statutoryComplianceEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "biometricIntegrationEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "claimsEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SystemSetting" ALTER COLUMN "dailyBackupRetention" SET DEFAULT 7;
ALTER TABLE "SystemSetting" ALTER COLUMN "weeklyBackupRetention" SET DEFAULT 4;
ALTER TABLE "SystemSetting" ALTER COLUMN "monthlyBackupRetention" SET DEFAULT 12;
UPDATE "SystemSetting"
SET "dailyBackupRetention" = 7, "weeklyBackupRetention" = 4, "monthlyBackupRetention" = 12
WHERE "dailyBackupRetention" = 10 AND "weeklyBackupRetention" = 6 AND "monthlyBackupRetention" = 4;

INSERT INTO "Permission" ("id", "key", "module", "action", "description", "isSystem", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, p.key, p.module, p.action, p.description, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
 ('organization.scope.manage','organization','scope_manage','Manage branch, department and location access'),
 ('shift.manage','shift','manage','Manage shifts, rosters and holidays'),
 ('leave.view','leave','view','View leave records'),
 ('leave.request','leave','request','Request leave'),
 ('leave.manage','leave','manage','Manage leave policies and approvals'),
 ('attendance.request','attendance','request','Request attendance regularization'),
 ('attendance.punch.import','attendance','punch_import','Import and reconcile attendance punches'),
 ('compliance.manage','compliance','manage','Manage reviewed statutory rule versions'),
 ('pay_adjustment.manage','pay_adjustment','manage','Manage arrears, claims, bonus and variable pay'),
 ('bank_payment.manage','bank_payment','manage','Generate and manage bank payment batches')
) AS p(key,module,action,description)
ON CONFLICT ("key") DO UPDATE SET "module"=EXCLUDED."module", "action"=EXCLUDED."action", "description"=EXCLUDED."description", "updatedAt"=CURRENT_TIMESTAMP;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" role
CROSS JOIN "Permission" permission
WHERE role."code" = 'ADMIN'
  AND permission."key" NOT IN ('backup.manage','company.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid()::text, role."id", permission."id", CURRENT_TIMESTAMP
FROM "RoleDefinition" role
JOIN "Permission" permission ON permission."key" = ANY(
  CASE role."code"
    WHEN 'EMPLOYEE_USER' THEN ARRAY['leave.view','leave.request','attendance.request']
    WHEN 'HR_MANAGER' THEN ARRAY['organization.scope.manage','shift.manage','leave.view','leave.manage']
    WHEN 'ATTENDANCE_MANAGER' THEN ARRAY['shift.manage','leave.view','attendance.punch.import']
    WHEN 'PAYROLL_MANAGER' THEN ARRAY['leave.view','pay_adjustment.manage','compliance.manage']
    WHEN 'ACCOUNTANT' THEN ARRAY['compliance.manage','pay_adjustment.manage','bank_payment.manage']
    ELSE ARRAY[]::text[]
  END
)
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
