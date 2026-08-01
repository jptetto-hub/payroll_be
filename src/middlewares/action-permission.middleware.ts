import { NextFunction, Request, Response } from "express";
import { PermissionService } from "../modules/permissions/permission.service";
import { AppError } from "../shared/utils/app-error";

export const requireActionPermission =
  (permission: string) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return next(new Error("Unauthorized"));
      }

      const allowed = await PermissionService.hasActionPermission({
        appUserId: req.user.appUserId,
        legacyRole: req.user.role,
        permission,
      });

      if (!allowed) {
        return next(
          new AppError(
            `Forbidden: ${permission} permission is required`,
            403,
          ),
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };

export const requireAnyActionPermission =
  (permissions: readonly string[]) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return next(new Error("Unauthorized"));
      }

      const assigned = await PermissionService.getActionPermissionsForUser({
        appUserId: req.user.appUserId,
        legacyRole: req.user.role,
      });
      const allowed = permissions.some(
        (permission) => assigned[permission] === true,
      );

      if (!allowed) {
        return next(
          new AppError(
            `Forbidden: one of ${permissions.join(", ")} is required`,
            403,
          ),
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
