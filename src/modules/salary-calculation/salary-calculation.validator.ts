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
        lateMinutes: z.number().int().min(0).max(1440).optional(),
        lateDate: z.string().regex(dateOnlyRegex, "lateDate must be YYYY-MM-DD").optional(),
      }),
    )
    .optional(),
});

export const salaryCalculationPreviewSchema = z.object({
  body: z.object({
    employeeId: z.string().uuid("Valid employeeId is required"),
    periodStart: z
      .string()
      .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
    periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
    lateDeductionAllocation: lateDeductionAllocationSchema.optional(),
  }),
});


const bulkSalaryCalculationPreviewItemSchema = z.object({
  employeeId: z.string().uuid("Valid employeeId is required"),
  periodStart: z
    .string()
    .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
  periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
  lateDeductionAllocation: lateDeductionAllocationSchema.optional(),
});

export const bulkSalaryCalculationPreviewSchema = z.object({
  body: z.object({
    records: z
      .array(bulkSalaryCalculationPreviewItemSchema)
      .min(1, "At least one salary preview record is required")
      .max(100, "Maximum 100 salary preview records allowed at once"),
  }),
});

export const lateDeductionPreviewSchema = z.object({
  body: z.object({
    employeeIds: z.array(z.string().uuid()).max(100).optional(),
    periodStart: z
      .string()
      .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
    periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
    calculationMode: z.enum(["DAILY", "WEEKLY_BULK"]),
    allocationMode: z.enum([
      "SALARY_ONLY",
      "ADVANCE_ONLY",
      "SPLIT_BETWEEN_SALARY_AND_ADVANCE",
    ]),
    rows: z
      .array(
        z.object({
          employeeId: z.string().uuid("Valid employeeId is required"),
          salaryDeductionAmount: z.number().min(0).optional(),
          advanceDeductionAmount: z.number().min(0).optional(),
          lateMinutes: z.number().int().min(0).max(1440).optional(),
          lateDate: z.string().regex(dateOnlyRegex, "lateDate must be YYYY-MM-DD").optional(),
        }),
      )
      .optional(),
  }),
});
