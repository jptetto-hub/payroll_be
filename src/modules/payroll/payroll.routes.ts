import { Router } from "express";
import { Role } from "@prisma/client";
import { PayrollController } from "./payroll.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { noStore } from "../../middlewares/cacheHeaders.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import {
  deletePayrollSchema,
  generatePayrollSchema,
  payrollDecisionSchema,
  recalculatePayrollSchema,
} from "./payroll.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/generate",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("payroll.generate"),
  sensitiveActionRateLimiter,
  noStore(),
  validate(generatePayrollSchema),
  PayrollController.generate,
);

router.get(
  "/",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER),
  PayrollController.list,
);

router.get(
  "/employee/:employeeId",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  PayrollController.listByEmployee,
);

router.post(
  "/:id/recalculate",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("payroll.recalculate"),
  sensitiveActionRateLimiter,
  validate(recalculatePayrollSchema),
  PayrollController.recalculate,
);

router.post(
  "/:id/approve",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("payroll.approve"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.approve,
);

router.post(
  "/:id/mark-paid",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("payroll.mark_paid"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.markPaid,
);

router.post(
  "/:id/reverse",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("payroll.reverse"),
  sensitiveActionRateLimiter,
  validate(payrollDecisionSchema),
  PayrollController.reverse,
);

router.delete(
  "/:id",
  allowRoles(Role.SUPER_ADMIN),
  requireActionPermission("payroll.cancel"),
  sensitiveActionRateLimiter,
  validate(deletePayrollSchema),
  PayrollController.delete,
);

router.get(
  "/:id",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  PayrollController.getById,
);

export default router;
