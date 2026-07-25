import { Router } from "express";
import { LedgerController } from "./ledger.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { createLedgerAdjustmentSchema } from "./ledger.validator";

const router = Router();

router.use(authMiddleware);

router.post(
  "/adjustments",
  requireActionPermission("ledger.adjust"),
  validate(createLedgerAdjustmentSchema),
  LedgerController.createAdjustment,
);

router.get(
  "/",
  requireActionPermission("ledger.view_all"),
  LedgerController.list,
);

router.get("/my", requireActionPermission("ledger.view"), LedgerController.my);

router.get(
  "/employee/:employeeId",
  requireActionPermission("ledger.view_all"),
  LedgerController.employeeLedger,
);

router.get(
  "/payroll/:payrollId",
  requireActionPermission("ledger.view_all"),
  LedgerController.payrollLedger,
);

router.get(
  "/:id",
  requireActionPermission("ledger.view"),
  LedgerController.detail,
);

export default router;
