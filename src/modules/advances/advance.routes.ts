import { Router } from "express";
import { AdvanceController } from "./advance.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
  advanceDeductionPreviewSchema,
  advanceApprovalSchema,
  bulkAdvanceApprovalSchema,
  bulkCreateAdvanceSchema,
  bulkUpsertManualDeductionSchema,
  createAdvanceSchema,
  cycleQuerySchema,
  deleteAdvanceSchema,
  manualDeductionCycleQuerySchema,
  updateAdvanceSchema,
  upsertManualDeductionSchema,
} from "./advance.validator";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";
import { requireProductFeature } from "../../middlewares/product-feature.middleware";

const router = Router();

router.use(authMiddleware, requireProductFeature("ADVANCES"));

router.post(
  "/bulk",
  requireActionPermission("advance.create"),
  validate(bulkCreateAdvanceSchema),
  AdvanceController.bulkCreate,
);

router.post(
  "/",
  requireActionPermission("advance.create"),
  validate(createAdvanceSchema),
  AdvanceController.create,
);

router.post(
  "/deduction-preview",
  requireActionPermission("advance.create"),
  validate(advanceDeductionPreviewSchema),
  AdvanceController.deductionPreview,
);

router.put(
  "/manual-deductions/bulk",
  requireActionPermission("advance.edit"),
  validate(bulkUpsertManualDeductionSchema),
  AdvanceController.bulkUpsertManualDeductions,
);

router.put(
  "/manual-deductions",
  requireActionPermission("advance.edit"),
  validate(upsertManualDeductionSchema),
  AdvanceController.upsertManualDeduction,
);

router.delete(
  "/manual-deductions/:id",
  requireActionPermission("advance.edit"),
  AdvanceController.deleteManualDeduction,
);

router.get(
  "/manual-deductions",
  requireActionPermission("advance.view_all"),
  AdvanceController.listManualDeductions,
);

router.get(
  "/",
  requireActionPermission("advance.view_all"),
  AdvanceController.list,
);

router.get(
  "/my",
  requireActionPermission("advance.view"),
  AdvanceController.my,
);

router.get(
  "/employee/:employeeId/cycle",
  requireActionPermission("advance.view_all"),
  validate(cycleQuerySchema),
  AdvanceController.listByCycle,
);

router.get(
  "/employee/:employeeId/manual-deduction",
  requireActionPermission("advance.view_all"),
  validate(manualDeductionCycleQuerySchema),
  AdvanceController.getManualDeduction,
);

router.get(
  "/employee/:employeeId",
  requireActionPermission("advance.view_all"),
  AdvanceController.listByEmployee,
);

router.post(
  "/bulk/approve",
  requireActionPermission("advance.approve"),
  validate(bulkAdvanceApprovalSchema),
  AdvanceController.bulkApprove,
);

router.post(
  "/bulk/reject",
  requireActionPermission("advance.approve"),
  validate(bulkAdvanceApprovalSchema),
  AdvanceController.bulkReject,
);

router.get(
  "/:id",
  requireActionPermission("advance.view"),
  AdvanceController.getById,
);

router.patch(
  "/:id",
  requireActionPermission("advance.edit"),
  validate(updateAdvanceSchema),
  AdvanceController.update,
);

router.post(
  "/:id/approve",
  requireActionPermission("advance.approve"),
  validate(advanceApprovalSchema),
  AdvanceController.approve,
);

router.post(
  "/:id/reject",
  requireActionPermission("advance.approve"),
  validate(advanceApprovalSchema),
  AdvanceController.reject,
);

router.delete(
  "/:id",
  requireActionPermission("advance.delete"),
  validate(deleteAdvanceSchema),
  AdvanceController.delete,
);

export default router;
