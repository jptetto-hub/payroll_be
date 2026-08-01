import { NextFunction, Request, Response } from "express";
import { PermissionService } from "../modules/permissions/permission.service";

type ModulePermissionKey =
  | "DASHBOARD" | "EMPLOYEES" | "ATTENDANCE" | "SALARY_HISTORY"
  | "SALARY_CALCULATION" | "ADVANCES" | "PAYROLL" | "PAYSLIPS"
  | "LEDGER" | "REPORTS" | "AUDIT_LOGS" | "SETTINGS";

const moduleActionPermissions: Record<ModulePermissionKey, string[]> = {
  DASHBOARD: ["dashboard.view"],
  EMPLOYEES: ["employee.view"],
  ATTENDANCE: ["attendance.view_all", "attendance.view_own"],
  SALARY_HISTORY: ["salary.view"],
  SALARY_CALCULATION: ["salary.view", "payroll.generate"],
  ADVANCES: ["advance.view"],
  PAYROLL: ["payroll.view"],
  PAYSLIPS: ["payslip.view"],
  LEDGER: ["ledger.view"],
  REPORTS: ["report.view"],
  AUDIT_LOGS: ["audit.view"],
  SETTINGS: ["settings.manage"],
};

export const requireFeaturePermission =
  (permission: ModulePermissionKey) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next(new Error("Unauthorized"));
      const permissions = await PermissionService.getActionPermissionsForUser({
        appUserId: req.user.appUserId,
        legacyRole: req.user.role,
      });
      if (!moduleActionPermissions[permission].some((key) => permissions[key])) {
        return next(
          new Error(`Forbidden: ${permission} permission is disabled for your role`),
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
