import { z } from "zod";

export const loginSchema = z.object({
  body: z.object({
    companySlug: z.string().trim().min(1).max(80).optional(),
    phone: z
      .string()
      .regex(/^[6-9]\d{9}$/, "Valid 10-digit Indian phone number is required"),
    password: z.string().min(6, "Password must be at least 6 characters"),
    otp: z.string().trim().regex(/^\d{6}$/).optional(),
  }),
});

export const vendorSupportExchangeSchema = z.object({
  body: z.object({
    companySlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    token: z.string().trim().min(32).max(200),
  }),
});

export const tenantMfaCodeSchema = z.object({
  body: z.object({ code: z.string().trim().regex(/^\d{6}$/) }),
});

export const passwordResetRequestSchema = z.object({
  body: z.object({
    companySlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    identifier: z.string().trim().min(3).max(160),
  }),
});

export const passwordResetConfirmSchema = z.object({
  body: z.object({
    companySlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    token: z.string().trim().min(32).max(200),
    password: z.string().min(10).max(72),
  }),
});

export const updateMyProfileSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      phone: z
        .string()
        .regex(/^[6-9]\d{9}$/, "Valid 10-digit Indian phone number is required")
        .optional(),
      email: z.string().email("Invalid email").nullable().optional(),
      address: z.string().trim().max(250).nullable().optional(),
      profileImage: z.string().url().nullable().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "At least one profile field is required",
    }),
});
