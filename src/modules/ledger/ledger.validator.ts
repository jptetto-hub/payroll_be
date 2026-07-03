import { z } from "zod";

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createLedgerAdjustmentSchema = z.object({
  body: z
    .object({
      employeeId: z.string().uuid("Valid employeeId is required"),
      debit: z.coerce.number().min(0).max(1000000).default(0),
      credit: z.coerce.number().min(0).max(1000000).default(0),
      date: z.string().regex(dateOnlyRegex, "Date must be YYYY-MM-DD"),
      reason: z.string().min(5).max(250),
    })
    .refine((data) => data.debit > 0 || data.credit > 0, {
      message: "Either debit or credit must be greater than 0",
    })
    .refine((data) => !(data.debit > 0 && data.credit > 0), {
      message: "Use either debit or credit, not both",
    }),
});
