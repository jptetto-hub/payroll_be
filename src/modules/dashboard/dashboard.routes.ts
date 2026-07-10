import { Router } from "express";
import { DashboardController } from "./dashboard.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { cacheForSeconds } from "../../middlewares/cacheHeaders.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.post(
  "/summary/refresh",
  requireActionPermission("dashboard.view"),
  DashboardController.refreshSummary,
);
router.get(
  "/summary",
  requireActionPermission("dashboard.view"),
  cacheForSeconds(30),
  DashboardController.summary,
);
router.get(
  "/recent-payroll",
  requireActionPermission("dashboard.view"),
  cacheForSeconds(30),
  DashboardController.recentPayroll,
);
router.get(
  "/recent-activities",
  requireActionPermission("dashboard.view"),
  cacheForSeconds(30),
  DashboardController.recentActivities,
);
router.get(
  "/analytics",
  requireActionPermission("dashboard.view"),
  cacheForSeconds(60),
  DashboardController.analytics,
);
router.get(
  "/",
  requireActionPermission("dashboard.view"),
  DashboardController.summary,
);

export default router;
