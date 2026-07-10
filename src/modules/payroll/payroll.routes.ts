import { Router } from "express";
import { PayrollController } from "./payroll.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { noStore } from "../../middlewares/cacheHeaders.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import {
  bulkGeneratePayrollSchema,
  bulkPayrollDecisionSchema,
  deletePayrollSchema,
  generatePayrollSchema,
  payrollDecisionSchema,
  recalculatePayrollSchema,
} from "./payroll.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/bulk/generate",
  requireActionPermission("payroll.generate"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(bulkGeneratePayrollSchema),
  PayrollController.bulkGenerate,
);

router.post(
  "/bulk/approve",
  requireActionPermission("payroll.approve"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(bulkPayrollDecisionSchema),
  PayrollController.bulkApprove,
);

router.post(
  "/bulk/mark-paid",
  requireActionPermission("payroll.mark_paid"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(bulkPayrollDecisionSchema),
  PayrollController.bulkMarkPaid,
);

router.post(
  "/generate",
  requireActionPermission("payroll.generate"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(generatePayrollSchema),
  PayrollController.generate,
);

router.get(
  "/",
  requireActionPermission("payroll.view"),
  PayrollController.list,
);

router.get(
  "/employee/:employeeId",
  requireActionPermission("payroll.view"),
  PayrollController.listByEmployee,
);

router.post(
  "/:id/recalculate",
  requireActionPermission("payroll.recalculate"),
  sensitiveActionRateLimiter,
  validate(recalculatePayrollSchema),
  PayrollController.recalculate,
);

router.post(
  "/:id/approve",
  requireActionPermission("payroll.approve"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.approve,
);

router.post(
  "/:id/mark-paid",
  requireActionPermission("payroll.mark_paid"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.markPaid,
);

router.post(
  "/:id/reverse",
  requireActionPermission("payroll.reverse"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.reverse,
);

router.delete(
  "/:id",
  requireActionPermission("payroll.cancel"),
  sensitiveActionRateLimiter,
  validate(deletePayrollSchema),
  PayrollController.delete,
);

router.get(
  "/:id",
  requireActionPermission("payroll.view"),
  PayrollController.getById,
);

export default router;
