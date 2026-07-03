import { Router } from "express";
import { Role } from "@prisma/client";
import { AttendanceController } from "./attendance.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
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
} from "./attendance.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.create"),
  validate(createAttendanceSchema),
  AttendanceController.create,
);

router.post(
  "/bulk",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.create"),
  validate(bulkAttendanceSchema),
  AttendanceController.bulk,
);

router.get(
  "/",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  AttendanceController.list,
);

router.get(
  "/employee/:employeeId",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER),
  AttendanceController.listByEmployee,
);

router.get(
  "/employee/:employeeId/range",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER),
  validate(rangeQuerySchema),
  AttendanceController.listByRange,
);

router.patch(
  "/bulk/update",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.edit"),
  validate(bulkUpdateAttendanceSchema),
  AttendanceController.bulkUpdate,
);

router.delete(
  "/bulk/delete",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("attendance.delete"),
  validate(bulkDeleteAttendanceSchema),
  AttendanceController.bulkDelete,
);

router.patch(
  "/:id",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.edit"),
  validate(updateAttendanceSchema),
  AttendanceController.update,
);

router.post(
  "/:id/approve",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.approve"),
  validate(attendanceDecisionSchema),
  AttendanceController.approve,
);

router.post(
  "/:id/reject",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.reject"),
  validate(attendanceDecisionSchema),
  AttendanceController.reject,
);

router.post(
  "/:id/lock",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("attendance.lock"),
  validate(attendanceDecisionSchema),
  AttendanceController.lock,
);

router.post(
  "/:id/reopen",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("attendance.reopen"),
  validate(attendanceDecisionSchema),
  AttendanceController.reopen,
);

router.delete(
  "/:id",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("attendance.delete"),
  AttendanceController.delete,
);

export default router;
