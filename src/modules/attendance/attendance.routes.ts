import { Router } from "express";
import { AttendanceController } from "./attendance.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import {
  bulkAttendanceSchema,
  createAttendanceSchema,
  rangeQuerySchema,
  updateAttendanceSchema,
  bulkDeleteAttendanceSchema,
  bulkUpdateAttendanceSchema,
  attendanceDecisionSchema,
  bulkAttendanceDecisionSchema,
} from "./attendance.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/",
  requireActionPermission("attendance.create"),
  validate(createAttendanceSchema),
  AttendanceController.create,
);

router.post(
  "/bulk",
  requireActionPermission("attendance.create"),
  validate(bulkAttendanceSchema),
  AttendanceController.bulk,
);

router.get(
  "/",
  requireActionPermission("attendance.view_all"),
  AttendanceController.list,
);

router.get(
  "/my/range",
  requireActionPermission("attendance.view_own"),
  validate(rangeQuerySchema),
  AttendanceController.listMyRange,
);

router.get(
  "/employee/:employeeId",
  requireActionPermission("attendance.view_all"),
  AttendanceController.listByEmployee,
);

router.get(
  "/employee/:employeeId/range",
  requireActionPermission("attendance.view_all"),
  validate(rangeQuerySchema),
  AttendanceController.listByRange,
);

router.patch(
  "/bulk/update",
  requireActionPermission("attendance.edit"),
  validate(bulkUpdateAttendanceSchema),
  AttendanceController.bulkUpdate,
);

router.post(
  "/bulk/approve",
  requireActionPermission("attendance.approve"),
  validate(bulkAttendanceDecisionSchema),
  AttendanceController.bulkApprove,
);

router.post(
  "/bulk/reject",
  requireActionPermission("attendance.reject"),
  validate(bulkAttendanceDecisionSchema),
  AttendanceController.bulkReject,
);

router.post(
  "/bulk/lock",
  requireActionPermission("attendance.lock"),
  validate(bulkAttendanceDecisionSchema),
  AttendanceController.bulkLock,
);

router.post(
  "/bulk/reopen",
  requireActionPermission("attendance.reopen"),
  validate(bulkAttendanceDecisionSchema),
  AttendanceController.bulkReopen,
);

router.delete(
  "/bulk/delete",
  requireActionPermission("attendance.delete"),
  validate(bulkDeleteAttendanceSchema),
  AttendanceController.bulkDelete,
);

router.patch(
  "/:id",
  requireActionPermission("attendance.edit"),
  validate(updateAttendanceSchema),
  AttendanceController.update,
);

router.post(
  "/:id/approve",
  requireActionPermission("attendance.approve"),
  validate(attendanceDecisionSchema),
  AttendanceController.approve,
);

router.post(
  "/:id/reject",
  requireActionPermission("attendance.reject"),
  validate(attendanceDecisionSchema),
  AttendanceController.reject,
);

router.post(
  "/:id/lock",
  requireActionPermission("attendance.lock"),
  validate(attendanceDecisionSchema),
  AttendanceController.lock,
);

router.post(
  "/:id/reopen",
  requireActionPermission("attendance.reopen"),
  validate(attendanceDecisionSchema),
  AttendanceController.reopen,
);

router.delete(
  "/:id",
  requireActionPermission("attendance.delete"),
  AttendanceController.delete,
);

export default router;
