import { z } from "zod";
import { Role, UserStatus, PermissionEffect } from "@prisma/client";

const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Phone must be a valid 10-digit Indian mobile number");

const optionalEmailSchema = z
  .string()
  .email("Invalid email")
  .optional()
  .or(z.literal(""));

export const createUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100),
    phone: phoneSchema,
    email: optionalEmailSchema,
    password: z.string().min(6).max(72),
    employeeId: z.string().uuid().optional().nullable(),
    legacyRole: z.nativeEnum(Role).default(Role.USER),
    roleCodes: z.array(z.string().min(2).max(80)).optional(),
    permissionKeys: z.array(z.string().min(3).max(120)).optional(),
  }),
});

export const updateUserSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100).optional(),
    phone: phoneSchema.optional(),
    email: optionalEmailSchema,
    employeeId: z.string().uuid().optional().nullable(),
    legacyRole: z.nativeEnum(Role).optional(),
    status: z.nativeEnum(UserStatus).optional(),
  }),
});

export const updateUserStatusSchema = z.object({
  body: z.object({
    status: z.nativeEnum(UserStatus),
  }),
});

const bulkUserIdsSchema = z
  .array(z.string().uuid())
  .min(1, "Select at least one user")
  .max(200, "Maximum 200 users can be processed at once");

export const bulkUpdateUserStatusSchema = z.object({
  body: z.object({
    userIds: bulkUserIdsSchema,
    status: z.nativeEnum(UserStatus),
  }),
});

export const bulkAssignUserRolesSchema = z.object({
  body: z.object({
    userIds: bulkUserIdsSchema,
    roleCodes: z.array(z.string().min(2).max(80)).min(1),
  }),
});

export const resetUserPasswordSchema = z.object({
  body: z.object({
    password: z.string().min(6).max(72),
  }),
});

export const assignUserRolesSchema = z.object({
  body: z.object({
    roleCodes: z.array(z.string().min(2).max(80)).min(1),
  }),
});

export const assignUserPermissionsSchema = z.object({
  body: z.object({
    permissions: z
      .array(
        z.object({
          key: z.string().min(3).max(120),
          effect: z.nativeEnum(PermissionEffect).default(PermissionEffect.ALLOW),
        }),
      )
      .default([]),
  }),
});
