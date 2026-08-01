ALTER TABLE "LeaveRequest"
  ADD COLUMN IF NOT EXISTS "paidDays" DECIMAL(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lopDays" DECIMAL(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "allocation" JSONB;

CREATE TABLE IF NOT EXISTS "LeavePayrollAllocation" (
  "id" TEXT NOT NULL,
  "leaveRequestId" TEXT NOT NULL,
  "payrollId" TEXT NOT NULL,
  "paidDays" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "lopDays" DECIMAL(6,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeavePayrollAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeavePayrollAllocation_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "LeaveRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeavePayrollAllocation_payrollId_fkey" FOREIGN KEY ("payrollId") REFERENCES "Payroll"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LeavePayrollAllocation_leaveRequestId_payrollId_key"
  ON "LeavePayrollAllocation"("leaveRequestId", "payrollId");
CREATE INDEX IF NOT EXISTS "LeavePayrollAllocation_payrollId_idx"
  ON "LeavePayrollAllocation"("payrollId");

ALTER TABLE "FullAndFinalSettlement"
  ADD COLUMN IF NOT EXISTS "submittedBy" TEXT;
CREATE INDEX IF NOT EXISTS "FullAndFinalSettlement_submittedBy_idx"
  ON "FullAndFinalSettlement"("submittedBy");
