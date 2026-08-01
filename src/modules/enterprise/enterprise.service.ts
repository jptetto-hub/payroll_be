import {
  ApprovalStatus,
  IntegrationProvider,
  IntegrationStatus,
  PayrollStatus,
  Prisma,
  Role,
} from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma, readPrisma } from "../../config/prisma";
import { getTenantContext } from "../../config/tenant-context";
import {
  decryptPlatformSecret,
  encryptPlatformSecret,
} from "../../shared/security/platform-secret.util";
import { AppError } from "../../shared/utils/app-error";
import { resolveEmployeeScope } from "../../shared/utils/employee-scope.util";
import { ComplianceService } from "../compliance/compliance.service";
import { PlatformReleaseGateService, type PlatformReleaseCapability } from "../platform/platform-release-gate.service";
import { SettingsService } from "../settings/settings.service";
import { ApprovalEngineService } from "./approval-engine.service";
import { IntegrationAdapterService } from "./integration-adapter.service";

type Actor = {
  id: string;
  employeeId?: string;
  appUserId?: string | null;
  role: Role;
  accessScopes?: Array<any>;
};

const actorId = (actor: Actor) => actor.appUserId || actor.id;
const selfEmployeeId = (actor: Actor) => actor.employeeId || actor.id;
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const jsonValue = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const maskPhone = (phone: string) => `${phone.slice(0, Math.max(0, phone.length - 4)).replace(/./g, "•")}${phone.slice(-4)}`;
const maskAccount = (value?: string | null) => value ? `••••${value.slice(-4)}` : null;
const isEditableApprovalStatus = (status: ApprovalStatus) =>
  status === ApprovalStatus.DRAFT || status === ApprovalStatus.REJECTED;
const proofExtensions: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};
const proofStorageRoot = () => {
  if (process.env.NODE_ENV === "production" && !process.env.DOCUMENT_STORAGE_DIR) {
    throw new AppError("DOCUMENT_STORAGE_DIR must point to persistent encrypted storage in production", 503);
  }
  return path.resolve(process.env.DOCUMENT_STORAGE_DIR || path.join(process.cwd(), "storage", "tenant-documents"));
};
const validateProofMagic = (buffer: Buffer, mimeType: string) => {
  if (mimeType === "application/pdf" && buffer.subarray(0, 5).toString("ascii") === "%PDF-") return;
  if (mimeType === "image/png" && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return;
  if (mimeType === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8) return;
  if (mimeType === "image/webp" && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return;
  throw new AppError("Uploaded proof content does not match its declared file type", 400);
};

const releaseCapability = (provider: IntegrationProvider): PlatformReleaseCapability => {
  if (provider === IntegrationProvider.BANK_API) return "BANK_INTEGRATION";
  if (provider === IntegrationProvider.WHATSAPP) return "WHATSAPP_DELIVERY";
  return "BUSINESS_INTEGRATIONS";
};

export class EnterpriseService {
  private static employeeWhere(actor: Actor, employeeId?: string) {
    return resolveEmployeeScope({ authUser: actor as any, employeeId }).employeeWhere;
  }

  private static async employee(employeeId: string, actor: Actor) {
    const employee = await readPrisma.employee.findFirst({
      where: this.employeeWhere(actor, employeeId),
      select: {
        id: true,
        employeeCode: true,
        name: true,
        branchId: true,
        departmentId: true,
        locationId: true,
        salaryType: true,
      },
    });
    if (!employee) throw new AppError("Employee is outside your assigned organization scope", 403);
    return employee;
  }

  private static async requireFeature(key: "itDeclarationsEnabled" | "flexibleBenefitsEnabled" | "contractorPayrollEnabled" | "integrationHubEnabled" | "whatsappDeliveryEnabled") {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings[key]) {
      throw new AppError(`${key.replace(/Enabled$/, "").replace(/([A-Z])/g, " $1").trim()} is disabled in company settings`, 409);
    }
    return settings;
  }

  static async overview(actor: Actor) {
    const settings = await SettingsService.getSystemSettingCached();
    const tenant = getTenantContext();
    const employeeWhere = this.employeeWhere(actor);
    const employeeIds = (await readPrisma.employee.findMany({ where: employeeWhere, select: { id: true } })).map((row) => row.id);
    const [declarations, elections, contractors, approvals, integrations, compliance] = await Promise.all([
      readPrisma.taxDeclaration.count({ where: { employeeId: { in: employeeIds }, status: ApprovalStatus.PENDING } }),
      readPrisma.employeeBenefitElection.count({ where: { employeeId: { in: employeeIds }, status: ApprovalStatus.PENDING } }),
      readPrisma.contractor.count({ where: { isActive: true } }),
      readPrisma.enterpriseApprovalRequest.count({ where: { status: ApprovalStatus.PENDING, OR: [{ employeeId: null }, { employeeId: { in: employeeIds } }] } }),
      readPrisma.tenantIntegration.count({ where: { status: IntegrationStatus.ACTIVE } }),
      ComplianceService.readiness(),
    ]);
    return {
      pending: { taxDeclarations: declarations, benefitElections: elections, approvals },
      active: { contractors, integrations },
      features: {
        itDeclarationsEnabled: settings.itDeclarationsEnabled,
        flexibleBenefitsEnabled: settings.flexibleBenefitsEnabled,
        contractorPayrollEnabled: settings.contractorPayrollEnabled,
        advancedApprovalsEnabled: settings.advancedApprovalsEnabled,
        integrationHubEnabled: settings.integrationHubEnabled,
        whatsappDeliveryEnabled: settings.whatsappDeliveryEnabled,
      },
      release: {
        statutoryFiling: compliance.legallyReviewed,
        bankIntegration: tenant ? await PlatformReleaseGateService.isReady(tenant.id, "BANK_INTEGRATION") : false,
        businessIntegrations: tenant ? await PlatformReleaseGateService.isReady(tenant.id, "BUSINESS_INTEGRATIONS") : false,
        whatsappDelivery: tenant ? await PlatformReleaseGateService.isReady(tenant.id, "WHATSAPP_DELIVERY") : false,
      },
      compliance,
    };
  }

  static async listTaxDeclarations(actor: Actor, ownOnly: boolean, financialYear?: string) {
    await this.requireFeature("itDeclarationsEnabled");
    return readPrisma.taxDeclaration.findMany({
      where: {
        employee: this.employeeWhere(actor, ownOnly ? selfEmployeeId(actor) : undefined),
        ...(financialYear && { financialYear }),
      },
      include: {
        employee: { select: { id: true, employeeCode: true, name: true } },
        items: { include: { proofs: { orderBy: { createdAt: "desc" } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: [{ financialYear: "desc" }, { createdAt: "desc" }],
      take: 1000,
    });
  }

  static async saveTaxDeclaration(data: any, actor: Actor, ownOnly: boolean) {
    await this.requireFeature("itDeclarationsEnabled");
    const employeeId = ownOnly ? selfEmployeeId(actor) : data.employeeId;
    if (!employeeId) throw new AppError("Employee is required", 400);
    await this.employee(employeeId, actor);
    const existing = await readPrisma.taxDeclaration.findUnique({
      where: { employeeId_financialYear: { employeeId, financialYear: data.financialYear } },
    });
    if (existing && existing.status !== ApprovalStatus.DRAFT && existing.status !== ApprovalStatus.REJECTED) {
      throw new AppError("Submitted tax declarations cannot be edited", 409);
    }
    return prisma.taxDeclaration.upsert({
      where: { employeeId_financialYear: { employeeId, financialYear: data.financialYear } },
      update: { taxRegime: data.taxRegime, status: ApprovalStatus.DRAFT, reviewerNote: null },
      create: { employeeId, financialYear: data.financialYear, taxRegime: data.taxRegime },
      include: { items: { include: { proofs: true } } },
    });
  }

  private static async declarationInScope(id: string, actor: Actor) {
    const declaration = await readPrisma.taxDeclaration.findFirst({
      where: { id, employee: this.employeeWhere(actor) },
      include: { employee: true, items: { include: { proofs: true } } },
    });
    if (!declaration) throw new AppError("Tax declaration not found", 404);
    return declaration;
  }

  static async addTaxItem(declarationId: string, data: any, actor: Actor) {
    const declaration = await this.declarationInScope(declarationId, actor);
    if (!isEditableApprovalStatus(declaration.status)) {
      throw new AppError("Only a draft tax declaration can be changed", 409);
    }
    return prisma.$transaction(async (tx) => {
      const item = await tx.taxDeclarationItem.create({ data: { ...data, declarationId } });
      const total = await tx.taxDeclarationItem.aggregate({ where: { declarationId }, _sum: { declaredAmount: true } });
      await tx.taxDeclaration.update({
        where: { id: declarationId },
        data: { totalDeclared: total._sum.declaredAmount || 0, status: ApprovalStatus.DRAFT },
      });
      return item;
    });
  }

  static async addInvestmentProof(data: any, actor: Actor) {
    const item = await readPrisma.taxDeclarationItem.findFirst({
      where: { id: data.declarationItemId, declaration: { employee: this.employeeWhere(actor) } },
      include: { declaration: true },
    });
    if (!item) throw new AppError("Tax declaration item not found", 404);
    if (!isEditableApprovalStatus(item.declaration.status)) {
      throw new AppError("Proofs cannot be changed after submission", 409);
    }
    if (Number(data.amount) > Number(item.declaredAmount)) {
      throw new AppError("Proof amount cannot exceed the declared item amount", 400);
    }
    const duplicate = await readPrisma.investmentProof.findFirst({
      where: { declarationItemId: item.id, checksum: data.checksum.toLowerCase() },
      select: { id: true },
    });
    if (duplicate) throw new AppError("This proof file is already attached", 409);
    return prisma.investmentProof.create({
      data: { ...data, checksum: data.checksum.toLowerCase() },
    });
  }

  static async uploadInvestmentProof(input: { declarationItemId: string; fileName: string; mimeType: string; amount: number; buffer: Buffer }, actor: Actor) {
    const extension = proofExtensions[input.mimeType];
    if (!extension) throw new AppError("Only PDF, PNG, JPEG and WebP proof files are allowed", 400);
    if (!input.buffer.length || input.buffer.length > 8 * 1024 * 1024) throw new AppError("Proof file must be between 1 byte and 8 MB", 400);
    validateProofMagic(input.buffer, input.mimeType);
    const item = await readPrisma.taxDeclarationItem.findFirst({
      where: { id: input.declarationItemId, declaration: { employee: this.employeeWhere(actor) } },
      include: { declaration: true },
    });
    if (!item) throw new AppError("Tax declaration item not found", 404);
    if (!isEditableApprovalStatus(item.declaration.status)) throw new AppError("Proofs cannot be changed after submission", 409);
    if (input.amount < 0 || input.amount > Number(item.declaredAmount)) throw new AppError("Proof amount cannot exceed the declared item amount", 400);
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 409);
    const checksum = createHash("sha256").update(input.buffer).digest("hex");
    const duplicate = await readPrisma.investmentProof.findFirst({ where: { declarationItemId: item.id, checksum } });
    if (duplicate) throw new AppError("This proof file is already attached", 409);
    const proofId = randomUUID();
    const directory = path.join(proofStorageRoot(), tenant.slug, "investment-proofs");
    const filePath = path.join(directory, `${proofId}${extension}`);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(filePath, input.buffer, { mode: 0o600, flag: "wx" });
    try {
      return await prisma.investmentProof.create({
        data: {
          id: proofId,
          declarationItemId: item.id,
          documentUrl: `internal://investment-proof/${proofId}`,
          fileName: input.fileName.replace(/[\r\n"]/g, "_").slice(0, 240),
          mimeType: input.mimeType,
          checksum,
          amount: input.amount,
        },
      });
    } catch (error) {
      await unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  static async investmentProofFile(id: string, actor: Actor) {
    const proof = await readPrisma.investmentProof.findFirst({
      where: { id, declarationItem: { declaration: { employee: this.employeeWhere(actor) } } },
    });
    if (!proof) throw new AppError("Investment proof not found", 404);
    if (!proof.documentUrl.startsWith("internal://investment-proof/")) {
      throw new AppError("This proof is stored by an external document provider", 409);
    }
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 409);
    const extension = proofExtensions[proof.mimeType];
    if (!extension) throw new AppError("Stored proof file type is unsupported", 409);
    const filePath = path.join(proofStorageRoot(), tenant.slug, "investment-proofs", `${proof.id}${extension}`);
    const content = await readFile(filePath).catch(() => { throw new AppError("Stored proof file is missing", 404); });
    const actualChecksum = createHash("sha256").update(content).digest("hex");
    if (actualChecksum !== proof.checksum) throw new AppError("Stored proof file failed integrity verification", 409);
    return { content, fileName: proof.fileName, mimeType: proof.mimeType };
  }

  static async submitTaxDeclaration(id: string, actor: Actor) {
    const declaration = await this.declarationInScope(id, actor);
    if (!isEditableApprovalStatus(declaration.status)) {
      throw new AppError("Tax declaration is already submitted or locked", 409);
    }
    if (!declaration.items.length || Number(declaration.totalDeclared) <= 0) {
      throw new AppError("Add at least one declaration item before submitting", 409);
    }
    const updated = await prisma.taxDeclaration.update({
      where: { id },
      data: { status: ApprovalStatus.PENDING, submittedByUserId: actorId(actor), submittedAt: new Date() },
    });
    try {
      const approval = await ApprovalEngineService.submit({
        entityType: "TAX_DECLARATION",
        entityId: id,
        employeeId: declaration.employeeId,
        requester: actor,
        amount: Number(declaration.totalDeclared),
        context: {
          branchId: declaration.employee.branchId,
          departmentId: declaration.employee.departmentId,
          locationId: declaration.employee.locationId,
          salaryType: declaration.employee.salaryType,
          category: declaration.taxRegime,
        },
      });
      return { declaration: updated, approval };
    } catch (error) {
      await prisma.taxDeclaration.update({ where: { id }, data: { status: ApprovalStatus.DRAFT, submittedAt: null } });
      throw error;
    }
  }

  static async reviewTaxDeclaration(id: string, data: any, actor: Actor) {
    await ApprovalEngineService.assertNoPendingRequest("TAX_DECLARATION", id);
    const declaration = await this.declarationInScope(id, actor);
    if (declaration.status !== ApprovalStatus.PENDING) throw new AppError("Tax declaration is not pending review", 409);
    if (declaration.submittedByUserId === actorId(actor)) throw new AppError("Maker-checker control requires a different reviewer", 409);
    const accepted = new Map<string, number>(data.acceptedItems.map((item: any) => [item.itemId, Number(item.acceptedAmount)]));
    for (const item of declaration.items) {
      const amount = accepted.get(item.id) ?? 0;
      if (amount > Number(item.declaredAmount)) throw new AppError("Accepted amount cannot exceed declared amount", 400);
    }
    return prisma.$transaction(async (tx) => {
      for (const item of declaration.items) {
        const amount = data.status === "APPROVED" ? accepted.get(item.id) ?? 0 : 0;
        await tx.taxDeclarationItem.update({ where: { id: item.id }, data: { acceptedAmount: amount } });
        await tx.investmentProof.updateMany({
          where: { declarationItemId: item.id },
          data: { status: data.status, reviewedByUserId: actorId(actor), reviewedAt: new Date(), reviewerNote: data.reviewerNote },
        });
      }
      const totalAccepted = data.status === "APPROVED"
        ? round([...accepted.values()].reduce((sum, value) => sum + value, 0))
        : 0;
      return tx.taxDeclaration.update({
        where: { id },
        data: {
          status: data.status,
          totalAccepted,
          reviewedByUserId: actorId(actor),
          reviewedAt: new Date(),
          reviewerNote: data.reviewerNote,
          ...(data.status === "APPROVED" && { lockedAt: new Date() }),
        },
        include: { items: { include: { proofs: true } } },
      });
    });
  }

  static async listBenefitPlans(activeOnly = false) {
    await this.requireFeature("flexibleBenefitsEnabled");
    const now = new Date();
    return readPrisma.benefitPlan.findMany({
      where: activeOnly ? { isActive: true, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] } : {},
      include: { components: { orderBy: [{ displayOrder: "asc" }, { name: "asc" }] } },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });
  }

  static async createBenefitPlan(data: any) {
    await this.requireFeature("flexibleBenefitsEnabled");
    const componentTotal = round(data.components.reduce((sum: number, item: any) => sum + Number(item.annualLimit), 0));
    if (data.annualLimit > 0 && componentTotal < data.annualLimit) {
      throw new AppError("Benefit component limits must cover the plan annual limit", 400);
    }
    return prisma.benefitPlan.create({
      data: {
        code: data.code.toUpperCase(),
        name: data.name,
        description: data.description,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo,
        annualLimit: data.annualLimit,
        components: { create: data.components.map((item: any) => ({ ...item, code: item.code.toUpperCase() })) },
      },
      include: { components: { orderBy: { displayOrder: "asc" } } },
    });
  }

  static async listBenefitElections(actor: Actor, ownOnly: boolean, financialYear?: string) {
    await this.requireFeature("flexibleBenefitsEnabled");
    return readPrisma.employeeBenefitElection.findMany({
      where: {
        employee: this.employeeWhere(actor, ownOnly ? selfEmployeeId(actor) : undefined),
        ...(financialYear && { financialYear }),
      },
      include: {
        employee: { select: { id: true, employeeCode: true, name: true } },
        plan: { select: { id: true, code: true, name: true, annualLimit: true } },
        component: true,
      },
      orderBy: [{ financialYear: "desc" }, { updatedAt: "desc" }],
      take: 2000,
    });
  }

  static async saveBenefitElection(data: any, actor: Actor, ownOnly: boolean) {
    await this.requireFeature("flexibleBenefitsEnabled");
    const employeeId = ownOnly ? selfEmployeeId(actor) : data.employeeId;
    if (!employeeId) throw new AppError("Employee is required", 400);
    const employee = await this.employee(employeeId, actor);
    const component = await readPrisma.benefitPlanComponent.findFirst({
      where: { id: data.componentId, planId: data.planId, isActive: true, plan: { isActive: true } },
      include: { plan: true },
    });
    if (!component) throw new AppError("Benefit plan component is not active", 404);
    if (Number(data.electedAmount) > Number(component.annualLimit)) {
      throw new AppError("Election exceeds the component annual limit", 400);
    }
    const other = await readPrisma.employeeBenefitElection.aggregate({
      where: { employeeId, planId: data.planId, financialYear: data.financialYear, componentId: { not: data.componentId }, status: { not: ApprovalStatus.REJECTED } },
      _sum: { electedAmount: true },
    });
    if (Number(other._sum.electedAmount || 0) + Number(data.electedAmount) > Number(component.plan.annualLimit)) {
      throw new AppError("Total elections exceed the benefit plan annual limit", 400);
    }
    const existing = await readPrisma.employeeBenefitElection.findUnique({
      where: { employeeId_componentId_financialYear: { employeeId, componentId: data.componentId, financialYear: data.financialYear } },
    });
    if (existing && !isEditableApprovalStatus(existing.status)) {
      throw new AppError("Submitted benefit elections cannot be edited", 409);
    }
    return prisma.employeeBenefitElection.upsert({
      where: { employeeId_componentId_financialYear: { employeeId, componentId: data.componentId, financialYear: data.financialYear } },
      update: { electedAmount: data.electedAmount, planId: data.planId, status: ApprovalStatus.DRAFT, reviewerNote: null },
      create: { employeeId, planId: data.planId, componentId: data.componentId, financialYear: data.financialYear, electedAmount: data.electedAmount },
      include: { plan: true, component: true, employee: { select: { employeeCode: true, name: true } } },
    });
  }

  static async submitBenefitElection(id: string, actor: Actor) {
    const election = await readPrisma.employeeBenefitElection.findFirst({
      where: { id, employee: this.employeeWhere(actor) },
      include: { employee: true, component: true },
    });
    if (!election) throw new AppError("Benefit election not found", 404);
    if (!isEditableApprovalStatus(election.status)) throw new AppError("Benefit election is already submitted", 409);
    await prisma.employeeBenefitElection.update({ where: { id }, data: { status: ApprovalStatus.PENDING, submittedByUserId: actorId(actor), submittedAt: new Date() } });
    try {
      const approval = await ApprovalEngineService.submit({
        entityType: "BENEFIT_ELECTION",
        entityId: id,
        employeeId: election.employeeId,
        requester: actor,
        amount: Number(election.electedAmount),
        context: {
          branchId: election.employee.branchId,
          departmentId: election.employee.departmentId,
          locationId: election.employee.locationId,
          salaryType: election.employee.salaryType,
          category: election.component.code,
        },
      });
      return { election: await readPrisma.employeeBenefitElection.findUnique({ where: { id } }), approval };
    } catch (error) {
      await prisma.employeeBenefitElection.update({ where: { id }, data: { status: ApprovalStatus.DRAFT, submittedAt: null } });
      throw error;
    }
  }

  static async reviewBenefitElection(id: string, data: any, actor: Actor) {
    await ApprovalEngineService.assertNoPendingRequest("BENEFIT_ELECTION", id);
    const election = await readPrisma.employeeBenefitElection.findFirst({ where: { id, employee: this.employeeWhere(actor) } });
    if (!election) throw new AppError("Benefit election not found", 404);
    if (election.status !== ApprovalStatus.PENDING) throw new AppError("Benefit election is not pending", 409);
    if (election.submittedByUserId === actorId(actor)) throw new AppError("Maker-checker control requires a different reviewer", 409);
    const approvedAmount = data.status === "APPROVED" ? Number(data.approvedAmount ?? election.electedAmount) : 0;
    if (approvedAmount > Number(election.electedAmount)) throw new AppError("Approved amount cannot exceed elected amount", 400);
    return prisma.employeeBenefitElection.update({
      where: { id },
      data: { status: data.status, approvedAmount, reviewedByUserId: actorId(actor), reviewedAt: new Date(), reviewerNote: data.reviewerNote },
    });
  }

  static async listContractors() {
    await this.requireFeature("contractorPayrollEnabled");
    const contractors = await readPrisma.contractor.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], take: 5000 });
    return contractors.map(({ bankAccountEncrypted, ...item }) => ({
      ...item,
      bankAccountMasked: bankAccountEncrypted ? maskAccount(decryptPlatformSecret(bankAccountEncrypted)) : null,
      hasBankAccount: Boolean(bankAccountEncrypted),
    }));
  }

  static async saveContractor(data: any) {
    await this.requireFeature("contractorPayrollEnabled");
    const { bankAccountNumber, ...safe } = data;
    return prisma.contractor.create({
      data: {
        ...safe,
        contractorCode: data.contractorCode.toUpperCase(),
        bankAccountEncrypted: bankAccountNumber ? encryptPlatformSecret(bankAccountNumber) : null,
      },
      select: { id: true, contractorCode: true, name: true, businessName: true, phone: true, pan: true, gstin: true, isActive: true, createdAt: true },
    });
  }

  static async listContractorPayments() {
    await this.requireFeature("contractorPayrollEnabled");
    return readPrisma.contractorPayment.findMany({
      include: { contractor: { select: { id: true, contractorCode: true, name: true, businessName: true } } },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
  }

  static async createContractorPayment(data: any, actor: Actor) {
    await this.requireFeature("contractorPayrollEnabled");
    const contractor = await readPrisma.contractor.findFirst({ where: { id: data.contractorId, isActive: true } });
    if (!contractor) throw new AppError("Active contractor not found", 404);
    const netAmount = round(Number(data.grossAmount) - Number(data.tdsAmount) - Number(data.otherDeduction));
    const payment = await prisma.contractorPayment.create({
      data: { ...data, netAmount, submittedByUserId: actorId(actor), submittedAt: new Date(), status: ApprovalStatus.PENDING },
    });
    try {
      const approval = await ApprovalEngineService.submit({
        entityType: "CONTRACTOR_PAYMENT",
        entityId: payment.id,
        requester: actor,
        amount: Number(payment.netAmount),
        context: { category: contractor.serviceCategory },
      });
      return { payment, approval };
    } catch (error) {
      await prisma.contractorPayment.delete({ where: { id: payment.id } });
      throw error;
    }
  }

  static async reviewContractorPayment(id: string, data: any, actor: Actor) {
    await ApprovalEngineService.assertNoPendingRequest("CONTRACTOR_PAYMENT", id);
    const payment = await readPrisma.contractorPayment.findUnique({ where: { id } });
    if (!payment) throw new AppError("Contractor payment not found", 404);
    if (payment.status !== ApprovalStatus.PENDING) throw new AppError("Contractor payment is not pending", 409);
    if (payment.submittedByUserId === actorId(actor)) throw new AppError("Maker-checker control requires a different reviewer", 409);
    return prisma.contractorPayment.update({
      where: { id },
      data: { status: data.status, reviewedByUserId: actorId(actor), reviewedAt: new Date(), reviewerNote: data.reviewerNote },
    });
  }

  static async listIntegrations() {
    const integrations = await readPrisma.tenantIntegration.findMany({
      include: { syncRuns: { orderBy: { createdAt: "desc" }, take: 5 } },
      orderBy: [{ provider: "asc" }, { displayName: "asc" }],
    });
    return integrations.map(({ secretEncrypted, ...integration }) => ({ ...integration, credentialConfigured: Boolean(secretEncrypted) }));
  }

  static async saveIntegration(data: any, actor: Actor) {
    await this.requireFeature("integrationHubEnabled");
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 409);
    if (data.status === IntegrationStatus.ACTIVE) {
      await PlatformReleaseGateService.assertReady(tenant.id, releaseCapability(data.provider));
    }
    const existing = await readPrisma.tenantIntegration.findUnique({
      where: { provider_displayName: { provider: data.provider, displayName: data.displayName } },
    });
    if (data.status === IntegrationStatus.ACTIVE && !data.secret && !existing?.secretEncrypted) {
      throw new AppError("Configure a write-only provider credential before activating", 409);
    }
    const secretEncrypted = data.secret ? encryptPlatformSecret(data.secret) : undefined;
    return prisma.tenantIntegration.upsert({
      where: { provider_displayName: { provider: data.provider, displayName: data.displayName } },
      update: {
        status: data.status,
        config: data.config,
        ...(secretEncrypted && { secretEncrypted }),
        updatedByUserId: actorId(actor),
      },
      create: {
        provider: data.provider,
        displayName: data.displayName,
        status: data.status,
        config: data.config,
        secretEncrypted: secretEncrypted || null,
        createdByUserId: actorId(actor),
        updatedByUserId: actorId(actor),
      },
      select: { id: true, provider: true, displayName: true, status: true, config: true, lastValidatedAt: true, lastSyncAt: true, createdAt: true, updatedAt: true },
    });
  }

  private static async buildExport(resourceType: string, actor: Actor, from?: Date, to?: Date) {
    const rangeFrom = from || new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const rangeTo = to || new Date();
    const employeeWhere = this.employeeWhere(actor);
    if (resourceType === "EMPLOYEES") {
      return readPrisma.employee.findMany({
        where: employeeWhere,
        select: { employeeCode: true, name: true, email: true, phone: true, designation: true, department: true, salaryType: true, status: true, joiningDate: true, exitDate: true },
        orderBy: { employeeCode: "asc" },
        take: 5000,
      });
    }
    if (resourceType === "ATTENDANCE") {
      return readPrisma.attendance.findMany({
        where: { date: { gte: rangeFrom, lte: rangeTo }, employee: employeeWhere },
        include: { employee: { select: { employeeCode: true, name: true } } },
        orderBy: [{ date: "asc" }, { employee: { employeeCode: "asc" } }],
        take: 20_000,
      });
    }
    if (resourceType === "PAYROLL_JOURNALS") {
      return readPrisma.payroll.findMany({
        where: { periodEnd: { gte: rangeFrom, lte: rangeTo }, status: { in: [PayrollStatus.APPROVED, PayrollStatus.PAID] }, employee: employeeWhere },
        include: { employee: { select: { employeeCode: true, name: true } }, statutoryLines: true },
        orderBy: [{ periodEnd: "asc" }, { employee: { employeeCode: "asc" } }],
        take: 20_000,
      });
    }
    if (resourceType === "EXPENSES") {
      return readPrisma.payAdjustment.findMany({
        where: { type: { in: ["CLAIM", "REIMBURSEMENT"] }, status: ApprovalStatus.APPROVED, periodEnd: { gte: rangeFrom, lte: rangeTo }, employee: employeeWhere },
        include: { employee: { select: { employeeCode: true, name: true } } },
        orderBy: { periodEnd: "asc" },
        take: 20_000,
      });
    }
    const [employees, payroll, attendance, expenses] = await Promise.all([
      readPrisma.employee.count({ where: employeeWhere }),
      readPrisma.payroll.aggregate({ where: { periodEnd: { gte: rangeFrom, lte: rangeTo }, employee: employeeWhere, status: { notIn: [PayrollStatus.CANCELLED, PayrollStatus.REVERSED] } }, _sum: { grossSalary: true, totalDeduction: true, finalSalary: true }, _count: true }),
      readPrisma.attendance.groupBy({ by: ["status"], where: { date: { gte: rangeFrom, lte: rangeTo }, employee: employeeWhere }, _count: true }),
      readPrisma.payAdjustment.aggregate({ where: { periodEnd: { gte: rangeFrom, lte: rangeTo }, employee: employeeWhere, status: ApprovalStatus.APPROVED }, _sum: { amount: true }, _count: true }),
    ]);
    return [{ rangeFrom, rangeTo, employees, payroll, attendance, expenses }];
  }

  static async runIntegration(id: string, data: any, actor: Actor) {
    await this.requireFeature("integrationHubEnabled");
    const integration = await readPrisma.tenantIntegration.findUnique({ where: { id } });
    if (!integration) throw new AppError("Integration not found", 404);
    const run = await prisma.integrationSyncRun.create({
      data: { integrationId: id, direction: "EXPORT", resourceType: data.resourceType, status: "RUNNING", startedAt: new Date(), requestPayload: jsonValue({ from: data.from, to: data.to, pushToProvider: data.pushToProvider }) },
    });
    try {
      const records = await this.buildExport(data.resourceType, actor, data.from, data.to);
      const payload = { resourceType: data.resourceType, generatedAt: new Date(), records: jsonValue(records) };
      let providerResponse: unknown = null;
      if (data.pushToProvider) {
        if (integration.status !== IntegrationStatus.ACTIVE) throw new AppError("Integration must be Active before provider push", 409);
        const tenant = getTenantContext();
        if (!tenant) throw new AppError("Tenant context is required", 409);
        await PlatformReleaseGateService.assertReady(tenant.id, releaseCapability(integration.provider));
        providerResponse = await IntegrationAdapterService.push(integration, payload, run.id);
      }
      const completed = await prisma.integrationSyncRun.update({
        where: { id: run.id },
        data: { status: "COMPLETED", recordsRead: records.length, recordsWritten: data.pushToProvider ? records.length : 0, requestPayload: payload as any, responsePayload: providerResponse ? jsonValue(providerResponse) : Prisma.JsonNull, completedAt: new Date() },
      });
      await prisma.tenantIntegration.update({ where: { id }, data: { lastSyncAt: new Date(), lastValidatedAt: data.pushToProvider ? new Date() : integration.lastValidatedAt } });
      return { run: completed, preview: data.pushToProvider ? undefined : records.slice(0, 100), providerResponse };
    } catch (error) {
      await prisma.integrationSyncRun.update({
        where: { id: run.id },
        data: { status: "FAILED", errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Integration failed", completedAt: new Date() },
      });
      await prisma.tenantIntegration.update({ where: { id }, data: { status: IntegrationStatus.ERROR } });
      throw error;
    }
  }

  static async queueWhatsAppDocument(data: any, actor: Actor) {
    const settings = await this.requireFeature("whatsappDeliveryEnabled");
    if (!settings.integrationHubEnabled) throw new AppError("Integration hub is disabled", 409);
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 409);
    await PlatformReleaseGateService.assertReady(tenant.id, "WHATSAPP_DELIVERY");
    const employee = await readPrisma.employee.findFirst({
      where: this.employeeWhere(actor, data.employeeId),
      select: { id: true, employeeCode: true, name: true, phone: true },
    });
    if (!employee) throw new AppError("Employee is outside your assigned organization scope", 403);
    const integration = await readPrisma.tenantIntegration.findFirst({ where: { provider: IntegrationProvider.WHATSAPP, status: IntegrationStatus.ACTIVE } });
    if (!integration) throw new AppError("No active WhatsApp integration is configured", 409);
    const templateName = String((integration.config as any).templateName || "").trim();
    if (!templateName) throw new AppError("Configure an approved WhatsApp template before sending documents", 409);
    const delivery = await prisma.documentDelivery.create({
      data: {
        integrationId: integration.id,
        employeeId: employee.id,
        documentType: data.documentType,
        referenceId: data.referenceId,
        destinationMasked: maskPhone(employee.phone),
        destinationEncrypted: encryptPlatformSecret(employee.phone),
        metadata: jsonValue({ documentUrl: data.documentUrl, fileName: data.fileName, caption: data.caption, consentReference: data.consentReference, templateName }),
        createdByUserId: actorId(actor),
      },
    });
    try {
      await prisma.documentDelivery.update({ where: { id: delivery.id }, data: { status: "PROCESSING" } });
      const response = await IntegrationAdapterService.push(integration, {
        recipient: employee.phone,
        employeeCode: employee.employeeCode,
        employeeName: employee.name,
        documentType: data.documentType,
        referenceId: data.referenceId,
        documentUrl: data.documentUrl,
        fileName: data.fileName,
        caption: data.caption,
        consentReference: data.consentReference,
        templateName,
      }, delivery.id);
      return prisma.documentDelivery.update({
        where: { id: delivery.id },
        data: { status: "SENT", sentAt: new Date(), providerMessageId: response.providerRequestId },
      });
    } catch (error) {
      await prisma.documentDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", failedAt: new Date(), errorMessage: error instanceof Error ? error.message : "Delivery failed" } });
      throw error;
    }
  }

  static async listDeliveries(actor: Actor) {
    return readPrisma.documentDelivery.findMany({
      where: { OR: [{ employeeId: null }, { employee: this.employeeWhere(actor) }] },
      include: { employee: { select: { employeeCode: true, name: true } }, integration: { select: { provider: true, displayName: true } } },
      orderBy: { queuedAt: "desc" },
      take: 2000,
    });
  }

  static async submitBankBatch(batchId: string, actor: Actor) {
    await this.requireFeature("integrationHubEnabled");
    await ApprovalEngineService.assertNoPendingRequest("BANK_PAYMENT_BATCH", batchId);
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 409);
    await PlatformReleaseGateService.assertReady(tenant.id, "BANK_INTEGRATION");
    const integration = await readPrisma.tenantIntegration.findFirst({ where: { provider: IntegrationProvider.BANK_API, status: IntegrationStatus.ACTIVE } });
    if (!integration) throw new AppError("No active bank API integration is configured", 409);
    const batch = await readPrisma.bankPaymentBatch.findUnique({
      where: { id: batchId },
      include: { items: { include: { employee: { select: { id: true, employeeCode: true, name: true } }, payroll: { select: { status: true } } } } },
    });
    if (!batch) throw new AppError("Bank payment batch not found", 404);
    if (!["DRAFT", "GENERATED"].includes(batch.status)) throw new AppError("Bank batch is already submitted or closed", 409);
    for (const item of batch.items) {
      await this.employee(item.employeeId, actor);
      if (item.payroll.status !== PayrollStatus.APPROVED) throw new AppError("Every bank item must still reference approved payroll", 409);
    }
    const payload = {
      reference: batch.reference,
      paymentDate: batch.paymentDate,
      totalAmount: batch.totalAmount,
      currency: "INR",
      payments: batch.items.map((item) => ({
        employeeCode: item.employee.employeeCode,
        beneficiaryName: item.accountName,
        accountNumber: decryptPlatformSecret(item.accountNumberEncrypted),
        ifsc: item.ifsc,
        amount: item.amount,
      })),
    };
    const response = await IntegrationAdapterService.push(integration, payload, batch.id);
    await prisma.$transaction([
      prisma.bankPaymentBatch.update({ where: { id: batch.id }, data: { status: "SUBMITTED" } }),
      prisma.bankPaymentItem.updateMany({ where: { batchId: batch.id }, data: { status: "SUBMITTED" } }),
    ]);
    return { batchId: batch.id, status: "SUBMITTED", provider: integration.displayName, response };
  }
}
