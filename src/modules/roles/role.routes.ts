import { Router } from "express";
import { Role } from "@prisma/client";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { RoleController } from "./role.controller";
import {
  createRoleSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
} from "./role.validator";

const router = Router();

router.use(authMiddleware, allowRoles(Role.SUPER_ADMIN));

router.get("/", requireActionPermission("role.manage"), RoleController.list);

router.get(
  "/permissions",
  requireActionPermission("permission.manage"),
  RoleController.permissions,
);

router.post(
  "/",
  requireActionPermission("role.manage"),
  sensitiveActionRateLimiter,
  validate(createRoleSchema),
  RoleController.create,
);

router.get("/:id", requireActionPermission("role.manage"), RoleController.getById);

router.patch(
  "/:id",
  requireActionPermission("role.manage"),
  sensitiveActionRateLimiter,
  validate(updateRoleSchema),
  RoleController.update,
);

router.put(
  "/:id/permissions",
  requireActionPermission("permission.manage"),
  sensitiveActionRateLimiter,
  validate(updateRolePermissionsSchema),
  RoleController.updatePermissions,
);

export default router;
