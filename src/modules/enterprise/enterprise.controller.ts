import { NextFunction, Request, Response } from "express";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { ApprovalEngineService } from "./approval-engine.service";
import { EnterpriseService } from "./enterprise.service";

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const audit = (req: Request, module: string, action: "CREATE" | "UPDATE" | "APPROVE" | "EXPORT", data: unknown) =>
  AuditLogService.log({
    userId: req.user.id,
    appUserId: req.user.appUserId ?? undefined,
    action,
    module,
    newData: data,
    ipAddress: req.ip,
    skipRelationValidation: true,
  });

export class EnterpriseController {
  static overview(req: Request, res: Response, next: NextFunction) { EnterpriseService.overview(req.user).then((data) => ok(res, data)).catch(next); }

  static myTaxDeclarations(req: Request, res: Response, next: NextFunction) { EnterpriseService.listTaxDeclarations(req.user, true, req.query.financialYear ? String(req.query.financialYear) : undefined).then((data) => ok(res, data)).catch(next); }
  static taxDeclarations(req: Request, res: Response, next: NextFunction) { EnterpriseService.listTaxDeclarations(req.user, false, req.query.financialYear ? String(req.query.financialYear) : undefined).then((data) => ok(res, data)).catch(next); }
  static saveMyTaxDeclaration(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveTaxDeclaration(req.body, req.user, true).then(async (data) => { await audit(req, "TAX_DECLARATION", "CREATE", { id: data.id, financialYear: data.financialYear }); return ok(res, data, 201); }).catch(next); }
  static saveTaxDeclaration(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveTaxDeclaration(req.body, req.user, false).then(async (data) => { await audit(req, "TAX_DECLARATION", "CREATE", { id: data.id, employeeId: data.employeeId, financialYear: data.financialYear }); return ok(res, data, 201); }).catch(next); }
  static addTaxItem(req: Request, res: Response, next: NextFunction) { EnterpriseService.addTaxItem(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "TAX_DECLARATION_ITEM", "CREATE", { id: data.id, declarationId: data.declarationId }); return ok(res, data, 201); }).catch(next); }
  static addProof(req: Request, res: Response, next: NextFunction) { EnterpriseService.addInvestmentProof(req.body, req.user).then(async (data) => { await audit(req, "INVESTMENT_PROOF", "CREATE", { id: data.id, declarationItemId: data.declarationItemId, checksum: data.checksum }); return ok(res, data, 201); }).catch(next); }
  static async uploadProof(req: Request, res: Response, next: NextFunction) { try { const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0); const data = await EnterpriseService.uploadInvestmentProof({ declarationItemId: String(req.get("x-declaration-item-id") || ""), fileName: decodeURIComponent(String(req.get("x-file-name") || "proof")), mimeType: String(req.get("content-type") || ""), amount: Number(req.get("x-proof-amount") || 0), buffer }, req.user); await audit(req, "INVESTMENT_PROOF", "CREATE", { id: data.id, declarationItemId: data.declarationItemId, checksum: data.checksum }); return ok(res, data, 201); } catch (error) { return next(error); } }
  static async proofFile(req: Request, res: Response, next: NextFunction) { try { const data = await EnterpriseService.investmentProofFile(String(req.params.id), req.user); res.setHeader("Content-Type", data.mimeType); res.setHeader("Content-Disposition", `inline; filename="${data.fileName.replace(/[\r\n"]/g, "_")}"`); res.setHeader("Cache-Control", "private, no-store"); return res.send(data.content); } catch (error) { return next(error); } }
  static submitTax(req: Request, res: Response, next: NextFunction) { EnterpriseService.submitTaxDeclaration(String(req.params.id), req.user).then(async (data) => { await audit(req, "TAX_DECLARATION", "UPDATE", { id: req.params.id, status: "PENDING", approvalRequestId: data.approval?.id }); return ok(res, data); }).catch(next); }
  static reviewTax(req: Request, res: Response, next: NextFunction) { EnterpriseService.reviewTaxDeclaration(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "TAX_DECLARATION", "APPROVE", { id: data.id, status: data.status, totalAccepted: data.totalAccepted }); return ok(res, data); }).catch(next); }

  static benefitPlans(req: Request, res: Response, next: NextFunction) { EnterpriseService.listBenefitPlans(req.query.active === "true").then((data) => ok(res, data)).catch(next); }
  static createBenefitPlan(req: Request, res: Response, next: NextFunction) { EnterpriseService.createBenefitPlan(req.body).then(async (data) => { await audit(req, "BENEFIT_PLAN", "CREATE", { id: data.id, code: data.code }); return ok(res, data, 201); }).catch(next); }
  static myBenefitElections(req: Request, res: Response, next: NextFunction) { EnterpriseService.listBenefitElections(req.user, true, req.query.financialYear ? String(req.query.financialYear) : undefined).then((data) => ok(res, data)).catch(next); }
  static benefitElections(req: Request, res: Response, next: NextFunction) { EnterpriseService.listBenefitElections(req.user, false, req.query.financialYear ? String(req.query.financialYear) : undefined).then((data) => ok(res, data)).catch(next); }
  static saveMyBenefitElection(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveBenefitElection(req.body, req.user, true).then(async (data) => { await audit(req, "BENEFIT_ELECTION", "CREATE", { id: data.id, employeeId: data.employeeId }); return ok(res, data, 201); }).catch(next); }
  static saveBenefitElection(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveBenefitElection(req.body, req.user, false).then(async (data) => { await audit(req, "BENEFIT_ELECTION", "CREATE", { id: data.id, employeeId: data.employeeId }); return ok(res, data, 201); }).catch(next); }
  static submitBenefit(req: Request, res: Response, next: NextFunction) { EnterpriseService.submitBenefitElection(String(req.params.id), req.user).then(async (data) => { await audit(req, "BENEFIT_ELECTION", "UPDATE", { id: req.params.id, status: "PENDING", approvalRequestId: data.approval?.id }); return ok(res, data); }).catch(next); }
  static reviewBenefit(req: Request, res: Response, next: NextFunction) { EnterpriseService.reviewBenefitElection(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "BENEFIT_ELECTION", "APPROVE", { id: data.id, status: data.status }); return ok(res, data); }).catch(next); }

  static contractors(_req: Request, res: Response, next: NextFunction) { EnterpriseService.listContractors().then((data) => ok(res, data)).catch(next); }
  static createContractor(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveContractor(req.body).then(async (data) => { await audit(req, "CONTRACTOR", "CREATE", { id: data.id, contractorCode: data.contractorCode }); return ok(res, data, 201); }).catch(next); }
  static contractorPayments(_req: Request, res: Response, next: NextFunction) { EnterpriseService.listContractorPayments().then((data) => ok(res, data)).catch(next); }
  static createContractorPayment(req: Request, res: Response, next: NextFunction) { EnterpriseService.createContractorPayment(req.body, req.user).then(async (data) => { await audit(req, "CONTRACTOR_PAYMENT", "CREATE", { id: data.payment.id, approvalRequestId: data.approval?.id }); return ok(res, data, 201); }).catch(next); }
  static reviewContractorPayment(req: Request, res: Response, next: NextFunction) { EnterpriseService.reviewContractorPayment(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "CONTRACTOR_PAYMENT", "APPROVE", { id: data.id, status: data.status }); return ok(res, data); }).catch(next); }

  static workflows(_req: Request, res: Response, next: NextFunction) { ApprovalEngineService.listWorkflows().then((data) => ok(res, data)).catch(next); }
  static createWorkflow(req: Request, res: Response, next: NextFunction) { ApprovalEngineService.createWorkflow(req.body).then(async (data) => { await audit(req, "APPROVAL_WORKFLOW", "CREATE", { id: data.id, code: data.code }); return ok(res, data, 201); }).catch(next); }
  static workflowStatus(req: Request, res: Response, next: NextFunction) { ApprovalEngineService.setWorkflowActive(String(req.params.id), req.body.isActive).then(async (data) => { await audit(req, "APPROVAL_WORKFLOW", "UPDATE", { id: data.id, isActive: data.isActive }); return ok(res, data); }).catch(next); }
  static approvalInbox(req: Request, res: Response, next: NextFunction) { ApprovalEngineService.listInbox(req.user, false, req.query.status ? String(req.query.status) : undefined).then((data) => ok(res, data)).catch(next); }
  static myApprovals(req: Request, res: Response, next: NextFunction) { ApprovalEngineService.listInbox(req.user, true, req.query.status ? String(req.query.status) : undefined).then((data) => ok(res, data)).catch(next); }
  static decide(req: Request, res: Response, next: NextFunction) { ApprovalEngineService.decide(String(req.params.id), req.body.decision, req.body.comment, req.user).then(async (data) => { await audit(req, "APPROVAL_REQUEST", "APPROVE", { id: data.id, status: data.status, currentLevel: data.currentLevel }); return ok(res, data); }).catch(next); }

  static integrations(_req: Request, res: Response, next: NextFunction) { EnterpriseService.listIntegrations().then((data) => ok(res, data)).catch(next); }
  static saveIntegration(req: Request, res: Response, next: NextFunction) { EnterpriseService.saveIntegration(req.body, req.user).then(async (data) => { await audit(req, "TENANT_INTEGRATION", "UPDATE", { id: data.id, provider: data.provider, status: data.status }); return ok(res, data); }).catch(next); }
  static runIntegration(req: Request, res: Response, next: NextFunction) { EnterpriseService.runIntegration(String(req.params.id), req.body, req.user).then(async (data) => { await audit(req, "TENANT_INTEGRATION", "EXPORT", { integrationId: req.params.id, runId: data.run.id, status: data.run.status }); return ok(res, data, 202); }).catch(next); }
  static deliveries(req: Request, res: Response, next: NextFunction) { EnterpriseService.listDeliveries(req.user).then((data) => ok(res, data)).catch(next); }
  static sendDocument(req: Request, res: Response, next: NextFunction) { EnterpriseService.queueWhatsAppDocument(req.body, req.user).then(async (data) => { await audit(req, "DOCUMENT_DELIVERY", "CREATE", { id: data.id, status: data.status, referenceId: data.referenceId }); return ok(res, data, 202); }).catch(next); }
  static submitBankBatch(req: Request, res: Response, next: NextFunction) { EnterpriseService.submitBankBatch(String(req.params.id), req.user).then(async (data) => { await audit(req, "BANK_PAYMENT", "EXPORT", data); return ok(res, data, 202); }).catch(next); }
}
