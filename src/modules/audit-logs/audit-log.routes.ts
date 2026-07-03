import { Router } from "express";
import { Role } from "@prisma/client";
import { AuditLogController } from "./audit-log.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get(
  "/",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("audit.view"),
  AuditLogController.list,
);

router.get(
  "/export",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("audit.view"),
  AuditLogController.export,
);

router.get(
  "/archive",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("audit.view"),
  AuditLogController.listArchive,
);

router.get(
  "/user/:userId",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("audit.view"),
  AuditLogController.listByUser,
);

router.get(
  "/:id",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("audit.view"),
  AuditLogController.getById,
);

export default router;
