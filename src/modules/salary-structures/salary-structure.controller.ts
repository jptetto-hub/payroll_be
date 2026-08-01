import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { SalaryStructureService } from "./salary-structure.service";

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

export class SalaryStructureController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SalaryStructureService.list(req.query);
      res.json({ success: true, message: "Salary structures fetched", data });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SalaryStructureService.create(req.body);
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "SALARY_STRUCTURES",
        entityId: data.id,
        newData: data,
      });
      res.status(201).json({ success: true, message: "Salary structure created", data });
    } catch (error) {
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SalaryStructureService.update(String(req.params.id), req.body);
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "SALARY_STRUCTURES",
        entityId: data.id,
        newData: data,
      });
      res.json({ success: true, message: "Salary structure updated", data });
    } catch (error) {
      next(error);
    }
  }

  static async deactivate(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SalaryStructureService.deactivate(String(req.params.id));
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "SALARY_STRUCTURES",
        entityId: data.id,
        newData: { isActive: false },
      });
      res.json({ success: true, message: "Salary structure deactivated", data });
    } catch (error) {
      next(error);
    }
  }
}
