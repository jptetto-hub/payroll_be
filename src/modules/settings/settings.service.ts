import { SettingsRepository } from "./settings.repository";
import {
  getStandardMinutes,
  normalizeTime,
  parseDateOnly,
} from "../../services/overtime.service";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import { CacheService } from "../../utils/cache";
import {
  getOrganizationTimezone,
  getValidTimezone,
  setOrganizationTimezone,
} from "../../config/timezone";
import { SystemRestartService } from "../maintenance/system-restart.service";
import { publishOrganizationTimezone } from "../../config/timezone-sync";
import { logger } from "../../config/logger";
import {
  AttendanceMode,
  SalaryStructureMode,
} from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";
import { env } from "../../config/env";
import { getTenantContext } from "../../config/tenant-context";
import { SalaryStructureRepository } from "../salary-structures/salary-structure.repository";
import { AuthSessionService } from "../auth/auth-session.service";

const SYSTEM_SETTINGS_CACHE_KEY = "settings:system";
const SETTINGS_CACHE_TTL = 60 * 10;
const WORK_HOUR_SETTINGS_READ_CACHE_PREFIX = "work-hour-settings-read";
const WORK_HOUR_SETTINGS_READ_CACHE_TTL = 60 * 5;

const COMPANY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMPANY_IDENTITY_FIELDS = [
  "companyName",
  "companyLegalName",
  "companyAppTitle",
  "companyTagline",
  "companySlug",
  "companyCode",
  "registrationNumber",
  "taxIdentificationNumber",
  "payrollContactEmail",
  "payrollContactPhone",
  "addressLine1",
  "addressLine2",
  "city",
  "state",
  "postalCode",
  "country",
  "currencyCode",
  "companyLogoUrl",
] as const;

const cleanOptionalText = (value: string | null | undefined) => {
  if (value === undefined) return undefined;
  const normalized = value?.trim().replace(/\s+/g, " ") ?? "";
  return normalized || null;
};

const toCompanySlug = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export class SettingsService {
  static async initializeOrganizationTimezone() {
    const setting = await SettingsRepository.get();
    return setOrganizationTimezone(setting.organizationTimezone);
  }

  static async getSettings() {
    return this.getSystemSettingCached();
  }

  static async getProductContext() {
    const setting = await this.getSystemSettingCached();

    return {
      company: {
        name: setting.companyName ?? null,
        legalName: setting.companyLegalName ?? null,
        appTitle:
          setting.companyAppTitle ?? setting.companyName ?? "Payroll Management",
        tagline: setting.companyTagline ?? "Payroll & Attendance Management",
        slug: setting.companySlug ?? null,
        code: setting.companyCode ?? null,
        logoUrl: setting.companyLogoUrl ?? null,
        country: setting.country ?? "India",
        currencyCode: setting.currencyCode ?? "INR",
        payrollContactEmail: setting.payrollContactEmail ?? null,
        payrollContactPhone: setting.payrollContactPhone ?? null,
        address: [
          setting.addressLine1,
          setting.addressLine2,
          setting.city,
          setting.state,
          setting.postalCode,
          setting.country,
        ]
          .filter(Boolean)
          .join(", "),
      },
      features: {
        advancesEnabled: setting.advancesEnabled ?? true,
        attendanceMode: setting.attendanceMode ?? AttendanceMode.MANUAL,
        salaryStructureMode:
          setting.salaryStructureMode ?? SalaryStructureMode.OPTIONAL,
        itDeclarationsEnabled: setting.itDeclarationsEnabled ?? true,
        flexibleBenefitsEnabled: setting.flexibleBenefitsEnabled ?? false,
        contractorPayrollEnabled: setting.contractorPayrollEnabled ?? false,
        advancedApprovalsEnabled: setting.advancedApprovalsEnabled ?? true,
        integrationHubEnabled: setting.integrationHubEnabled ?? false,
        whatsappDeliveryEnabled: setting.whatsappDeliveryEnabled ?? false,
      },
      setupComplete: Boolean(
        setting.setupCompletedAt &&
          setting.companyName &&
          setting.companySlug &&
          setting.companyCode,
      ),
      platformControlEnabled: env.platformControlEnabled,
    };
  }

  static async assertPayrollReady() {
    const context = await this.getProductContext();

    if (!context.setupComplete) {
      throw new AppError(
        "Complete Company Profile in Settings before generating payroll",
        409,
      );
    }

    return context;
  }

  static async getBackupTenantSlug() {
    const setting = await this.getSystemSettingCached();
    const configuredSlug = getTenantContext()?.slug || setting.companySlug;

    if (!configuredSlug || !COMPANY_SLUG_PATTERN.test(configuredSlug)) {
      throw new AppError(
        "Complete Company Profile with a valid company slug before using cloud backups",
        409,
      );
    }

    return configuredSlug;
  }

  static async getSystemSettingCached() {
    const cached = await CacheService.get<any>(SYSTEM_SETTINGS_CACHE_KEY);

    if (cached?.organizationTimezone) {
      return cached;
    }

    const setting = await SettingsRepository.get();

    await CacheService.set(
      SYSTEM_SETTINGS_CACHE_KEY,
      setting,
      SETTINGS_CACHE_TTL,
    );

    return setting;
  }

  static async clearSystemSettingCache() {
    await Promise.all([
      CacheService.del(SYSTEM_SETTINGS_CACHE_KEY),
      CacheService.delByPattern("payroll-cycles:*"),
      CacheService.delByPattern("action-permissions:*"),
    ]);
  }

  static async updateSettings(data: {
    weekStartsOn?: "MONDAY" | "SUNDAY";
    monthlyPayrollDay?: number | null;
    autoPayrollEnabled?: boolean;
    organizationTimezone?: string;
    dateSelectionMode?: "DEFAULT" | "CUSTOM";
    auditLogRetentionDays?: number | null;
    schedulerRetentionDays?: number | null;
    retentionAutoCleanupEnabled?: boolean;
    remoteBackupDeleteEnabled?: boolean;
    backupAutoEnabled?: boolean;
    dailyBackupRetention?: number;
    weeklyBackupRetention?: number;
    monthlyBackupRetention?: number;
    companyName?: string | null;
    companyLegalName?: string | null;
    companyAppTitle?: string | null;
    companyTagline?: string | null;
    companySlug?: string | null;
    companyCode?: string | null;
    registrationNumber?: string | null;
    taxIdentificationNumber?: string | null;
    payrollContactEmail?: string | null;
    payrollContactPhone?: string | null;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    country?: string;
    currencyCode?: string;
    companyLogoUrl?: string | null;
    advancesEnabled?: boolean;
    attendanceMode?: AttendanceMode;
    salaryStructureMode?: SalaryStructureMode;
    requireMfaForAllUsers?: boolean;
    itDeclarationsEnabled?: boolean;
    flexibleBenefitsEnabled?: boolean;
    contractorPayrollEnabled?: boolean;
    advancedApprovalsEnabled?: boolean;
    integrationHubEnabled?: boolean;
    whatsappDeliveryEnabled?: boolean;
  }, options: { allowCompanyIdentityChanges?: boolean } = {}) {
    if (Object.keys(data).length === 0) {
      throw new Error("At least one setting field is required");
    }

    const includesCompanyIdentity = COMPANY_IDENTITY_FIELDS.some(
      (field) => data[field] !== undefined,
    );

    if (includesCompanyIdentity && !options.allowCompanyIdentityChanges) {
      throw new AppError(
        "Company identity and branding can only be changed by the platform owner",
        403,
      );
    }

    const currentSetting = await SettingsRepository.get();
    const previousTimezone = getOrganizationTimezone();
    const organizationTimezone = data.organizationTimezone
      ? getValidTimezone(data.organizationTimezone, previousTimezone)
      : undefined;
    const requestedSlug =
      data.companySlug !== undefined
        ? cleanOptionalText(data.companySlug)
        : data.companyName && !currentSetting.companySlug
          ? toCompanySlug(data.companyName)
          : undefined;

    if (
      requestedSlug &&
      !COMPANY_SLUG_PATTERN.test(requestedSlug)
    ) {
      throw new AppError(
        "companySlug must contain lowercase letters, numbers, and single hyphens only",
        400,
      );
    }

    if (
      currentSetting.setupCompletedAt &&
      requestedSlug &&
      requestedSlug !== currentSetting.companySlug
    ) {
      throw new AppError(
        "Company slug is locked after onboarding because it identifies the database backup folder",
        409,
      );
    }

    if (data.salaryStructureMode === SalaryStructureMode.REQUIRED) {
      const unassignedEmployees =
        await SalaryStructureRepository.countActiveEmployeesWithoutStructure();

      if (unassignedEmployees > 0) {
        throw new AppError(
          `Assign a salary structure to ${unassignedEmployees} active employee(s) before enabling Required mode`,
          409,
        );
      }
    }

    if (data.salaryStructureMode === SalaryStructureMode.DISABLED) {
      const assignedEmployees =
        await SalaryStructureRepository.countAssignedEmployees();

      if (assignedEmployees > 0) {
        throw new AppError(
          `Remove salary structure assignments from ${assignedEmployees} employee(s) before disabling structures`,
          409,
        );
      }
    }

    const normalizedCompanyFields = {
      ...(data.companyName !== undefined && {
        companyName: cleanOptionalText(data.companyName),
      }),
      ...(data.companyLegalName !== undefined && {
        companyLegalName: cleanOptionalText(data.companyLegalName),
      }),
      ...(data.companyAppTitle !== undefined && {
        companyAppTitle: cleanOptionalText(data.companyAppTitle),
      }),
      ...(data.companyAppTitle === undefined &&
        data.companyName &&
        !currentSetting.companyAppTitle && {
          companyAppTitle: cleanOptionalText(data.companyName),
        }),
      ...(data.companyTagline !== undefined && {
        companyTagline: cleanOptionalText(data.companyTagline),
      }),
      ...(requestedSlug !== undefined && { companySlug: requestedSlug }),
      ...(data.companyCode !== undefined && {
        companyCode: cleanOptionalText(data.companyCode)?.toUpperCase() ?? null,
      }),
      ...(data.registrationNumber !== undefined && {
        registrationNumber: cleanOptionalText(data.registrationNumber),
      }),
      ...(data.taxIdentificationNumber !== undefined && {
        taxIdentificationNumber: cleanOptionalText(
          data.taxIdentificationNumber,
        ),
      }),
      ...(data.payrollContactEmail !== undefined && {
        payrollContactEmail: cleanOptionalText(data.payrollContactEmail),
      }),
      ...(data.payrollContactPhone !== undefined && {
        payrollContactPhone: cleanOptionalText(data.payrollContactPhone),
      }),
      ...(data.addressLine1 !== undefined && {
        addressLine1: cleanOptionalText(data.addressLine1),
      }),
      ...(data.addressLine2 !== undefined && {
        addressLine2: cleanOptionalText(data.addressLine2),
      }),
      ...(data.city !== undefined && { city: cleanOptionalText(data.city) }),
      ...(data.state !== undefined && { state: cleanOptionalText(data.state) }),
      ...(data.postalCode !== undefined && {
        postalCode: cleanOptionalText(data.postalCode),
      }),
      ...(data.country !== undefined && {
        country: data.country.trim(),
      }),
      ...(data.currencyCode !== undefined && {
        currencyCode: data.currencyCode.trim().toUpperCase(),
      }),
      ...(data.companyLogoUrl !== undefined && {
        companyLogoUrl: cleanOptionalText(data.companyLogoUrl),
      }),
    };
    const nextCompanyName =
      normalizedCompanyFields.companyName ?? currentSetting.companyName;
    const nextCompanySlug =
      normalizedCompanyFields.companySlug ?? currentSetting.companySlug;
    const nextCompanyCode =
      normalizedCompanyFields.companyCode ?? currentSetting.companyCode;
    const shouldCompleteSetup = Boolean(
      nextCompanyName && nextCompanySlug && nextCompanyCode,
    );

    const setting = await SettingsRepository.update({
      ...data,
      ...normalizedCompanyFields,
      ...(shouldCompleteSetup && !currentSetting.setupCompletedAt
        ? { setupCompletedAt: new Date() }
        : {}),
      ...(organizationTimezone && { organizationTimezone }),
    });

    await this.clearSystemSettingCache();

    if (
      data.requireMfaForAllUsers === true &&
      currentSetting.requireMfaForAllUsers === false
    ) {
      await AuthSessionService.revokeAllUnenrolledUsers();
    }

    setOrganizationTimezone(setting.organizationTimezone);
    await publishOrganizationTimezone(
      setting.organizationTimezone,
      getTenantContext()?.slug,
    ).catch(
      (error) => {
        logger.warn({ error }, "Failed to publish organization timezone update");
      },
    );

    if (organizationTimezone && organizationTimezone !== previousTimezone) {
      await SystemRestartService.requireRestart(
        "Organization timezone changed. Restart services to reschedule background cron jobs.",
      );
    }

    return setting;
  }

  static async listWorkHourSettings(query: any) {
    const { page, limit, skip, take } = getPagination(query);
    const cacheKey = CacheService.buildKey(
      WORK_HOUR_SETTINGS_READ_CACHE_PREFIX,
      page,
      limit,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      return cached;
    }

    const [data, total] = await SettingsRepository.listWorkHourSettings({
      skip,
      take,
    });

    const result = {
      data,
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(
      cacheKey,
      result,
      WORK_HOUR_SETTINGS_READ_CACHE_TTL,
    );

    return result;
  }

  static async createWorkHourSetting(
    data: {
      workStartTime: string;
      workEndTime: string;
      effectiveFromDate: string;
      note?: string | null;
    },
    createdById?: string,
  ) {
    const workStartTime = normalizeTime(data.workStartTime);
    const workEndTime = normalizeTime(data.workEndTime);
    const effectiveFromDate = parseDateOnly(data.effectiveFromDate);
    const standardMinutes = getStandardMinutes(workStartTime, workEndTime);

    if (standardMinutes <= 0 || standardMinutes > 24 * 60) {
      throw new Error("Standard working hours must be between 1 minute and 24 hours");
    }

    const duplicate =
      await SettingsRepository.findWorkHourSettingByEffectiveDate(
        effectiveFromDate,
      );

    if (duplicate) {
      throw new Error("Work-hour setting already exists for effective date");
    }

    const setting = await SettingsRepository.createWorkHourSetting({
      workStartTime,
      workEndTime,
      standardMinutes,
      effectiveFromDate,
      note: data.note ?? null,
      createdById: createdById ?? null,
    });

    await Promise.all([
      CacheService.delByPattern("work-hours:*"),
      CacheService.delByPattern(`${WORK_HOUR_SETTINGS_READ_CACHE_PREFIX}:*`),
    ]);

    return setting;
  }

  static async updateWorkHourSetting(
    id: string,
    data: {
      workStartTime?: string;
      workEndTime?: string;
      effectiveFromDate?: string;
      isActive?: boolean;
      note?: string | null;
    },
  ) {
    const existing = await SettingsRepository.findWorkHourSetting(id);

    if (!existing) {
      throw new Error("Work-hour setting not found");
    }

    const workStartTime = data.workStartTime
      ? normalizeTime(data.workStartTime)
      : existing.workStartTime;
    const workEndTime = data.workEndTime
      ? normalizeTime(data.workEndTime)
      : existing.workEndTime;
    const standardMinutes = getStandardMinutes(workStartTime, workEndTime);
    const effectiveFromDate = data.effectiveFromDate
      ? parseDateOnly(data.effectiveFromDate)
      : undefined;

    if (effectiveFromDate) {
      const duplicate =
        await SettingsRepository.findWorkHourSettingByEffectiveDate(
          effectiveFromDate,
        );

      if (duplicate && duplicate.id !== id) {
        throw new Error("Work-hour setting already exists for effective date");
      }
    }

    const setting = await SettingsRepository.updateWorkHourSetting(id, {
      ...(data.workStartTime && { workStartTime }),
      ...(data.workEndTime && { workEndTime }),
      ...(data.workStartTime || data.workEndTime ? { standardMinutes } : {}),
      ...(effectiveFromDate && { effectiveFromDate }),
      ...(typeof data.isActive === "boolean" && { isActive: data.isActive }),
      ...(Object.prototype.hasOwnProperty.call(data, "note") && {
        note: data.note ?? null,
      }),
    });

    await Promise.all([
      CacheService.delByPattern("work-hours:*"),
      CacheService.delByPattern(`${WORK_HOUR_SETTINGS_READ_CACHE_PREFIX}:*`),
    ]);

    return setting;
  }

  static async deleteWorkHourSetting(id: string) {
    const existing = await SettingsRepository.findWorkHourSetting(id);

    if (!existing) {
      throw new Error("Work-hour setting not found");
    }

    const setting = await SettingsRepository.deleteWorkHourSetting(id);

    await Promise.all([
      CacheService.delByPattern("work-hours:*"),
      CacheService.delByPattern(`${WORK_HOUR_SETTINGS_READ_CACHE_PREFIX}:*`),
    ]);

    return setting;
  }
}
