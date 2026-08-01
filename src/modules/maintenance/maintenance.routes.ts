import { Router } from "express";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { MaintenanceController } from "./maintenance.controller";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";

const router = Router();

router.use(authMiddleware, requireActionPermission("backup.manage"));

router.get("/restart/status", MaintenanceController.restartStatus);

router.post(
  "/restart",
  sensitiveActionRateLimiter,
  MaintenanceController.restartServices,
);

router.post(
  "/restart/dismiss",
  sensitiveActionRateLimiter,
  MaintenanceController.dismissRestart,
);

router.get("/backups", MaintenanceController.listBackups);

router.get("/backups/operations/:id", MaintenanceController.getBackupOperation);

router.post(
  "/backups",
  sensitiveActionRateLimiter,
  MaintenanceController.createBackup,
);

router.post(
  "/backups/restore",
  sensitiveActionRateLimiter,
  MaintenanceController.restoreBackup,
);

router.post(
  "/backups/verify",
  sensitiveActionRateLimiter,
  MaintenanceController.verifyBackup,
);

router.post(
  "/backups/cleanup",
  sensitiveActionRateLimiter,
  MaintenanceController.cleanupBackups,
);

router.delete(
  "/backups/object",
  sensitiveActionRateLimiter,
  MaintenanceController.deleteBackup,
);

router.post(
  "/database/clear",
  sensitiveActionRateLimiter,
  MaintenanceController.clearDatabase,
);

router.post(
  "/cleanup",
  sensitiveActionRateLimiter,
  MaintenanceController.cleanup,
);

router.post(
  "/partitions/next-month",
  sensitiveActionRateLimiter,
  MaintenanceController.prepareNextMonthPartitions,
);

export default router;
