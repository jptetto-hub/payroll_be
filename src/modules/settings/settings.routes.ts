import { Router } from "express";
import { SettingsController } from "./settings.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  createWorkHourSettingSchema,
  updateOrganizationTimezoneSchema,
  updateRolePermissionsSchema,
  updateSettingsSchema,
  updateWorkHourSettingSchema,
} from "./settings.validator";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get("/permissions/me", SettingsController.getMyPermissions);

router.get(
  "/action-permissions/me",
  SettingsController.getMyActionPermissions,
);

router.get("/date-selection-mode", SettingsController.getDateSelectionMode);
router.get(
  "/organization-timezone",
  SettingsController.getOrganizationTimezone,
);

router.get(
  "/permissions",
  requireActionPermission("permission.manage"),
  SettingsController.getRolePermissions,
);

router.put(
  "/permissions",
  requireActionPermission("permission.manage"),
  sensitiveActionRateLimiter,
  validate(updateRolePermissionsSchema),
  SettingsController.updateRolePermissions,
);

router.get(
  "/",
  requireActionPermission("settings.manage"),
  SettingsController.get,
);

router.patch(
  "/timezone",
  requireActionPermission("settings.manage"),
  sensitiveActionRateLimiter,
  validate(updateOrganizationTimezoneSchema),
  SettingsController.updateTimezone,
);

router.get(
  "/work-hours",
  requireActionPermission("settings.manage"),
  SettingsController.listWorkHourSettings,
);

router.post(
  "/work-hours",
  requireActionPermission("settings.manage"),
  sensitiveActionRateLimiter,
  validate(createWorkHourSettingSchema),
  SettingsController.createWorkHourSetting,
);

router.patch(
  "/work-hours/:id",
  requireActionPermission("settings.manage"),
  sensitiveActionRateLimiter,
  validate(updateWorkHourSettingSchema),
  SettingsController.updateWorkHourSetting,
);

router.delete(
  "/work-hours/:id",
  requireActionPermission("settings.manage"),
  sensitiveActionRateLimiter,
  SettingsController.deleteWorkHourSetting,
);

router.patch(
  "/",
  requireActionPermission("settings.manage"),
  sensitiveActionRateLimiter,
  validate(updateSettingsSchema),
  SettingsController.update,
);

export default router;
