import { z } from "zod";

export const runPayrollSchedulerSchema = z.object({
  body: z.object({
    payrollType: z.enum(["WEEKLY", "MONTHLY", "BOTH"]),
  }),
});
