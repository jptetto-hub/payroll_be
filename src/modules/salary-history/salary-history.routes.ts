import { Router } from "express";
import { SalaryHistoryController } from "./salary-history.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import {
  bulkCreateSalaryHistorySchema,
  createSalaryHistorySchema,
  currentSalarySummarySchema,
  resolveSalarySchema,
  updateSalaryHistorySchema,
} from "./salary-history.validator";

const router = Router();

router.use(authMiddleware);

router.get(
  "/bulk/current",
  requireActionPermission("salary.view"),
  validate(currentSalarySummarySchema),
  SalaryHistoryController.currentSummary,
);

router.post(
  "/bulk",
  requireActionPermission("salary.create"),
  validate(bulkCreateSalaryHistorySchema),
  SalaryHistoryController.bulkCreate,
);

router.post(
  "/",
  requireActionPermission("salary.create"),
  validate(createSalaryHistorySchema),
  SalaryHistoryController.create,
);

router.get(
  "/employee/:employeeId",
  requireActionPermission("salary.view"),
  SalaryHistoryController.listByEmployee,
);

router.get(
  "/employee/:employeeId/current",
  requireActionPermission("salary.view"),
  SalaryHistoryController.current,
);

router.get(
  "/employee/:employeeId/resolve",
  requireActionPermission("salary.view"),
  validate(resolveSalarySchema),
  SalaryHistoryController.resolve,
);

router.patch(
  "/:id",
  requireActionPermission("salary.edit"),
  validate(updateSalaryHistorySchema),
  SalaryHistoryController.update,
);

router.delete(
  "/:id",
  requireActionPermission("salary.delete"),
  SalaryHistoryController.delete,
);

export default router;
