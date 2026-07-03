import { z } from "zod";

export const createRoleSchema = z.object({
  body: z.object({
    code: z
      .string()
      .min(2)
      .max(80)
      .regex(/^[A-Z][A-Z0-9_]*$/, "Role code must be uppercase snake case"),
    name: z.string().min(2).max(100),
    description: z.string().max(250).optional().nullable(),
    permissionKeys: z.array(z.string().min(3).max(120)).optional(),
  }),
});

export const updateRoleSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100).optional(),
    description: z.string().max(250).optional().nullable(),
    isActive: z.boolean().optional(),
  }),
});

export const updateRolePermissionsSchema = z.object({
  body: z.object({
    permissionKeys: z.array(z.string().min(3).max(120)),
  }),
});
