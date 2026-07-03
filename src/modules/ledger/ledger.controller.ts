import { Request, Response, NextFunction } from "express";
import { LedgerService } from "./ledger.service";
import { AuditLogService } from "../audit-logs/audit-log.service";

type EmployeeParams = {
  employeeId: string;
};

type PayrollParams = {
  payrollId: string;
};

type LedgerParams = {
  id: string;
};

export class LedgerController {
  static async createAdjustment(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await LedgerService.createManualAdjustment({
        employeeId: req.body.employeeId,
        debit: req.body.debit,
        credit: req.body.credit,
        date: req.body.date,
        reason: req.body.reason,
        currentRole: req.user.role,
        actingUserId: req.user.appUserId ?? req.user.id,
      });

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        employeeId: req.user.employeeId,
        action: "CREATE",
        module: "LEDGER_ADJUSTMENT",
        entityId: result.id,
        newData: result,
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.status(201).json({
        success: true,
        message: "Ledger adjustment created successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await LedgerService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Ledger entries fetched successfully",
        data: result.data,
        pagination: result.pagination,
        summary: result.summary,
      });
    } catch (error) {
      next(error);
    }
  }

  static async my(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await LedgerService.myLedger(req.user.id, req.query);

      res.json({
        success: true,
        message: "My ledger fetched successfully",
        data: result.data,
        pagination: result.pagination,
        summary: result.summary,
      });
    } catch (error) {
      next(error);
    }
  }

  static async detail(
    req: Request<LedgerParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const entry = await LedgerService.detail(req.params.id, req.user);

      res.json({
        success: true,
        message: "Ledger entry fetched successfully",
        data: entry,
      });
    } catch (error) {
      next(error);
    }
  }

  static async employeeLedger(
    req: Request<EmployeeParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await LedgerService.employeeLedger(
        req.params.employeeId,
        req.user.role,
        req.query,
      );

      res.json({
        success: true,
        message: "Employee ledger fetched successfully",
        data: result.data,
        pagination: result.pagination,
        summary: result.summary,
      });
    } catch (error) {
      next(error);
    }
  }

  static async payrollLedger(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await LedgerService.payrollLedger(
        req.params.payrollId,
        req.user.role,
        req.query,
      );

      res.json({
        success: true,
        message: "Payroll ledger fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }
}
