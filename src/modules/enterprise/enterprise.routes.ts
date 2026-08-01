import express, { Router } from "express";
import { requireActionPermission, requireAnyActionPermission } from "../../middlewares/action-permission.middleware";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { EnterpriseController } from "./enterprise.controller";
import {
  approvalDecisionSchema,
  approvalWorkflowSchema,
  approvalWorkflowStatusSchema,
  benefitElectionSchema,
  benefitPlanSchema,
  benefitReviewSchema,
  contractorPaymentSchema,
  contractorSchema,
  documentDeliverySchema,
  integrationRunSchema,
  integrationSchema,
  investmentProofSchema,
  paymentReviewSchema,
  taxDeclarationSchema,
  taxItemSchema,
  taxReviewSchema,
} from "./enterprise.validator";

const router = Router();
router.use(authMiddleware);

router.get(
  "/overview",
  requireAnyActionPermission(["enterprise.view", "tax_declaration.view_own", "benefit.view"]),
  EnterpriseController.overview,
);

router.get("/tax-declarations/my", requireActionPermission("tax_declaration.view_own"), EnterpriseController.myTaxDeclarations);
router.post("/tax-declarations/my", requireActionPermission("tax_declaration.submit"), validate(taxDeclarationSchema), EnterpriseController.saveMyTaxDeclaration);
router.get("/tax-declarations", requireActionPermission("tax_declaration.manage"), EnterpriseController.taxDeclarations);
router.post("/tax-declarations", requireActionPermission("tax_declaration.manage"), validate(taxDeclarationSchema), EnterpriseController.saveTaxDeclaration);
router.post("/tax-declarations/:id/items", requireAnyActionPermission(["tax_declaration.submit", "tax_declaration.manage"]), validate(taxItemSchema), EnterpriseController.addTaxItem);
router.post("/tax-declarations/:id/submit", requireAnyActionPermission(["tax_declaration.submit", "tax_declaration.manage"]), sensitiveActionRateLimiter, EnterpriseController.submitTax);
router.patch("/tax-declarations/:id/review", requireActionPermission("tax_declaration.manage"), sensitiveActionRateLimiter, validate(taxReviewSchema), EnterpriseController.reviewTax);
router.post("/investment-proofs", requireAnyActionPermission(["tax_declaration.submit", "tax_declaration.manage"]), validate(investmentProofSchema), EnterpriseController.addProof);
router.post("/investment-proofs/upload", requireAnyActionPermission(["tax_declaration.submit", "tax_declaration.manage"]), sensitiveActionRateLimiter, express.raw({ type: ["application/pdf", "image/png", "image/jpeg", "image/webp"], limit: "8mb" }), EnterpriseController.uploadProof);
router.get("/investment-proofs/:id/file", requireAnyActionPermission(["tax_declaration.view_own", "tax_declaration.manage"]), EnterpriseController.proofFile);

router.get("/benefit-plans", requireAnyActionPermission(["benefit.view", "benefit.manage"]), EnterpriseController.benefitPlans);
router.post("/benefit-plans", requireActionPermission("benefit.manage"), validate(benefitPlanSchema), EnterpriseController.createBenefitPlan);
router.get("/benefit-elections/my", requireActionPermission("benefit.view"), EnterpriseController.myBenefitElections);
router.post("/benefit-elections/my", requireActionPermission("benefit.elect"), validate(benefitElectionSchema), EnterpriseController.saveMyBenefitElection);
router.get("/benefit-elections", requireActionPermission("benefit.manage"), EnterpriseController.benefitElections);
router.post("/benefit-elections", requireActionPermission("benefit.manage"), validate(benefitElectionSchema), EnterpriseController.saveBenefitElection);
router.post("/benefit-elections/:id/submit", requireAnyActionPermission(["benefit.elect", "benefit.manage"]), sensitiveActionRateLimiter, EnterpriseController.submitBenefit);
router.patch("/benefit-elections/:id/review", requireActionPermission("benefit.manage"), sensitiveActionRateLimiter, validate(benefitReviewSchema), EnterpriseController.reviewBenefit);

router.get("/contractors", requireActionPermission("contractor.manage"), EnterpriseController.contractors);
router.post("/contractors", requireActionPermission("contractor.manage"), validate(contractorSchema), EnterpriseController.createContractor);
router.get("/contractor-payments", requireActionPermission("contractor_payment.manage"), EnterpriseController.contractorPayments);
router.post("/contractor-payments", requireActionPermission("contractor_payment.manage"), validate(contractorPaymentSchema), EnterpriseController.createContractorPayment);
router.patch("/contractor-payments/:id/review", requireActionPermission("contractor_payment.manage"), sensitiveActionRateLimiter, validate(paymentReviewSchema), EnterpriseController.reviewContractorPayment);

router.get("/approval-workflows", requireActionPermission("approval.manage"), EnterpriseController.workflows);
router.post("/approval-workflows", requireActionPermission("approval.manage"), validate(approvalWorkflowSchema), EnterpriseController.createWorkflow);
router.patch("/approval-workflows/:id/status", requireActionPermission("approval.manage"), validate(approvalWorkflowStatusSchema), EnterpriseController.workflowStatus);
router.get("/approvals/my", requireActionPermission("approval.view_own"), EnterpriseController.myApprovals);
router.get("/approvals", requireActionPermission("approval.review"), EnterpriseController.approvalInbox);
router.post("/approvals/:id/decision", requireActionPermission("approval.review"), sensitiveActionRateLimiter, validate(approvalDecisionSchema), EnterpriseController.decide);

router.get("/integrations", requireAnyActionPermission(["integration.manage", "integration.run"]), EnterpriseController.integrations);
router.put("/integrations", requireActionPermission("integration.manage"), sensitiveActionRateLimiter, validate(integrationSchema), EnterpriseController.saveIntegration);
router.post("/integrations/:id/runs", requireActionPermission("integration.run"), validate(integrationRunSchema), EnterpriseController.runIntegration);
router.get("/document-deliveries", requireActionPermission("document_delivery.manage"), EnterpriseController.deliveries);
router.post("/document-deliveries", requireActionPermission("document_delivery.manage"), sensitiveActionRateLimiter, validate(documentDeliverySchema), EnterpriseController.sendDocument);
router.post("/bank-batches/:id/submit", requireActionPermission("bank_payment.manage"), sensitiveActionRateLimiter, EnterpriseController.submitBankBatch);

export default router;
