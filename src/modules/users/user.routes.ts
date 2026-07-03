import { Router } from "express";
import { Role } from "@prisma/client";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { UserController } from "./user.controller";
import {
  assignUserPermissionsSchema,
  assignUserRolesSchema,
  createUserSchema,
  resetUserPasswordSchema,
  updateUserSchema,
  updateUserStatusSchema,
} from "./user.validator";

const router = Router();

router.use(authMiddleware, allowRoles(Role.SUPER_ADMIN));

router.get("/", requireActionPermission("user.view"), UserController.list);

router.post(
  "/",
  requireActionPermission("user.create"),
  sensitiveActionRateLimiter,
  validate(createUserSchema),
  UserController.create,
);

router.get("/:id", requireActionPermission("user.view"), UserController.getById);

router.patch(
  "/:id",
  requireActionPermission("user.edit"),
  sensitiveActionRateLimiter,
  validate(updateUserSchema),
  UserController.update,
);

router.patch(
  "/:id/status",
  requireActionPermission("user.deactivate"),
  sensitiveActionRateLimiter,
  validate(updateUserStatusSchema),
  UserController.updateStatus,
);

router.post(
  "/:id/reset-password",
  requireActionPermission("user.reset_password"),
  sensitiveActionRateLimiter,
  validate(resetUserPasswordSchema),
  UserController.resetPassword,
);

router.put(
  "/:id/roles",
  requireActionPermission("role.manage"),
  sensitiveActionRateLimiter,
  validate(assignUserRolesSchema),
  UserController.assignRoles,
);

router.put(
  "/:id/permissions",
  requireActionPermission("permission.manage"),
  sensitiveActionRateLimiter,
  validate(assignUserPermissionsSchema),
  UserController.assignPermissions,
);

export default router;
