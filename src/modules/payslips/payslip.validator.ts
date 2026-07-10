import { z } from "zod";

export const bulkRetryPayslipSchema = z.object({
  body: z.object({
    records: z
      .array(
        z.object({
          payslipId: z.string().uuid("Valid payslipId is required"),
        }),
      )
      .min(1, "At least one payslip record is required")
      .max(200, "A maximum of 200 payslips can be retried at once"),
  }),
});
