import { Router } from "express";
import { EmployeeController } from "./employee.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  bulkUpdateStatusSchema,
  bulkUpdateWorkInfoSchema,
  createEmployeeSchema,
  updateEmployeeSchema,
  updateRoleSchema,
  updateStatusSchema,
} from "./employee.validator";
import { requireActionPermission, requireAnyActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.post(
  "/",
  requireActionPermission("employee.create"),
  validate(createEmployeeSchema),
  EmployeeController.create,
);

router.get(
  "/",
  requireActionPermission("employee.view"),
  EmployeeController.list,
);

router.get(
  "/options",
  requireAnyActionPermission(["employee.view", "tax_declaration.manage", "benefit.manage", "document_delivery.manage"]),
  EmployeeController.options,
);

router.patch(
  "/bulk/status",
  requireActionPermission("employee.deactivate"),
  validate(bulkUpdateStatusSchema),
  EmployeeController.bulkUpdateStatus,
);

router.patch(
  "/bulk/work-info",
  requireActionPermission("employee.edit"),
  validate(bulkUpdateWorkInfoSchema),
  EmployeeController.bulkUpdateWorkInfo,
);

router.get(
  "/:id",
  requireActionPermission("employee.view"),
  EmployeeController.getById,
);

router.patch(
  "/:id",
  requireActionPermission("employee.edit"),
  validate(updateEmployeeSchema),
  EmployeeController.update,
);

router.patch(
  "/:id/status",
  requireActionPermission("employee.deactivate"),
  validate(updateStatusSchema),
  EmployeeController.updateStatus,
);

router.patch(
  "/:id/role",
  requireActionPermission("role.manage"),
  validate(updateRoleSchema),
  EmployeeController.updateRole,
);

export default router;
