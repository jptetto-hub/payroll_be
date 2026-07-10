import { Request, Response, NextFunction } from "express";
import { PayslipService } from "./payslip.service";
import { PayslipRepository } from "./payslip.repository";
import { AuditLogService } from "../audit-logs/audit-log.service";

type PayslipParams = {
  id: string;
};

type PayrollParams = {
  payrollId: string;
};

type EmployeeParams = {
  employeeId: string;
};

type PayslipBatchResult = {
  payslipId: string | null;
  payrollId: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  message: string;
};

const buildPayslipBatchSummary = (
  totalSelected: number,
  results: PayslipBatchResult[],
) => ({
  totalSelected,
  processed: results.filter((item) => item.status === "SUCCESS").length,
  skipped: results.filter((item) => item.status === "SKIPPED").length,
  failed: results.filter((item) => item.status === "FAILED").length,
});

const buildPayslipBatchResult = (
  payslip: Awaited<ReturnType<typeof PayslipRepository.findRetryTarget>> | null,
  status: PayslipBatchResult["status"],
  message: string,
): PayslipBatchResult => ({
  payslipId: payslip?.id ?? null,
  payrollId: payslip?.payrollId ?? null,
  employeeId: payslip?.employeeId ?? null,
  employeeCode: payslip?.employee?.employeeCode ?? null,
  employeeName: payslip?.employee?.name ?? null,
  status,
  message,
});

export class PayslipController {
  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PayslipService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Payslips fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async my(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PayslipService.myPayslips(
        req.user.employeeId,
        req.query,
      );

      res.json({
        success: true,
        message: "My payslips fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(
    req: Request<PayslipParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayslipService.getById(req.params.id, req.user);

      res.json({
        success: true,
        message: "Payslip fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getByPayroll(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayslipService.getByPayroll(
        req.params.payrollId,
        req.user,
      );

      res.json({
        success: true,
        message: "Payroll payslip fetched successfully",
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
      const result = await PayslipService.listByEmployee(
        req.params.employeeId,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "Employee payslips fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async retryGeneration(
    req: Request<PayslipParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      await PayslipService.retryGeneration(req.params.id, req.user);

      res.json({
        success: true,
        message: "Payslip generation retry queued",
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkRetryGeneration(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const records = req.body.records as { payslipId: string }[];
      const seenPayslipIds = new Set<string>();
      const results: PayslipBatchResult[] = [];

      for (const record of records) {
        const payslip = await PayslipRepository.findRetryTarget(record.payslipId);

        if (seenPayslipIds.has(record.payslipId)) {
          results.push(
            buildPayslipBatchResult(
              payslip,
              "SKIPPED",
              "Duplicate payslip in this batch was skipped",
            ),
          );
          continue;
        }

        seenPayslipIds.add(record.payslipId);

        try {
          const retryTarget = await PayslipService.retryGeneration(
            record.payslipId,
            req.user,
          );

          results.push({
            payslipId: retryTarget.id,
            payrollId: retryTarget.payrollId,
            employeeId: retryTarget.employeeId,
            employeeCode: retryTarget.employee.employeeCode,
            employeeName: retryTarget.employee.name,
            status: "SUCCESS",
            message: "Payslip generation retry queued",
          });
        } catch (error) {
          results.push(
            buildPayslipBatchResult(
              payslip,
              "FAILED",
              error instanceof Error
                ? error.message
                : "Payslip generation retry failed",
            ),
          );
        }
      }

      const summary = buildPayslipBatchSummary(records.length, results);

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "CREATE",
        module: "PAYSLIP_RETRY",
        newData: {
          batch: true,
          summary,
          results,
        },
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.status(207).json({
        success: true,
        message: "Bulk payslip retry processed",
        summary,
        results,
      });
    } catch (error) {
      next(error);
    }
  }
}
