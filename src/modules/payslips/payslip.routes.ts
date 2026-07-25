import { Router } from "express";
import { PayslipController } from "./payslip.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { noStore } from "../../middlewares/cacheHeaders.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { bulkRetryPayslipSchema } from "./payslip.validator";

const router = Router();

router.use(authMiddleware);

router.get(
  "/",
  requireActionPermission("payslip.view_all"),
  PayslipController.list,
);

router.get(
  "/my",
  requireActionPermission("payslip.view"),
  PayslipController.my,
);

router.get(
  "/payroll/:payrollId",
  requireActionPermission("payslip.view_all"),
  PayslipController.getByPayroll,
);

router.get(
  "/employee/:employeeId",
  requireActionPermission("payslip.view_all"),
  PayslipController.listByEmployee,
);

router.post(
  "/bulk/retry",
  requireActionPermission("payslip.generate"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(bulkRetryPayslipSchema),
  PayslipController.bulkRetryGeneration,
);

router.post(
  "/:id/retry",
  requireActionPermission("payslip.generate"),
  sensitiveActionRateLimiter,
  noStore(),
  PayslipController.retryGeneration,
);

router.get(
  "/:id",
  requireActionPermission("payslip.view"),
  PayslipController.getById,
);

export default router;
