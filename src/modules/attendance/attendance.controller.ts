import { Request, Response, NextFunction } from "express";
import { AuditAction } from "@prisma/client";
import { AttendanceService } from "./attendance.service";
import { AuditLogService } from "../audit-logs/audit-log.service";

type AttendanceParams = {
  id: string;
};

type EmployeeParams = {
  employeeId: string;
};

type RangeQuery = {
  from: string;
  to: string;
};

type AttendanceBatchDecisionAction = "approve" | "reject" | "lock" | "reopen";

const actingUserId = (req: Request) => req.user.appUserId ?? req.user.id;

const auditActor = (req: Request) => ({
  userId: req.user.id,
  appUserId: req.user.appUserId ?? undefined,
  employeeId: req.user.employeeId,
  ipAddress: req.ip,
  skipRelationValidation: true,
});

const auditActionForDecision = (action: AttendanceBatchDecisionAction) => {
  if (action === "approve") return AuditAction.APPROVE;
  if (action === "reject") return AuditAction.REJECT;
  return AuditAction.UPDATE;
};

export class AttendanceController {
  private static async bulkDecision(
    action: AttendanceBatchDecisionAction,
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.bulkWorkflowDecision(
        action,
        req.body.records,
        { reason: req.body.reason },
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: auditActionForDecision(action),
        module: "ATTENDANCE_BULK_DECISION",
        newData: {
          action,
          reason: req.body.reason,
          summary: result.summary,
          results: result.results,
        },
      });

      res.json({
        success: result.success,
        message: `Bulk attendance ${action} processed`,
        summary: result.summary,
        results: result.results,
      });
    } catch (error) {
      next(error);
    }
  }

  static bulkApprove(req: Request, res: Response, next: NextFunction) {
    return AttendanceController.bulkDecision("approve", req, res, next);
  }

  static bulkReject(req: Request, res: Response, next: NextFunction) {
    return AttendanceController.bulkDecision("reject", req, res, next);
  }

  static bulkLock(req: Request, res: Response, next: NextFunction) {
    return AttendanceController.bulkDecision("lock", req, res, next);
  }

  static bulkReopen(req: Request, res: Response, next: NextFunction) {
    return AttendanceController.bulkDecision("reopen", req, res, next);
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AttendanceService.list(req.query, req.user);

      res.json({
        success: true,
        message: "Attendance list fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AttendanceService.createAttendance(
        req.body,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "ATTENDANCE",
        newData: result,
      });
      res.status(201).json({
        success: true,
        message: "Attendance added successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulk(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AttendanceService.bulkAttendance(
        req.body.records,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "CREATE",
        module: "ATTENDANCE_BULK",
        newData: {
          count: result.createdCount,
          skippedCount: result.skippedCount,
          conflicts: result.conflicts,
          summary: result.summary,
        },
      });
      res.status(201).json({
        success: result.success,
        message: result.conflictMessage
          ? "Bulk attendance partially processed"
          : "Bulk attendance processed successfully",
        data: result,
        summary: result.summary,
        results: result.results,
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
      const result = await AttendanceService.listByEmployee(
        req.params.employeeId,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "Attendance fetched successfully",
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listMyRange(
    req: Request<Record<string, never>, unknown, unknown, RangeQuery>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const employeeId = req.user.employeeId ?? req.user.id;
      const result = await AttendanceService.listByRange(
        employeeId,
        req.query.from,
        req.query.to,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "My attendance range fetched successfully",
        data: result.data,
        pagination: result.pagination,
        rangeSummary: result.rangeSummary,
      });
    } catch (error) {
      next(error);
    }
  }

  static async listByRange(
    req: Request<EmployeeParams, unknown, unknown, RangeQuery>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.listByRange(
        req.params.employeeId,
        req.query.from,
        req.query.to,
        req.user,
        req.query,
      );

      res.json({
        success: true,
        message: "Attendance range fetched successfully",
        data: result.data,
        pagination: result.pagination,
        rangeSummary: result.rangeSummary,
      });
    } catch (error) {
      next(error);
    }
  }

  static async update(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.updateAttendance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ATTENDANCE",
        newData: {
          attendance: result,
          reason: req.body.reason,
        },
      });
      res.json({
        success: true,
        message: "Attendance updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async delete(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.deleteAttendance(
        req.params.id,
        req.user,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "ATTENDANCE",
        newData: {
          deletedRecord: result,
        },
      });
      res.json({
        success: true,
        message: "Attendance deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkUpdate(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AttendanceService.bulkUpdateAttendance(
        req.body.records,
        req.user,
        actingUserId(req),
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ATTENDANCE_BULK",
        newData: {
          count: result.updatedCount,
          attendanceIds: req.body.records.map(
            (record: { attendanceId: string }) => record.attendanceId,
          ),
          summary: result.summary,
        },
      });
      res.json({
        success: result.success,
        message: "Bulk attendance updated successfully",
        data: result.records,
        summary: result.summary,
        results: result.results,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkDelete(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await AttendanceService.bulkDeleteAttendance(
        req.body.attendanceIds,
        req.user,
        req.body.reason,
      );
      await AuditLogService.log({
        ...auditActor(req),
        action: "DELETE",
        module: "ATTENDANCE_BULK",
        newData: {
          count: result.length,
          attendanceIds: req.body.attendanceIds,
          reason: req.body.reason,
        },
      });
      res.json({
        success: true,
        message: "Bulk attendance deleted successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async approve(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.approveAttendance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "APPROVE",
        module: "ATTENDANCE",
        entityId: result.id,
        newData: { attendance: result, reason: req.body.reason },
      });

      res.json({
        success: true,
        message: "Attendance approved successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reject(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.rejectAttendance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "REJECT",
        module: "ATTENDANCE",
        entityId: result.id,
        newData: { attendance: result, reason: req.body.reason },
      });

      res.json({
        success: true,
        message: "Attendance rejected successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async lock(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.lockAttendance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ATTENDANCE_LOCK",
        entityId: result.id,
        newData: { attendance: result, reason: req.body.reason },
      });

      res.json({
        success: true,
        message: "Attendance locked successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reopen(
    req: Request<AttendanceParams>,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await AttendanceService.reopenAttendance(
        req.params.id,
        req.body,
        req.user,
        actingUserId(req),
      );

      await AuditLogService.log({
        ...auditActor(req),
        action: "UPDATE",
        module: "ATTENDANCE_REOPEN",
        entityId: result.id,
        newData: { attendance: result, reason: req.body.reason },
      });

      res.json({
        success: true,
        message: "Attendance reopened successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
