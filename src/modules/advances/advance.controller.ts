import { Request, Response, NextFunction } from "express";
import { AdvanceService } from "./advance.service";
import { AuditLogService } from "../audit-logs/audit-log.service";

type AdvanceParams = {
  id: string;
};

type ManualDeductionParams = {
  id: string;
};

type EmployeeParams = {
  employeeId: string;
};

type CycleQuery = {
  cycleStartDate: string;
  cycleEndDate: string;
};

type ManualDeductionQuery = {
  periodStart: string;
  periodEnd: string;
};

const actingUserId = (req: Request) => req.user.appUserId ?? req.user.id;

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

export class AdvanceController {
  static async deductionPreview(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.deductionPreview(
        req.body,
        req.user,
      );

      res.json({
        success: true,
        message: "Advance deduction preview generated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.createAdvance(
        req.body,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "ADVANCE",
        newData: result,
      });
      res.status(201).json({
        success: true,
        message: "Advance created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkCreate(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.bulkCreateAdvances(
        req.body.records,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "ADVANCE",
        newData: {
          batch: true,
          summary: result.summary,
          results: result.results,
        },
      });

      res.status(207).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.listAdvances(
        req.query,
        req.user,
      );

      res.json({
        success: true,
        message: "Advances fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listManualDeductions(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.listManualDeductions(
        req.query,
        req.user,
      );

      res.json({
        success: true,
        message: "Manual advance deductions fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async my(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.myAdvances(
        req.user.employeeId,
        req.query,
      );

      res.json({
        success: true,
        message: "My advances fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(
    req: Request<AdvanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.getAdvanceById(
        req.params.id,
        req.user,
      );

      res.json({
        success: true,
        message: "Advance fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listByEmployee(
    req: Request<EmployeeParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.listByEmployee(
        req.params.employeeId,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "Employee advances fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listByCycle(
    req: Request<EmployeeParams, unknown, unknown, CycleQuery>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.listByCycle(
        req.params.employeeId,
        req.query.cycleStartDate,
        req.query.cycleEndDate,
        req.user,
      );

      res.json({
        success: true,
        message: "Cycle advances fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getManualDeduction(
    req: Request<EmployeeParams, unknown, unknown, ManualDeductionQuery>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.getManualDeduction(
        req.params.employeeId,
        req.query.periodStart,
        req.query.periodEnd,
        req.user,
      );

      res.json({
        success: true,
        message: "Manual advance deduction fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async upsertManualDeduction(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.upsertManualDeduction(
        req.body,
        req.user,
        req.user.id,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ADVANCE",
        newData: result,
      });

      res.json({
        success: true,
        message: "Manual advance deduction saved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkUpsertManualDeductions(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.bulkUpsertManualDeductions(
        req.body.records,
        req.user,
        req.user.id,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ADVANCE",
        newData: {
          batch: true,
          manualDeductions: true,
          summary: result.summary,
          results: result.results,
        },
      });

      res.status(207).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async deleteManualDeduction(
    req: Request<ManualDeductionParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.deleteManualDeduction(
        req.params.id,
        req.user,
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "ADVANCE",
        newData: {
          deletedManualDeduction: result,
        },
      });

      res.json({
        success: true,
        message: "Manual advance deduction deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async update(
    req: Request<AdvanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.updateAdvance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ADVANCE",
        newData: {
          advance: result,
          reason: req.body.reason,
        },
      });
      res.json({
        success: true,
        message: "Advance updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async delete(
    req: Request<AdvanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.deleteAdvance(
        req.params.id,
        req.user,
        req.body.reason,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "ADVANCE",
        newData: {
          deletedAdvance: result,
          reason: req.body.reason,
        },
      });
      res.json({
        success: true,
        message: "Advance deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async approve(
    req: Request<AdvanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.approveAdvance(
        req.params.id,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "APPROVE",
        module: "ADVANCE",
        entityId: result.id,
        newData: result,
      });

      res.json({
        success: true,
        message: "Advance approved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkApprove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.bulkDecideAdvances(
        "approve",
        req.body.records,
        req.user,
        req.body.reason,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "APPROVE",
        module: "ADVANCE",
        newData: {
          batch: true,
          summary: result.summary,
          results: result.results,
        },
      });

      res.status(207).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async reject(
    req: Request<AdvanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AdvanceService.rejectAdvance(
        req.params.id,
        req.user,
        req.body.reason,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "REJECT",
        module: "ADVANCE",
        entityId: result.id,
        newData: { advance: result, reason: req.body.reason },
      });

      res.json({
        success: true,
        message: "Advance rejected successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkReject(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AdvanceService.bulkDecideAdvances(
        "reject",
        req.body.records,
        req.user,
        req.body.reason,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "REJECT",
        module: "ADVANCE",
        newData: {
          batch: true,
          reason: req.body.reason,
          summary: result.summary,
          results: result.results,
        },
      });

      res.status(207).json(result);
    } catch (error) {
      next(error);
    }
  }
}
