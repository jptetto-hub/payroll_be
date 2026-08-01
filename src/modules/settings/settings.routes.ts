import { Router } from "express";
import { SettingsController } from "./settings.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  createWorkHourSettingSchema,
  updateOrganizationTimezoneSchema,
  updateSettingsSchema,
  updateWorkHourSettingSchema,
} from "./settings.validator";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import {
  requireActionPermission,
  requireAnyActionPermission,
} from "../../middlewares/action-permission.middleware";
import { SalaryStructureController } from "../salary-structures/salary-structure.controller";
import {
  createSalaryStructureSchema,
  listSalaryStructuresSchema,
  updateSalaryStructureSchema,
} from "../salary-structures/salary-structure.validator";

const router = Router();

router.get("/product-context", SettingsController.getProductContext);

router.use(authMiddleware);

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
  requireAnyActionPermission([
    "settings.manage",
    "attendance.view_all",
    "attendance.view_own",
  ]),
  SettingsController.listWorkHourSettings,
);

router.get(
  "/salary-structures",
  requireActionPermission("salary_structure.view"),
  validate(listSalaryStructuresSchema),
  SalaryStructureController.list,
);

router.post(
  "/salary-structures",
  requireActionPermission("salary_structure.manage"),
  sensitiveActionRateLimiter,
  validate(createSalaryStructureSchema),
  SalaryStructureController.create,
);

router.patch(
  "/salary-structures/:id",
  requireActionPermission("salary_structure.manage"),
  sensitiveActionRateLimiter,
  validate(updateSalaryStructureSchema),
  SalaryStructureController.update,
);

router.delete(
  "/salary-structures/:id",
  requireActionPermission("salary_structure.manage"),
  sensitiveActionRateLimiter,
  SalaryStructureController.deactivate,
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
