import { z } from "zod";
import { WeekStartsOn } from "@prisma/client";
import { getValidTimezone } from "../../config/timezone";
import { configurablePermissionKeys } from "./role-permissions";

const timezoneSchema = z.string().min(1).max(100).refine((value) => {
  try {
    getValidTimezone(value, "UTC");
    return true;
  } catch {
    return false;
  }
}, "organizationTimezone must be a valid IANA timezone");

export const updateSettingsSchema = z.object({
  body: z.object({
    weekStartsOn: z.nativeEnum(WeekStartsOn).optional(),
    monthlyPayrollDay: z.number().int().min(1).max(31).nullable().optional(),
    autoPayrollEnabled: z.boolean().optional(),
    organizationTimezone: timezoneSchema.optional(),
    dateSelectionMode: z.enum(["DEFAULT", "CUSTOM"]).optional(),
    auditLogRetentionDays: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(90)]).nullable().optional(),
    schedulerRetentionDays: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(90)]).nullable().optional(),
    retentionAutoCleanupEnabled: z.boolean().optional(),
    remoteBackupDeleteEnabled: z.boolean().optional(),
    backupAutoEnabled: z.boolean().optional(),
    dailyBackupRetention: z.number().int().min(1).max(365).optional(),
    weeklyBackupRetention: z.number().int().min(1).max(104).optional(),
    monthlyBackupRetention: z.number().int().min(1).max(60).optional(),
  }),
});

export const updateOrganizationTimezoneSchema = z.object({
  body: z.object({
    organizationTimezone: timezoneSchema,
  }),
});

const rolePermissionSchema = z.object(
  Object.fromEntries(
    configurablePermissionKeys.map((permission) => [permission, z.boolean()]),
  ) as Record<(typeof configurablePermissionKeys)[number], z.ZodBoolean>,
);

export const updateRolePermissionsSchema = z.object({
  body: z.object({
    ADMIN: rolePermissionSchema,
    USER: rolePermissionSchema,
  }),
});

const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const createWorkHourSettingSchema = z.object({
  body: z.object({
    workStartTime: z.string().regex(timeRegex, "workStartTime must be HH:mm"),
    workEndTime: z.string().regex(timeRegex, "workEndTime must be HH:mm"),
    effectiveFromDate: z
      .string()
      .regex(dateOnlyRegex, "effectiveFromDate must be YYYY-MM-DD"),
    note: z.string().max(250).nullable().optional(),
  }),
});

export const updateWorkHourSettingSchema = z.object({
  body: z
    .object({
      workStartTime: z
        .string()
        .regex(timeRegex, "workStartTime must be HH:mm")
        .optional(),
      workEndTime: z
        .string()
        .regex(timeRegex, "workEndTime must be HH:mm")
        .optional(),
      effectiveFromDate: z
        .string()
        .regex(dateOnlyRegex, "effectiveFromDate must be YYYY-MM-DD")
        .optional(),
      isActive: z.boolean().optional(),
      note: z.string().max(250).nullable().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "At least one work-hour field is required",
    }),
});
