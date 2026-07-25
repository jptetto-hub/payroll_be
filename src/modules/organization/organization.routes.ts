import { Router } from "express";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { OrganizationController } from "./organization.controller";
import {
  createDepartmentSchema,
  createDesignationSchema,
  updateDepartmentSchema,
  updateDesignationSchema,
} from "./organization.validator";

const router = Router();
router.use(authMiddleware);

router.get(
  "/departments",
  requireActionPermission("employee.view"),
  OrganizationController.listDepartments,
);
router.post(
  "/departments",
  requireActionPermission("employee.edit"),
  validate(createDepartmentSchema),
  OrganizationController.createDepartment,
);
router.patch(
  "/departments/:id",
  requireActionPermission("employee.edit"),
  validate(updateDepartmentSchema),
  OrganizationController.updateDepartment,
);
router.delete(
  "/departments/:id",
  requireActionPermission("employee.edit"),
  OrganizationController.deactivateDepartment,
);

router.get(
  "/designations",
  requireActionPermission("employee.view"),
  OrganizationController.listDesignations,
);
router.post(
  "/designations",
  requireActionPermission("employee.edit"),
  validate(createDesignationSchema),
  OrganizationController.createDesignation,
);
router.patch(
  "/designations/:id",
  requireActionPermission("employee.edit"),
  validate(updateDesignationSchema),
  OrganizationController.updateDesignation,
);
router.delete(
  "/designations/:id",
  requireActionPermission("employee.edit"),
  OrganizationController.deactivateDesignation,
);

export default router;
