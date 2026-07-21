import { z } from "zod";

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;
const lateDeductionAllocationSchema = z.object({
  calculationMode: z.enum(["DAILY", "WEEKLY_BULK"]).optional(),
  allocationMode: z
    .enum(["SALARY_ONLY", "ADVANCE_ONLY", "SPLIT_BETWEEN_SALARY_AND_ADVANCE"])
    .optional(),
  rows: z
    .array(
      z.object({
        employeeId: z.string().uuid("Valid employeeId is required"),
        salaryDeductionAmount: z.number().min(0).optional(),
        advanceDeductionAmount: z.number().min(0).optional(),
      }),
    )
    .optional(),
});

export const generatePayrollSchema = z.object({
  body: z.object({
    employeeId: z.string().uuid("Valid employeeId is required"),
    periodStart: z
      .string()
      .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
    periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
    lateDeductionAllocation: lateDeductionAllocationSchema.optional(),
  }),
});

export const bulkGeneratePayrollSchema = z.object({
  body: z.object({
    records: z
      .array(
        z.object({
          employeeId: z.string().uuid("Valid employeeId is required"),
          periodStart: z
            .string()
            .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
          periodEnd: z
            .string()
            .regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
          lateDeductionAllocation: lateDeductionAllocationSchema.optional(),
        }),
      )
      .min(1, "At least one payroll generation record is required")
      .max(200, "A maximum of 200 payrolls can be queued at once"),
  }),
});

export const bulkPayrollDecisionSchema = z.object({
  body: z.object({
    records: z
      .array(
        z.object({
          payrollId: z.string().uuid("Valid payrollId is required"),
        }),
      )
      .min(1, "At least one payroll record is required")
      .max(200, "A maximum of 200 payrolls can be processed at once"),
    reason: z.string().min(5).max(250).optional(),
  }),
});

export const deletePayrollSchema = z.object({
  body: z.object({
    reason: z.string().max(250).optional(),
  }),
});

export const recalculatePayrollSchema = z.object({
  body: z.object({
    reason: z.string().min(5, "Recalculation reason is required").max(250),
  }),
});

export const payrollDecisionSchema = z.object({
  body: z.object({
    reason: z.string().min(5).max(250).optional(),
  }),
});
