import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { OrganizationService } from "./organization.service";

type IdParams = { id: string };

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

export class OrganizationController {
  static async listDepartments(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.listDepartments(req.query);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async createDepartment(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.createDepartment(req.body, req.user);
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "DEPARTMENT",
        entityId: data.id,
        newData: data,
      });
      res.status(201).json({
        success: true,
        message: "Department created successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateDepartment(
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.updateDepartment(
        req.params.id,
        req.body,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "DEPARTMENT",
        entityId: data.id,
        newData: data,
      });
      res.json({
        success: true,
        message: "Department updated successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async deactivateDepartment(
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.deactivateDepartment(
        req.params.id,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "DEPARTMENT",
        entityId: data.id,
        newData: { isActive: false },
      });
      res.json({
        success: true,
        message: "Department deactivated successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listDesignations(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.listDesignations(req.query);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async createDesignation(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.createDesignation(
        req.body,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "DESIGNATION",
        entityId: data.id,
        newData: data,
      });
      res.status(201).json({
        success: true,
        message: "Designation created successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateDesignation(
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.updateDesignation(
        req.params.id,
        req.body,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "DESIGNATION",
        entityId: data.id,
        newData: data,
      });
      res.json({
        success: true,
        message: "Designation updated successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  static async deactivateDesignation(
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const data = await OrganizationService.deactivateDesignation(
        req.params.id,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "DESIGNATION",
        entityId: data.id,
        newData: { isActive: false },
      });
      res.json({
        success: true,
        message: "Designation deactivated successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }
}
