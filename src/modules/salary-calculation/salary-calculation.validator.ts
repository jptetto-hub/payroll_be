import { z } from "zod";

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;

export const salaryCalculationPreviewSchema = z.object({
  body: z.object({
    employeeId: z.string().uuid("Valid employeeId is required"),
    periodStart: z
      .string()
      .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
    periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
  }),
});


const bulkSalaryCalculationPreviewItemSchema = z.object({
  employeeId: z.string().uuid("Valid employeeId is required"),
  periodStart: z
    .string()
    .regex(dateOnlyRegex, "periodStart must be YYYY-MM-DD"),
  periodEnd: z.string().regex(dateOnlyRegex, "periodEnd must be YYYY-MM-DD"),
});

export const bulkSalaryCalculationPreviewSchema = z.object({
  body: z.object({
    records: z
      .array(bulkSalaryCalculationPreviewItemSchema)
      .min(1, "At least one salary preview record is required")
      .max(100, "Maximum 100 salary preview records allowed at once"),
  }),
});
