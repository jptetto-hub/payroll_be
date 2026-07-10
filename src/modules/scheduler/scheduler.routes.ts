import { Router } from "express";
import { SchedulerController } from "./scheduler.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get(
  "/manual-advance-reminders",
  requireActionPermission("scheduler.manage"),
  SchedulerController.manualAdvanceReminders,
);

router.post(
  "/run",
  requireActionPermission("scheduler.manage"),
  sensitiveActionRateLimiter,
  SchedulerController.runPayroll,
);

router.post(
  "/run-payroll",
  requireActionPermission("scheduler.manage"),
  sensitiveActionRateLimiter,
  SchedulerController.runPayroll,
);

router.get(
  "/runs",
  requireActionPermission("scheduler.manage"),
  SchedulerController.runs,
);
router.get(
  "/runs/:id/items",
  requireActionPermission("scheduler.manage"),
  SchedulerController.runItems,
);
router.get(
  "/runs/:id",
  requireActionPermission("scheduler.manage"),
  SchedulerController.runStatus,
);

export default router;
