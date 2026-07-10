import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { RoleService } from "./role.service";

type RoleParams = {
  id: string;
};

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

export class RoleController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await RoleService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Roles fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async permissions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await RoleService.permissions(req.query, req.user);

      res.json({
        success: true,
        message: "Permissions fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(
    req: Request<RoleParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await RoleService.getById(req.params.id, req.user);

      res.json({
        success: true,
        message: "Role fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await RoleService.create(req.body, req.user);

      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "ROLES",
        entityId: result.id,
        newData: result,
      });

      res.status(201).json({
        success: true,
        message: "Role created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async update(
    req: Request<RoleParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await RoleService.update(req.params.id, req.body, req.user);

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ROLES",
        entityId: result.id,
        newData: result,
      });

      res.json({
        success: true,
        message: "Role updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updatePermissions(
    req: Request<RoleParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await RoleService.updatePermissions(
        req.params.id,
        req.body.permissionKeys,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ROLE_PERMISSIONS",
        entityId: result.id,
        newData: { permissionKeys: req.body.permissionKeys },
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
}
