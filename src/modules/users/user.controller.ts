import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { UserService } from "./user.service";

type UserParams = {
  id: string;
};

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

export class UserController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await UserService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Users fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.getById(req.params.id, req.user);

      res.json({
        success: true,
        message: "User fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await UserService.create(req.body, req.user);

      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "USERS",
        entityId: result.id,
        newData: result,
      });

      res.status(201).json({
        success: true,
        message: "User created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async update(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.update(req.params.id, req.body, req.user);

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "USERS",
        entityId: result.id,
        newData: result,
      });

      res.json({
        success: true,
        message: "User updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateStatus(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.updateStatus(
        req.params.id,
        req.body.status,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "STATUS_CHANGE",
        module: "USERS",
        entityId: result.id,
        newData: { status: result.status },
      });

      res.json({
        success: true,
        message: "User status updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkUpdateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await UserService.bulkUpdateStatus(
        req.body.userIds,
        req.body.status,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "STATUS_CHANGE",
        module: "USERS",
        newData: {
          status: req.body.status,
          summary: result.summary,
          results: result.results,
        },
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async bulkAssignRoles(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await UserService.bulkAssignRoles(
        req.body.userIds,
        req.body.roleCodes,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "ROLE_CHANGE",
        module: "USER_ROLES",
        newData: {
          roleCodes: req.body.roleCodes,
          summary: result.summary,
          results: result.results,
        },
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  static async resetPassword(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.resetPassword(
        req.params.id,
        req.body.password,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "USER_PASSWORD",
        entityId: result.id,
        newData: { userId: result.id },
      });

      res.json({
        success: true,
        message: "User password reset successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async resetMfa(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.resetMfa(req.params.id, req.user);

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "USER_MFA",
        entityId: result.id,
        newData: { userId: result.id, mfaEnabled: false },
      });

      res.json({
        success: true,
        message: "User MFA reset successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async assignRoles(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.assignRoles(
        req.params.id,
        req.body.roleCodes,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "ROLE_CHANGE",
        module: "USER_ROLES",
        entityId: result?.id,
        newData: { roleCodes: req.body.roleCodes },
      });

      res.json({
        success: true,
        message: "User roles updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async assignPermissions(
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await UserService.assignPermissions(
        req.params.id,
        req.body.permissions,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "USER_PERMISSIONS",
        entityId: result?.id,
        newData: { permissions: req.body.permissions },
      });

      res.json({
        success: true,
        message: "User permissions updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
