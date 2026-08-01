import { Router } from "express";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { HealthController } from "./health.controller";

const router = Router();

router.get("/system", HealthController.system);

router.get(
  "/queues",
  authMiddleware,
  requireActionPermission("settings.manage"),
  HealthController.queues,
);

router.get(
  "/workers",
  authMiddleware,
  requireActionPermission("settings.manage"),
  HealthController.workers,
);

export default router;
