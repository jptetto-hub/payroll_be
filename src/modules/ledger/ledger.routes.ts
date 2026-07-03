import { Router } from "express";
import { Role } from "@prisma/client";
import { LedgerController } from "./ledger.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { createLedgerAdjustmentSchema } from "./ledger.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/adjustments",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("ledger.adjust"),
  validate(createLedgerAdjustmentSchema),
  LedgerController.createAdjustment,
);

router.get(
  "/",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER),
  LedgerController.list,
);

router.get("/my", allowRoles(Role.USER), LedgerController.my);

router.get(
  "/employee/:employeeId",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  LedgerController.employeeLedger,
);

router.get(
  "/payroll/:payrollId",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  LedgerController.payrollLedger,
);

router.get(
  "/:id",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER),
  LedgerController.detail,
);

export default router;
