import {
  AttendanceMode,
  SalaryStructureMode,
} from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";

const DEFAULT_SETTINGS_ID = "default-settings";
const db = prisma as any;

export class SettingsRepository {
  static get() {
    return prisma.systemSetting.upsert({
      where: { id: DEFAULT_SETTINGS_ID },
      update: {},
      create: {
        id: DEFAULT_SETTINGS_ID,
        weekStartsOn: "MONDAY",
        autoPayrollEnabled: true,
        organizationTimezone: "UTC",
        dateSelectionMode: "DEFAULT",
        auditLogRetentionDays: 90,
        schedulerRetentionDays: 90,
        retentionAutoCleanupEnabled: false,
        remoteBackupDeleteEnabled: false,
        backupAutoEnabled: true,
        dailyBackupRetention: 7,
        weeklyBackupRetention: 4,
        monthlyBackupRetention: 12,
        companyName: null,
        companyLegalName: null,
        companyAppTitle: null,
        companyTagline: null,
        companySlug: null,
        companyCode: null,
        country: "India",
        currencyCode: "INR",
        advancesEnabled: true,
        attendanceMode: AttendanceMode.MANUAL,
        salaryStructureMode: SalaryStructureMode.OPTIONAL,
        requireMfaForAllUsers: true,
      },
    });
  }

  static update(data: {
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
    setupCompletedAt?: Date | null;
  }) {
    return prisma.systemSetting.upsert({
      where: { id: DEFAULT_SETTINGS_ID },
      update: data,
      create: {
        id: DEFAULT_SETTINGS_ID,
        weekStartsOn: data.weekStartsOn ?? "MONDAY",
        monthlyPayrollDay: data.monthlyPayrollDay ?? null,
        autoPayrollEnabled: data.autoPayrollEnabled ?? true,
        organizationTimezone: data.organizationTimezone ?? "UTC",
        dateSelectionMode: data.dateSelectionMode ?? "DEFAULT",
        auditLogRetentionDays: data.auditLogRetentionDays ?? null,
        schedulerRetentionDays: data.schedulerRetentionDays ?? null,
        retentionAutoCleanupEnabled:
          data.retentionAutoCleanupEnabled ?? false,
        remoteBackupDeleteEnabled:
          data.remoteBackupDeleteEnabled ?? false,
        backupAutoEnabled: data.backupAutoEnabled ?? true,
        dailyBackupRetention: data.dailyBackupRetention ?? 7,
        weeklyBackupRetention: data.weeklyBackupRetention ?? 4,
        monthlyBackupRetention: data.monthlyBackupRetention ?? 12,
        companyName: data.companyName ?? null,
        companyLegalName: data.companyLegalName ?? null,
        companyAppTitle: data.companyAppTitle ?? null,
        companyTagline: data.companyTagline ?? null,
        companySlug: data.companySlug ?? null,
        companyCode: data.companyCode ?? null,
        registrationNumber: data.registrationNumber ?? null,
        taxIdentificationNumber: data.taxIdentificationNumber ?? null,
        payrollContactEmail: data.payrollContactEmail ?? null,
        payrollContactPhone: data.payrollContactPhone ?? null,
        addressLine1: data.addressLine1 ?? null,
        addressLine2: data.addressLine2 ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        postalCode: data.postalCode ?? null,
        country: data.country ?? "India",
        currencyCode: data.currencyCode ?? "INR",
        companyLogoUrl: data.companyLogoUrl ?? null,
        advancesEnabled: data.advancesEnabled ?? true,
        attendanceMode: data.attendanceMode ?? AttendanceMode.MANUAL,
        salaryStructureMode:
          data.salaryStructureMode ?? SalaryStructureMode.OPTIONAL,
        requireMfaForAllUsers: data.requireMfaForAllUsers ?? true,
        setupCompletedAt: data.setupCompletedAt ?? null,
      },
    });
  }

  static listWorkHourSettings(params: { skip: number; take: number }) {
    return Promise.all([
      (readPrisma as any).workHourSetting.findMany({
        skip: params.skip,
        take: params.take,
        orderBy: { effectiveFromDate: "desc" },
      }),
      (readPrisma as any).workHourSetting.count(),
    ]);
  }

  static findWorkHourSetting(id: string) {
    return db.workHourSetting.findUnique({ where: { id } });
  }

  static findWorkHourSettingByEffectiveDate(effectiveFromDate: Date) {
    return db.workHourSetting.findUnique({
      where: { effectiveFromDate },
    });
  }

  static createWorkHourSetting(data: {
    workStartTime: string;
    workEndTime: string;
    standardMinutes: number;
    effectiveFromDate: Date;
    note?: string | null;
    createdById?: string | null;
  }) {
    return db.workHourSetting.create({
      data: {
        ...data,
        isActive: true,
      },
    });
  }

  static updateWorkHourSetting(
    id: string,
    data: {
      workStartTime?: string;
      workEndTime?: string;
      standardMinutes?: number;
      effectiveFromDate?: Date;
      isActive?: boolean;
      note?: string | null;
    },
  ) {
    return db.workHourSetting.update({
      where: { id },
      data,
    });
  }

  static deleteWorkHourSetting(id: string) {
    return db.workHourSetting.update({
      where: { id },
      data: { isActive: false },
    });
  }
}
