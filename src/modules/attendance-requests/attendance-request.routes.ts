import { NextFunction, Request, Response, Router } from "express";
import { AttendanceRequestController } from "./attendance-request.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  attendanceRequestDateFilterSchema,
  attendanceRequestDecisionSchema,
  createAttendanceRequestSchema,
  rejectAttendanceRequestSchema,
} from "./attendance-request.validator";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { PermissionService } from "../permissions/permission.service";
import { AppError } from "../../shared/utils/app-error";

const router = Router();

router.use(authMiddleware);

const requireAttendanceDecisionPermission = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const permission =
      req.body.action === "REJECT" ? "attendance.reject" : "attendance.approve";
    const allowed = await PermissionService.hasActionPermission({
      appUserId: req.user.appUserId,
      legacyRole: req.user.role,
      permission,
    });

    if (!allowed) {
      return next(
        new AppError(`Forbidden: ${permission} permission is required`, 403),
      );
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

router.post(
  "/",
  requireActionPermission("attendance.view_own"),
  validate(createAttendanceRequestSchema),
  AttendanceRequestController.create,
);

router.get(
  "/my",
  requireActionPermission("attendance.view_own"),
  validate(attendanceRequestDateFilterSchema),
  AttendanceRequestController.myRequests,
);

router.get(
  "/pending",
  requireActionPermission("attendance.view_all"),
  validate(attendanceRequestDateFilterSchema),
  AttendanceRequestController.pendingRequests,
);

router.patch(
  "/decision",
  validate(attendanceRequestDecisionSchema),
  requireAttendanceDecisionPermission,
  AttendanceRequestController.decision,
);

router.patch(
  "/:id/approve",
  requireActionPermission("attendance.approve"),
  AttendanceRequestController.approve,
);

router.patch(
  "/:id/reject",
  requireActionPermission("attendance.reject"),
  validate(rejectAttendanceRequestSchema),
  AttendanceRequestController.reject,
);

router.delete(
  "/:id",
  requireActionPermission("attendance.view_own"),
  AttendanceRequestController.deleteOwn,
);

export default router;
