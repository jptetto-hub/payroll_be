import { Router } from "express";
import { authMiddleware } from "../../middlewares/auth.middleware";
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
  bulkUpdateUserStatusSchema,
  bulkAssignUserRolesSchema,
} from "./user.validator";

const router = Router();

router.use(authMiddleware);

router.get("/", requireActionPermission("user.view"), UserController.list);

router.post(
  "/",
  requireActionPermission("user.create"),
  sensitiveActionRateLimiter,
  validate(createUserSchema),
  UserController.create,
);

router.patch(
  "/bulk/status",
  requireActionPermission("user.deactivate"),
  sensitiveActionRateLimiter,
  validate(bulkUpdateUserStatusSchema),
  UserController.bulkUpdateStatus,
);

router.put(
  "/bulk/roles",
  requireActionPermission("role.assign"),
  sensitiveActionRateLimiter,
  validate(bulkAssignUserRolesSchema),
  UserController.bulkAssignRoles,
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

router.post(
  "/:id/reset-mfa",
  requireActionPermission("user.reset_password"),
  sensitiveActionRateLimiter,
  UserController.resetMfa,
);

router.put(
  "/:id/roles",
  requireActionPermission("role.assign"),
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
