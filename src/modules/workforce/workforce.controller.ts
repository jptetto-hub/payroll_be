import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { WorkforceService } from "./workforce.service";

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const audit = (req: Request, module: string, action: "CREATE" | "UPDATE" | "APPROVE", data: any) => AuditLogService.log({ userId: req.user.id, appUserId: req.user.appUserId ?? undefined, action, module, newData: data, ipAddress: req.ip, skipRelationValidation: true });

export class WorkforceController {
  static overview(req: Request, res: Response, next: NextFunction) { WorkforceService.overview(req.user).then((data) => ok(res, data)).catch(next); }
  static createBranch(req: Request, res: Response, next: NextFunction) { WorkforceService.createBranch(req.body).then(async (data) => { await audit(req, "BRANCH", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static createLocation(req: Request, res: Response, next: NextFunction) { WorkforceService.createLocation(req.body).then(async (data) => { await audit(req, "LOCATION", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static createShift(req: Request, res: Response, next: NextFunction) { WorkforceService.createShift(req.body).then(async (data) => { await audit(req, "SHIFT", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static assignShift(req: Request, res: Response, next: NextFunction) { WorkforceService.assignShift(req.body, req.user).then(async (data) => { await audit(req, "SHIFT_ASSIGNMENT", "CREATE", { ...req.body, ...data }); return ok(res, data, 201); }).catch(next); }
  static createHoliday(req: Request, res: Response, next: NextFunction) { WorkforceService.createHoliday(req.body).then(async (data) => { await audit(req, "HOLIDAY", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static createLeaveType(req: Request, res: Response, next: NextFunction) { WorkforceService.createLeaveType(req.body).then(async (data) => { await audit(req, "LEAVE_TYPE", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static listLeaves(req: Request, res: Response, next: NextFunction) { WorkforceService.listLeaveRequests(req.user, String(req.query.status || "") || undefined).then((data) => ok(res, data)).catch(next); }
  static listLeaveBalances(req: Request, res: Response, next: NextFunction) { WorkforceService.listLeaveBalances(req.user, req.query.employeeId ? String(req.query.employeeId) : undefined).then((data) => ok(res, data)).catch(next); }
  static runLeaveAccrual(req: Request, res: Response, next: NextFunction) { WorkforceService.runLeaveAccrual(req.body.asOf).then(async (data) => { await audit(req, "LEAVE_ACCRUAL", "UPDATE", data); return ok(res, data); }).catch(next); }
  static adjustLeaveBalance(req: Request, res: Response, next: NextFunction) { WorkforceService.adjustLeaveBalance(req.body, req.user).then(async (data) => { await audit(req, "LEAVE_BALANCE", "UPDATE", data); return ok(res, data); }).catch(next); }
  static requestLeave(req: Request, res: Response, next: NextFunction) { WorkforceService.requestLeave(req.body, req.user).then(async (data) => { await audit(req, "LEAVE", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static reviewLeave(req: Request, res: Response, next: NextFunction) { WorkforceService.reviewLeave(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "LEAVE", "APPROVE", data); return ok(res, data); }).catch(next); }
  static requestRegularization(req: Request, res: Response, next: NextFunction) { WorkforceService.requestRegularization(req.body, req.user).then(async (data) => { await audit(req, "ATTENDANCE_REGULARIZATION", "CREATE", data); return ok(res, data, 201); }).catch(next); }
  static reviewRegularization(req: Request, res: Response, next: NextFunction) { WorkforceService.reviewRegularization(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "ATTENDANCE_REGULARIZATION", "APPROVE", data); return ok(res, data); }).catch(next); }
  static importPunches(req: Request, res: Response, next: NextFunction) { WorkforceService.importPunches(req.body.punches, req.user).then(async (data) => { await audit(req, "ATTENDANCE_PUNCH", "CREATE", data); return ok(res, data, 202); }).catch(next); }
  static reconcilePunches(req: Request, res: Response, next: NextFunction) { WorkforceService.reconcilePunches(req.body, req.user).then(async (data) => { await audit(req, "ATTENDANCE_PUNCH_RECONCILIATION", "UPDATE", { ...data, rows: undefined }); return ok(res, data, req.body.dryRun ? 200 : 202); }).catch(next); }
  static listScopes(req: Request, res: Response, next: NextFunction) { WorkforceService.listScopes(String(req.params.userId)).then((data) => ok(res, data)).catch(next); }
  static replaceScopes(req: Request, res: Response, next: NextFunction) { WorkforceService.replaceScopes(String(req.params.userId), req.body.scopes).then(async (data) => { await audit(req, "USER_SCOPE", "UPDATE", { userId: req.params.userId, scopes: data }); return ok(res, data); }).catch(next); }
}
