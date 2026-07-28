import { Request, Response, NextFunction } from "express";
import { SettingsService } from "./settings.service";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { PermissionService } from "../permissions/permission.service";

export class SettingsController {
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

  static async getMyPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const permissions = await SettingsService.getRolePermissions();
      const legacyPermissions =
        req.user.role === "SUPER_ADMIN"
          ? Object.fromEntries(
              Object.keys(permissions.ADMIN).map((key) => [key, true]),
            )
          : permissions[req.user.role as "ADMIN" | "USER"] ??
            (await PermissionService.getLegacyModulePermissionsForUser({
              appUserId: req.user.appUserId,
              legacyRole: req.user.role,
            }));

      res.json({
        success: true,
        message: "Role permissions fetched successfully",
        data: legacyPermissions,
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

  static async getRolePermissions(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SettingsService.getRolePermissions();

      res.json({
        success: true,
        message: "Role permissions fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateRolePermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SettingsService.updateRolePermissions(req.body);

      await AuditLogService.log({
        userId: req.user.id,
        action: "UPDATE",
        module: "ROLE_PERMISSIONS",
        newData: result,
        ipAddress: req.ip,
      });

      res.json({
        success: true,
        message: "Role permissions updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async get(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SettingsService.getSettings();

      res.json({
        success: true,
        message: "Settings fetched successfully",
        data: result,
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
      const result = await SettingsService.updateSettings(req.body);

      await AuditLogService.log({
        userId: req.user.id,
        action: "UPDATE",
        module: "SETTINGS",
        newData: result,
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
