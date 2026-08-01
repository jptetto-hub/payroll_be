import { z } from "zod";

export const biometricWebhookSchema = z.object({
  body: z.object({
    punches: z
      .array(
        z.object({
          employeeId: z.string().uuid(),
          externalEventId: z.string().trim().min(8).max(160),
          deviceId: z.string().trim().min(1).max(120),
          punchedAt: z.coerce.date(),
          direction: z.enum(["IN", "OUT", "UNKNOWN"]),
          rawPayload: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .min(1)
      .max(5000),
  }),
});
