import { Request, Response, NextFunction } from "express";
import { SettingsService } from "./settings.service";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { PermissionService } from "../permissions/permission.service";
import { PlatformCompanyService } from "../platform/platform-company.service";
import { getRequestedCompanySlug } from "../platform/company-request.util";
import { runWithTenant } from "../../config/tenant-context";
import { AppError } from "../../shared/utils/app-error";
import { Role } from "@prisma/client";

const BACKUP_SETTING_FIELDS = [
  "remoteBackupDeleteEnabled",
  "backupAutoEnabled",
  "dailyBackupRetention",
  "weeklyBackupRetention",
  "monthlyBackupRetention",
] as const;

const canManageBackups = (req: Request) =>
  PermissionService.hasActionPermission({
    appUserId: req.user.appUserId,
    legacyRole: req.user.role,
    permission: "backup.manage",
  });

export class SettingsController {
  static async getProductContext(
    _req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const company = await PlatformCompanyService.getRequested(
        getRequestedCompanySlug(_req),
      );
      const result = await runWithTenant(company, () =>
        SettingsService.getProductContext(),
      );
      res.set("Cache-Control", "private, max-age=60");
      res.json({
        success: true,
        message: "Product context fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getOrganizationTimezone(
    _req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const setting = await SettingsService.getSystemSettingCached();
      res.json({
        success: true,
        message: "Organization timezone fetched successfully",
        data: { organizationTimezone: setting.organizationTimezone },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getMyActionPermissions(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PermissionService.getActionPermissionsForUser({
        appUserId: req.user.appUserId,
        legacyRole: req.user.role,
      });

      res.json({
        success: true,
        message: "Action permissions fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async get(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SettingsService.getSettings();
      const visibleResult: Record<string, unknown> = { ...result };

      if (!(await canManageBackups(req))) {
        for (const field of BACKUP_SETTING_FIELDS) {
          delete visibleResult[field];
        }
      }

      res.json({
        success: true,
        message: "Settings fetched successfully",
        data: visibleResult,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getDateSelectionMode(
    _req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SettingsService.getSystemSettingCached();

      res.json({
        success: true,
        message: "Date selection mode fetched successfully",
        data: { dateSelectionMode: result.dateSelectionMode ?? "DEFAULT" },
      });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      if (
        req.body.requireMfaForAllUsers !== undefined &&
        req.user.role !== Role.ADMIN
      ) {
        throw new AppError(
          "Only a company administrator can change the tenant MFA policy",
          403,
        );
      }

      if (
        BACKUP_SETTING_FIELDS.some((field) => req.body[field] !== undefined) &&
        !(await canManageBackups(req))
      ) {
        throw new AppError(
          "Backup settings can be managed only by the vendor",
          403,
        );
      }

      const result = await SettingsService.updateSettings(req.body, {
        allowCompanyIdentityChanges: false,
      });
      const auditResult: Record<string, unknown> = { ...result };
      for (const field of BACKUP_SETTING_FIELDS) {
        if (field in auditResult) {
          auditResult[field] = "[vendor-managed]";
        }
      }

      await AuditLogService.log({
        userId: req.user.id,
        action: "UPDATE",
        module: "SETTINGS",
        newData: {
          ...auditResult,
          companyLogoUrl: result.companyLogoUrl ? "[configured]" : null,
        },
        ipAddress: req.ip,
      });
      res.json({
        success: true,
        message: "Settings updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateTimezone(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SettingsService.updateSettings({
        organizationTimezone: req.body.organizationTimezone,
      });

      await AuditLogService.log({
        userId: req.user.id,
        action: "UPDATE",
        module: "SETTINGS",
        newData: { organizationTimezone: result.organizationTimezone },
        ipAddress: req.ip,
      });
      res.json({
        success: true,
        message: "Organization timezone updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listWorkHourSettings(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SettingsService.listWorkHourSettings(req.query);

      res.json({
        success: true,
        message: "Work-hour settings fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async createWorkHourSetting(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SettingsService.createWorkHourSetting(
        req.body,
        req.user?.id,
      );

      await AuditLogService.log({
        userId: req.user.id,
        action: "CREATE",
        module: "WORK_HOUR_SETTINGS",
        newData: result,
        ipAddress: req.ip,
      });

      res.status(201).json({
        success: true,
        message: "Work-hour setting created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateWorkHourSetting(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SettingsService.updateWorkHourSetting(
        String(req.params.id),
        req.body,
      );

      await AuditLogService.log({
        userId: req.user.id,
        action: "UPDATE",
        module: "WORK_HOUR_SETTINGS",
        newData: result,
        ipAddress: req.ip,
      });

      res.json({
        success: true,
        message: "Work-hour setting updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async deleteWorkHourSetting(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SettingsService.deleteWorkHourSetting(
        String(req.params.id),
      );

      await AuditLogService.log({
        userId: req.user.id,
        action: "DELETE",
        module: "WORK_HOUR_SETTINGS",
        newData: result,
        ipAddress: req.ip,
      });

      res.json({
        success: true,
        message: "Work-hour setting deactivated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
