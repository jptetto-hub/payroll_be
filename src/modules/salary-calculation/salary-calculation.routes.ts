import { Router } from "express";
import { SalaryCalculationController } from "./salary-calculation.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  bulkSalaryCalculationPreviewSchema,
  salaryCalculationPreviewSchema,
} from "./salary-calculation.validator";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.post(
  "/preview",
  requireActionPermission("salary.view"),
  validate(salaryCalculationPreviewSchema),
  SalaryCalculationController.preview,
);

router.post(
  "/bulk-preview",
  requireActionPermission("salary.view"),
  validate(bulkSalaryCalculationPreviewSchema),
  SalaryCalculationController.bulkPreview,
);

export default router;
