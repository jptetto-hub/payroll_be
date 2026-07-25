import { z } from "zod";

export const loginSchema = z.object({
  body: z.object({
    phone: z
      .string()
      .regex(/^[6-9]\d{9}$/, "Valid 10-digit Indian phone number is required"),
    password: z.string().min(6, "Password must be at least 6 characters"),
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
