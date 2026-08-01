import { z } from "zod";
import {
  SalaryStructureMode,
  WeekStartsOn,
} from "@prisma/client";
import { getValidTimezone } from "../../config/timezone";

const timezoneSchema = z.string().min(1).max(100).refine((value) => {
  try {
    getValidTimezone(value, "UTC");
    return true;
  } catch {
    return false;
  }
}, "organizationTimezone must be a valid IANA timezone");

const companyLogoSchema = z
  .string()
  .max(300_000)
  .refine((value) => {
    if (/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) {
      return true;
    }

    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }, "companyLogoUrl must be an HTTP(S) URL or an uploaded PNG, JPEG, or WebP image");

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
    companyName: z.string().trim().min(2).max(120).nullable().optional(),
    companyLegalName: z.string().trim().min(2).max(160).nullable().optional(),
    companyAppTitle: z.string().trim().min(2).max(120).nullable().optional(),
    companyTagline: z.string().trim().min(2).max(180).nullable().optional(),
    companySlug: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80)
      .nullable()
      .optional(),
    companyCode: z.string().trim().min(2).max(20).nullable().optional(),
    registrationNumber: z.string().trim().max(80).nullable().optional(),
    taxIdentificationNumber: z.string().trim().max(80).nullable().optional(),
    payrollContactEmail: z.string().email().max(160).nullable().optional(),
    payrollContactPhone: z.string().trim().max(30).nullable().optional(),
    addressLine1: z.string().trim().max(160).nullable().optional(),
    addressLine2: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    state: z.string().trim().max(80).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currencyCode: z.string().trim().length(3).optional(),
    companyLogoUrl: companyLogoSchema.nullable().optional(),
    advancesEnabled: z.boolean().optional(),
    attendanceMode: z.literal("MANUAL").optional(),
    salaryStructureMode: z.nativeEnum(SalaryStructureMode).optional(),
    requireMfaForAllUsers: z.boolean().optional(),
    itDeclarationsEnabled: z.boolean().optional(),
    flexibleBenefitsEnabled: z.boolean().optional(),
    contractorPayrollEnabled: z.boolean().optional(),
    advancedApprovalsEnabled: z.boolean().optional(),
    integrationHubEnabled: z.boolean().optional(),
    whatsappDeliveryEnabled: z.boolean().optional(),
  }),
});

export const updateOrganizationTimezoneSchema = z.object({
  body: z.object({
    organizationTimezone: timezoneSchema,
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
