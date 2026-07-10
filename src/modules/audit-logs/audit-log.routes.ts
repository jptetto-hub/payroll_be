import { Router } from "express";
import { AuditLogController } from "./audit-log.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get(
  "/",
  requireActionPermission("audit.view"),
  AuditLogController.list,
);

router.get(
  "/export",
  requireActionPermission("audit.view"),
  AuditLogController.export,
);

router.get(
  "/archive",
  requireActionPermission("audit.view"),
  AuditLogController.listArchive,
);

router.get(
  "/user/:userId",
  requireActionPermission("audit.view"),
  AuditLogController.listByUser,
);

router.get(
  "/:id",
  requireActionPermission("audit.view"),
  AuditLogController.getById,
);

export default router;
