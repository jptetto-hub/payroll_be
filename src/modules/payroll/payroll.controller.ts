import { Request, Response, NextFunction } from "express";
import { PayrollService } from "./payroll.service";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { SchedulerRunStatus } from "@prisma/client";
import { SchedulerRepository } from "../scheduler/scheduler.repository";
import { payrollSchedulerQueue } from "../../jobs/payrollScheduler.queue";
import { requireTenantSlugForJob } from "../../jobs/job-tenant";
import { PayrollRepository } from "./payroll.repository";

type PayrollParams = {
  id: string;
};

type EmployeeParams = {
  employeeId: string;
};

type PayrollBatchResult = {
  payrollId: string | null;
  jobId: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  message: string;
};

const buildPayrollBatchSummary = (
  totalSelected: number,
  results: PayrollBatchResult[],
) => ({
  totalSelected,
  processed: results.filter((item) => item.status === "SUCCESS").length,
  skipped: results.filter((item) => item.status === "SKIPPED").length,
  failed: results.filter((item) => item.status === "FAILED").length,
});

const buildPayrollBatchResult = (
  payroll: Awaited<ReturnType<typeof PayrollRepository.findById>> | null,
  status: PayrollBatchResult["status"],
  message: string,
): PayrollBatchResult => ({
  payrollId: payroll?.id ?? null,
  jobId: null,
  employeeId: payroll?.employeeId ?? null,
  employeeCode: payroll?.employee?.employeeCode ?? null,
  employeeName: payroll?.employee?.name ?? null,
  status,
  message,
});

export class PayrollController {
  static async generate(req: Request, res: Response, next: NextFunction) {
    try {
      await PayrollService.ensureCanGeneratePayroll(
        req.body.employeeId,
        req.user,
      );

      const existingRun = await SchedulerRepository.findActiveSinglePayrollRun({
        employeeId: req.body.employeeId,
        periodStart: req.body.periodStart,
        periodEnd: req.body.periodEnd,
      });

      if (existingRun) {
        return res.status(202).json({
          success: true,
          message: "Payroll generation is already queued",
          data: {
            jobId: existingRun.id,
            status: existingRun.status,
            reused: true,
          },
        });
      }

      const existingPayroll = await PayrollRepository.findActivePayroll(
        req.body.employeeId,
        new Date(`${req.body.periodStart}T00:00:00.000Z`),
        new Date(`${req.body.periodEnd}T00:00:00.000Z`),
      );

      if (existingPayroll) {
        return res.status(409).json({
          success: false,
          message: "Active payroll already exists for this employee and period",
          data: {
            payrollId: existingPayroll.id,
            status: existingPayroll.status,
          },
        });
      }

      const run = await SchedulerRepository.createRun({
        name: "MANUAL_SINGLE_PAYROLL_GENERATION",
        status: SchedulerRunStatus.PENDING,
        totalEmployees: 1,
        metadata: {
          mode: "BACKGROUND",
          employeeId: req.body.employeeId,
          periodStart: req.body.periodStart,
          periodEnd: req.body.periodEnd,
          lateDeductionAllocation: req.body.lateDeductionAllocation,
          triggeredBy: req.user.id,
          triggeredAt: new Date().toISOString(),
        },
      });

      try {
        await payrollSchedulerQueue.add(
          "single-payroll-generation",
          {
            runId: run.id,
            tenantSlug: requireTenantSlugForJob(),
            employeeId: req.body.employeeId,
            periodStart: req.body.periodStart,
            periodEnd: req.body.periodEnd,
            lateDeductionAllocation: req.body.lateDeductionAllocation,
            currentUserRole: req.user.role,
            userId: req.user.id,
            appUserId: req.user.appUserId ?? undefined,
            ipAddress: req.ip,
          },
          {
            jobId: run.id,
            attempts: 1,
            removeOnComplete: false,
            removeOnFail: false,
          },
        );
      } catch (error) {
        await SchedulerRepository.updateRun(run.id, {
          status: SchedulerRunStatus.FAILED,
          completedAt: new Date(),
          errorMessage:
            error instanceof Error ? error.message : "Failed to enqueue job",
        });

        throw error;
      }

      res.status(202).json({
        success: true,
        message: "Payroll generation queued",
        data: {
          jobId: run.id,
          status: run.status,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkGenerate(req: Request, res: Response, next: NextFunction) {
    try {
      const records = req.body.records as {
        employeeId: string;
        periodStart: string;
        periodEnd: string;
        lateDeductionAllocation?: unknown;
      }[];
      const seenKeys = new Set<string>();
      const results: PayrollBatchResult[] = [];

      for (const record of records) {
        const key = `${record.employeeId}|${record.periodStart}|${record.periodEnd}`;
        const employee = await PayrollRepository.findEmployee(record.employeeId);

        if (seenKeys.has(key)) {
          results.push({
            payrollId: null,
            jobId: null,
            employeeId: record.employeeId,
            employeeCode: employee?.employeeCode ?? null,
            employeeName: employee?.name ?? null,
            status: "SKIPPED",
            message: "Duplicate employee/period in this batch was skipped",
          });
          continue;
        }

        seenKeys.add(key);

        try {
          await PayrollService.ensureCanGeneratePayroll(
            record.employeeId,
            req.user,
          );

          const existingRun =
            await SchedulerRepository.findActiveSinglePayrollRun({
              employeeId: record.employeeId,
              periodStart: record.periodStart,
              periodEnd: record.periodEnd,
            });

          if (existingRun) {
            results.push({
              payrollId: null,
              jobId: existingRun.id,
              employeeId: record.employeeId,
              employeeCode: employee?.employeeCode ?? null,
              employeeName: employee?.name ?? null,
              status: "SKIPPED",
              message: "Payroll generation is already queued",
            });
            continue;
          }

          const existingPayroll = await PayrollRepository.findActivePayroll(
            record.employeeId,
            new Date(`${record.periodStart}T00:00:00.000Z`),
            new Date(`${record.periodEnd}T00:00:00.000Z`),
          );

          if (existingPayroll) {
            results.push({
              payrollId: existingPayroll.id,
              jobId: null,
              employeeId: record.employeeId,
              employeeCode: employee?.employeeCode ?? null,
              employeeName: employee?.name ?? null,
              status: "SKIPPED",
              message:
                "Active payroll already exists for this employee and period",
            });
            continue;
          }

          const run = await SchedulerRepository.createRun({
            name: "MANUAL_SINGLE_PAYROLL_GENERATION",
            status: SchedulerRunStatus.PENDING,
            totalEmployees: 1,
            metadata: {
              mode: "BACKGROUND",
              batch: true,
              employeeId: record.employeeId,
              periodStart: record.periodStart,
              periodEnd: record.periodEnd,
              lateDeductionAllocation: record.lateDeductionAllocation,
              triggeredBy: req.user.id,
              triggeredAt: new Date().toISOString(),
            },
          });

          await payrollSchedulerQueue.add(
            "single-payroll-generation",
            {
              runId: run.id,
              tenantSlug: requireTenantSlugForJob(),
              employeeId: record.employeeId,
              periodStart: record.periodStart,
              periodEnd: record.periodEnd,
              lateDeductionAllocation: record.lateDeductionAllocation,
              currentUserRole: req.user.role,
              userId: req.user.id,
              appUserId: req.user.appUserId ?? undefined,
              ipAddress: req.ip,
            },
            {
              jobId: run.id,
              attempts: 1,
              removeOnComplete: false,
              removeOnFail: false,
            },
          );

          results.push({
            payrollId: null,
            jobId: run.id,
            employeeId: record.employeeId,
            employeeCode: employee?.employeeCode ?? null,
            employeeName: employee?.name ?? null,
            status: "SUCCESS",
            message: "Payroll generation queued",
          });
        } catch (error) {
          results.push({
            payrollId: null,
            jobId: null,
            employeeId: record.employeeId,
            employeeCode: employee?.employeeCode ?? null,
            employeeName: employee?.name ?? null,
            status: "FAILED",
            message:
              error instanceof Error
                ? error.message
                : "Payroll generation queue failed",
          });
        }
      }

      const summary = buildPayrollBatchSummary(records.length, results);

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "PAYROLL_GENERATE",
        module: "PAYROLL",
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
        message: "Bulk payroll generation processed",
        summary,
        results,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkApprove(req: Request, res: Response, next: NextFunction) {
    try {
      const records = req.body.records as { payrollId: string }[];
      const seenPayrollIds = new Set<string>();
      const results: PayrollBatchResult[] = [];

      for (const record of records) {
        const payroll = await PayrollRepository.findById(record.payrollId);

        if (seenPayrollIds.has(record.payrollId)) {
          results.push(
            buildPayrollBatchResult(
              payroll,
              "SKIPPED",
              "Duplicate payroll in this batch was skipped",
            ),
          );
          continue;
        }

        seenPayrollIds.add(record.payrollId);

        try {
          const updated = await PayrollService.approvePayroll(
            record.payrollId,
            req.user,
            req.user.appUserId ?? req.user.id,
          );

          results.push({
            payrollId: updated.id,
            jobId: null,
            employeeId: updated.employeeId,
            employeeCode: payroll?.employee?.employeeCode ?? null,
            employeeName: payroll?.employee?.name ?? null,
            status: "SUCCESS",
            message: "Payroll approved successfully",
          });
        } catch (error) {
          results.push(
            buildPayrollBatchResult(
              payroll,
              "FAILED",
              error instanceof Error
                ? error.message
                : "Payroll approval failed",
            ),
          );
        }
      }

      const summary = buildPayrollBatchSummary(records.length, results);

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "APPROVE",
        module: "PAYROLL",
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
        message: "Bulk payroll approval processed",
        summary,
        results,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkMarkPaid(req: Request, res: Response, next: NextFunction) {
    try {
      const records = req.body.records as { payrollId: string }[];
      const seenPayrollIds = new Set<string>();
      const results: PayrollBatchResult[] = [];

      for (const record of records) {
        const payroll = await PayrollRepository.findById(record.payrollId);

        if (seenPayrollIds.has(record.payrollId)) {
          results.push(
            buildPayrollBatchResult(
              payroll,
              "SKIPPED",
              "Duplicate payroll in this batch was skipped",
            ),
          );
          continue;
        }

        seenPayrollIds.add(record.payrollId);

        try {
          const updated = await PayrollService.markPayrollPaid(
            record.payrollId,
            req.user,
            req.user.appUserId ?? req.user.id,
          );

          results.push({
            payrollId: updated.id,
            jobId: null,
            employeeId: updated.employeeId,
            employeeCode: payroll?.employee?.employeeCode ?? null,
            employeeName: payroll?.employee?.name ?? null,
            status: "SUCCESS",
            message: "Payroll marked paid successfully",
          });
        } catch (error) {
          results.push(
            buildPayrollBatchResult(
              payroll,
              "FAILED",
              error instanceof Error
                ? error.message
                : "Payroll mark paid failed",
            ),
          );
        }
      }

      const summary = buildPayrollBatchSummary(records.length, results);

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "UPDATE",
        module: "PAYROLL_PAYMENT",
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
        message: "Bulk payroll payment processed",
        summary,
        results,
      });
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PayrollService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Payrolls fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getById(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.getById(req.params.id, req.user);

      res.json({
        success: true,
        message: "Payroll fetched successfully",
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
      const result = await PayrollService.listByEmployee(
        req.params.employeeId,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "Employee payrolls fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async delete(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.cancelPayroll(
        req.params.id,
        req.user,
        req.body.reason,
        req.user.id,
        req.user.appUserId ?? undefined,
        req.ip,
      );

      res.json({
        success: true,
        message: "Payroll cancelled successfully and related records unlocked",
        data: {
          payroll: result.payroll,
          unlocked: result.unlocked,
          reversedAdvances: result.reversedAdvances,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async recalculate(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.recalculatePayroll(
        req.params.id,
        req.user,
        req.body.reason,
        req.user.id,
        req.user.appUserId ?? undefined,
      );
      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "PAYROLL_RECALCULATE",
        module: "PAYROLL",
        newData: {
          recalculation: result,
          reason: req.body.reason,
        },
        ipAddress: req.ip,
        skipRelationValidation: true,
      });
      res.json({
        success: true,
        message: "Payroll recalculated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async approve(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.approvePayroll(
        req.params.id,
        req.user,
        req.user.appUserId ?? req.user.id,
      );

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "APPROVE",
        module: "PAYROLL",
        entityId: result.id,
        newData: { payrollId: result.id, status: result.status },
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.json({
        success: true,
        message: "Payroll approved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async markPaid(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.markPayrollPaid(
        req.params.id,
        req.user,
        req.user.appUserId ?? req.user.id,
      );

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "UPDATE",
        module: "PAYROLL_PAYMENT",
        entityId: result.id,
        newData: { payrollId: result.id, status: result.status },
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.json({
        success: true,
        message: "Payroll marked paid successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reverse(
    req: Request<PayrollParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await PayrollService.reversePayroll(
        req.params.id,
        req.user,
        req.body.reason,
        req.user.appUserId ?? req.user.id,
      );

      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId ?? undefined,
        action: "UPDATE",
        module: "PAYROLL_REVERSE",
        entityId: result.payroll.id,
        newData: {
          payrollId: result.payroll.id,
          status: result.payroll.status,
          reason: req.body.reason,
          reversalLedger: result.reversalLedger,
        },
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.json({
        success: true,
        message: "Payroll reversed successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
