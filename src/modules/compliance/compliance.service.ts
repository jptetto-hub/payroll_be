import { createHash } from "node:crypto";
import { ApprovalStatus, PayrollStatus, RuleVersionStatus, SalaryType } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";
import { decryptPlatformSecret, encryptPlatformSecret } from "../../shared/security/platform-secret.util";
import { AppError } from "../../shared/utils/app-error";
import { SettingsService } from "../settings/settings.service";
import { resolveEmployeeScope } from "../../shared/utils/employee-scope.util";
import { getTenantContext } from "../../config/tenant-context";
import { PlatformReleaseGateService } from "../platform/platform-release-gate.service";
import { ApprovalEngineService } from "../enterprise/approval-engine.service";

const checksum = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const addUtcDays = (date: Date, days: number) => {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
};

export class ComplianceService {
  private static employeeWhere(actor: any, employeeId?: string) {
    return resolveEmployeeScope({ authUser: actor, employeeId }).employeeWhere;
  }

  private static async assertEmployee(employeeId: string, actor: any) {
    const employee = await readPrisma.employee.findFirst({
      where: this.employeeWhere(actor, employeeId),
      select: { id: true },
    });
    if (!employee) throw new AppError("Employee is outside your assigned organization scope", 403);
  }
  static listRules() { return readPrisma.statutoryRuleVersion.findMany({ orderBy: [{ ruleType: "asc" }, { version: "desc" }] }); }
  static async createRule(data: any, actorId: string) {
    const latest = await prisma.statutoryRuleVersion.aggregate({ where: { ruleType: data.ruleType, jurisdiction: data.jurisdiction, stateCode: data.stateCode || null }, _max: { version: true } });
    return prisma.statutoryRuleVersion.create({ data: { ...data, stateCode: data.stateCode || null, version: (latest._max.version || 0) + 1, createdBy: actorId, checksum: checksum(data) } });
  }
  static async changeRuleStatus(id: string, status: RuleVersionStatus, actorId: string) {
    const rule = await prisma.statutoryRuleVersion.findUnique({ where: { id } });
    if (!rule) throw new AppError("Statutory rule version not found", 404);
    if (status === RuleVersionStatus.REVIEWED) {
      if (rule.status !== RuleVersionStatus.DRAFT) throw new AppError("Only draft rules can be reviewed", 409);
      if (rule.createdBy && rule.createdBy === actorId) throw new AppError("Maker-checker control requires a different reviewer", 409);
      return prisma.statutoryRuleVersion.update({ where: { id }, data: { status, reviewedBy: actorId, reviewedAt: new Date() } });
    }
    if (status === RuleVersionStatus.ACTIVE) {
      if (rule.status !== RuleVersionStatus.REVIEWED) throw new AppError("Only reviewed rules can be activated", 409);
      return prisma.$transaction(async (tx) => {
        await tx.statutoryRuleVersion.updateMany({ where: { ruleType: rule.ruleType, jurisdiction: rule.jurisdiction, stateCode: rule.stateCode, status: RuleVersionStatus.ACTIVE }, data: { status: RuleVersionStatus.RETIRED, effectiveTo: rule.effectiveFrom } });
        return tx.statutoryRuleVersion.update({ where: { id }, data: { status } });
      });
    }
    return prisma.statutoryRuleVersion.update({ where: { id }, data: { status: RuleVersionStatus.RETIRED } });
  }

  static async profile(employeeId: string, actor: any) { await this.assertEmployee(employeeId, actor); return readPrisma.employeeStatutoryProfile.findUnique({ where: { employeeId } }); }
  static async saveProfile(employeeId: string, data: any, actor: any) { await this.assertEmployee(employeeId, actor); return prisma.employeeStatutoryProfile.upsert({ where: { employeeId }, update: data, create: { employeeId, ...data } }); }

  static async readiness(onDate = new Date()) {
    const settings = await SettingsService.getSystemSettingCached();
    const rules = await readPrisma.statutoryRuleVersion.findMany({ where: { status: RuleVersionStatus.ACTIVE, effectiveFrom: { lte: onDate }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: onDate } }] } });
    const tenant = getTenantContext();
    const legallyReviewed = tenant
      ? await PlatformReleaseGateService.isReady(tenant.id, "STATUTORY_FILING")
      : false;
    return {
      enabled: settings.statutoryComplianceEnabled && legallyReviewed,
      activeRuleTypes: rules.map((rule) => rule.ruleType),
      legallyReviewed,
      warning: legallyReviewed
        ? "The vendor release evidence is recorded. Verify the filing period and government utility version before submission."
        : "Generated compliance data must be reviewed by a qualified Indian payroll/tax professional before filing.",
    };
  }

  static listAdjustments(actor: any) { return readPrisma.payAdjustment.findMany({ where: { employee: this.employeeWhere(actor) }, include: { employee: { select: { employeeCode: true, name: true } } }, orderBy: { createdAt: "desc" }, take: 1000 }); }
  static async createAdjustment(data: any, actorId: string, actor: any) {
    await this.assertEmployee(data.employeeId, actor);
    const settings = await SettingsService.getSystemSettingCached();
    if (["CLAIM", "REIMBURSEMENT"].includes(data.type) && !settings.claimsEnabled) throw new AppError("Claims and reimbursements are not enabled for this company", 409);
    if (data.periodEnd < data.periodStart) throw new AppError("Adjustment period end must follow its start", 400);
    const adjustment = await prisma.payAdjustment.create({ data: { ...data, submittedBy: actorId } });
    try {
      const employee = await readPrisma.employee.findUnique({ where: { id: data.employeeId }, select: { branchId: true, departmentId: true, locationId: true, salaryType: true } });
      const approvalRequest = await ApprovalEngineService.submit({
        entityType: "PAY_ADJUSTMENT",
        entityId: adjustment.id,
        employeeId: adjustment.employeeId,
        requester: actor,
        amount: Number(adjustment.amount),
        context: { branchId: employee?.branchId, departmentId: employee?.departmentId, locationId: employee?.locationId, salaryType: employee?.salaryType, category: adjustment.type },
      });
      return { ...adjustment, approvalRequest };
    } catch (error) {
      await prisma.payAdjustment.delete({ where: { id: adjustment.id } });
      throw error;
    }
  }
  static async reviewAdjustment(id: string, status: "APPROVED" | "REJECTED", actorId: string, actor: any) {
    await ApprovalEngineService.assertNoPendingRequest("PAY_ADJUSTMENT", id);
    const item = await prisma.payAdjustment.findFirst({ where: { id, employee: this.employeeWhere(actor) } });
    if (!item) throw new AppError("Pay adjustment not found", 404);
    if (item.status !== ApprovalStatus.PENDING) throw new AppError("Pay adjustment is already reviewed or locked", 409);
    if (item.submittedBy === actorId) throw new AppError("Maker-checker control requires a different reviewer", 409);
    return prisma.$transaction(async (tx) => {
      const changed = await tx.payAdjustment.updateMany({
        where: { id, status: ApprovalStatus.PENDING },
        data: { status, reviewedBy: actorId, reviewedAt: new Date() },
      });
      if (changed.count !== 1) {
        throw new AppError("Pay adjustment was already reviewed", 409);
      }
      return tx.payAdjustment.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: "Serializable" });
  }

  static listSettlements(actor: any) {
    return readPrisma.fullAndFinalSettlement.findMany({
      where: { employee: this.employeeWhere(actor) },
      include: { employee: { select: { employeeCode: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
  }

  static async createSettlement(data: any, actor: any, actorId: string) {
    const employee = await prisma.employee.findFirst({ where: this.employeeWhere(actor, data.employeeId) });
    if (!employee) throw new AppError("Employee not found", 404);
    if (data.lastWorkingDay < employee.joiningDate) {
      throw new AppError("Last working day cannot be before the joining date", 400);
    }
    const existing = await readPrisma.fullAndFinalSettlement.findFirst({
      where: {
        employeeId: data.employeeId,
        status: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
      },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(
        "An active full-and-final settlement already exists for this employee",
        409,
      );
    }
    const salary = await readPrisma.salaryHistory.findFirst({
      where: {
        employeeId: employee.id,
        effectiveFrom: { lte: data.lastWorkingDay },
      },
      orderBy: { effectiveFrom: "desc" },
      select: { salaryAmount: true },
    });
    if (!salary) {
      throw new AppError("No effective salary exists for the last working day", 409);
    }
    const cycleStart =
      employee.salaryType === SalaryType.WEEKLY
        ? addUtcDays(data.lastWorkingDay, -((data.lastWorkingDay.getUTCDay() + 6) % 7))
        : new Date(Date.UTC(data.lastWorkingDay.getUTCFullYear(), data.lastWorkingDay.getUTCMonth(), 1));
    const cycleEnd =
      employee.salaryType === SalaryType.WEEKLY
        ? addUtcDays(cycleStart, 5)
        : new Date(Date.UTC(data.lastWorkingDay.getUTCFullYear(), data.lastWorkingDay.getUTCMonth() + 1, 0));
    const [assignments, holidays] = await Promise.all([
      readPrisma.shiftAssignment.findMany({
        where: {
          employeeId: employee.id,
          effectiveFrom: { lte: cycleEnd },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: cycleStart } }],
        },
        include: { shift: { select: { weeklyOffDays: true } } },
        orderBy: { effectiveFrom: "desc" },
      }),
      readPrisma.holiday.findMany({
        where: {
          date: { gte: cycleStart, lte: cycleEnd },
          OR: [{ locationId: null }, { locationId: employee.locationId }],
        },
        select: { date: true },
      }),
    ]);
    const holidayDates = new Set(holidays.map((item) => dateKey(item.date)));
    let cycleWorkingDays = 0;
    for (let date = new Date(cycleStart); date <= cycleEnd; date = addUtcDays(date, 1)) {
      const assignment = assignments.find(
        (item) =>
          item.effectiveFrom <= date &&
          (!item.effectiveTo || item.effectiveTo >= date),
      );
      const weeklyOffDays = Array.isArray(assignment?.shift.weeklyOffDays)
        ? assignment.shift.weeklyOffDays.map(Number)
        : [0];
      if (!weeklyOffDays.includes(date.getUTCDay()) && !holidayDates.has(dateKey(date))) {
        cycleWorkingDays += 1;
      }
    }
    cycleWorkingDays = Math.max(cycleWorkingDays, 1);
    if (data.payableDays > cycleWorkingDays) {
      throw new AppError(
        `Payable days cannot exceed ${cycleWorkingDays} working day(s) in the final salary cycle`,
        400,
      );
    }
    const salaryPayable = round(
      (Number(salary.salaryAmount) / cycleWorkingDays) * data.payableDays,
    );
    const netPayable = round(
      salaryPayable +
        data.leaveEncashment +
        data.gratuity +
        data.otherEarnings -
        data.noticeRecovery -
        data.otherDeductions,
    );
    const settlement = await prisma.fullAndFinalSettlement.create({
      data: {
        ...data,
        salaryPayable,
        netPayable,
        status: ApprovalStatus.PENDING,
        submittedBy: actorId,
      },
    });
    try {
      const approvalRequest = await ApprovalEngineService.submit({
        entityType: "FULL_AND_FINAL",
        entityId: settlement.id,
        employeeId: settlement.employeeId,
        requester: actor,
        amount: Number(settlement.netPayable),
        context: { branchId: employee.branchId, departmentId: employee.departmentId, locationId: employee.locationId, salaryType: employee.salaryType, category: "FULL_AND_FINAL" },
      });
      return { ...settlement, approvalRequest };
    } catch (error) {
      await prisma.fullAndFinalSettlement.delete({ where: { id: settlement.id } });
      throw error;
    }
  }

  static async reviewSettlement(id: string, status: "APPROVED" | "REJECTED", actor: any, actorId: string) {
    await ApprovalEngineService.assertNoPendingRequest("FULL_AND_FINAL", id);
    const settlement = await prisma.fullAndFinalSettlement.findFirst({
      where: { id, employee: this.employeeWhere(actor) },
    });
    if (!settlement) throw new AppError("Full-and-final settlement not found", 404);
    if (settlement.status !== ApprovalStatus.PENDING) throw new AppError("Settlement is already reviewed", 409);
    if (settlement.submittedBy === actorId) throw new AppError("Maker-checker control requires a different reviewer", 409);
    return prisma.$transaction(async (tx) => {
      const changed = await tx.fullAndFinalSettlement.updateMany({
        where: { id, status: ApprovalStatus.PENDING },
        data: { status, approvedBy: actorId, approvedAt: new Date() },
      });
      if (changed.count !== 1) {
        throw new AppError("Settlement was already reviewed", 409);
      }
      if (status === "APPROVED") {
        await tx.employee.update({
          where: { id: settlement.employeeId },
          data: { exitDate: settlement.lastWorkingDay },
        });
      }
      return tx.fullAndFinalSettlement.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: "Serializable" });
  }

  static async createBankBatch(data: any, actorId: string, actor: any) {
    const payrollIds = data.items.map((item: any) => item.payrollId);
    const payrolls = await prisma.payroll.findMany({ where: { id: { in: payrollIds }, status: PayrollStatus.APPROVED, employee: this.employeeWhere(actor) }, include: { employee: { select: { id: true } } } });
    if (payrolls.length !== new Set(payrollIds).size) throw new AppError("Every payment item must reference an approved payroll", 409);
    const byId = new Map(payrolls.map((payroll) => [payroll.id, payroll]));
    const totalAmount = round(data.items.reduce((sum: number, item: any) => sum + Number(byId.get(item.payrollId)!.finalSalary), 0));
    const batch = await prisma.bankPaymentBatch.create({ data: { reference: data.reference, paymentDate: data.paymentDate, bankFormat: data.bankFormat, totalAmount, itemCount: data.items.length, generatedBy: actorId, items: { create: data.items.map((item: any) => { const payroll = byId.get(item.payrollId)!; return { employeeId: payroll.employeeId, payrollId: payroll.id, accountName: item.accountName, accountNumberEncrypted: encryptPlatformSecret(item.accountNumber), ifsc: item.ifsc, amount: payroll.finalSalary }; }) } }, include: { items: true } });
    try {
      const approvalRequest = await ApprovalEngineService.submit({ entityType: "BANK_PAYMENT_BATCH", entityId: batch.id, requester: actor, amount: Number(batch.totalAmount), context: { category: data.bankFormat } });
      return { ...batch, approvalRequest };
    } catch (error) {
      await prisma.bankPaymentBatch.delete({ where: { id: batch.id } });
      throw error;
    }
  }

  static listBankBatches(actor: any) {
    return readPrisma.bankPaymentBatch.findMany({
      where: {
        items: {
          some: {},
          every: { employee: this.employeeWhere(actor) },
        },
      },
      select: {
        id: true,
        reference: true,
        paymentDate: true,
        bankFormat: true,
        status: true,
        totalAmount: true,
        itemCount: true,
        fileChecksum: true,
        generatedAt: true,
        createdAt: true,
        items: {
          select: {
            id: true,
            amount: true,
            status: true,
            employee: { select: { employeeCode: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
  }

  static async bankFile(batchId: string, actor: any) {
    await ApprovalEngineService.assertNoPendingRequest("BANK_PAYMENT_BATCH", batchId);
    const batch = await prisma.bankPaymentBatch.findUnique({ where: { id: batchId }, include: { items: { include: { employee: { select: { employeeCode: true, name: true } } } } } });
    if (!batch) throw new AppError("Bank payment batch not found", 404);
    const visibleEmployeeCount = await readPrisma.employee.count({
      where: {
        AND: [
          this.employeeWhere(actor),
          { id: { in: batch.items.map((item) => item.employeeId) } },
        ],
      },
    });
    if (visibleEmployeeCount !== new Set(batch.items.map((item) => item.employeeId)).size) {
      throw new AppError("Bank batch contains employees outside your assigned organization scope", 403);
    }
    const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = [["Employee Code", "Employee Name", "Account Name", "Account Number", "IFSC", "Amount"], ...batch.items.map((item) => [item.employee.employeeCode, item.employee.name, item.accountName, decryptPlatformSecret(item.accountNumberEncrypted), item.ifsc, item.amount.toString()])];
    const content = rows.map((row) => row.map(escape).join(",")).join("\n");
    const fileChecksum = checksum(content);
    await prisma.bankPaymentBatch.update({ where: { id: batchId }, data: { status: "GENERATED", generatedAt: new Date(), fileChecksum } });
    return { content, filename: `${batch.reference.replace(/[^A-Za-z0-9_-]/g, "_")}.csv`, fileChecksum };
  }

  static async report(kind: string, from: Date, to: Date, actor: any) {
    if (!new Set(["FORM16", "FORM24Q", "CHALLAN", "STATUTORY_BONUS"]).has(kind)) throw new AppError("Unsupported compliance report", 400);
    const readiness = await this.readiness(to);
    if (!readiness.enabled) throw new AppError("Statutory compliance is disabled until reviewed rules are activated", 409);
    const payrolls = await readPrisma.payroll.findMany({ where: { periodEnd: { gte: from, lte: to }, status: { notIn: [PayrollStatus.CANCELLED, PayrollStatus.REVERSED] }, employee: this.employeeWhere(actor) }, include: { employee: { select: { employeeCode: true, name: true, statutoryProfile: true } }, statutoryLines: true }, orderBy: [{ periodEnd: "asc" }, { employee: { employeeCode: "asc" } }] });
    return {
      kind,
      from,
      to,
      filingStatus: readiness.legallyReviewed
        ? "VALIDATED_DATASET"
        : "REVIEW_REQUIRED",
      warning: readiness.warning,
      payrolls,
    };
  }

  static async createArtifact(kind: string, input: { from: Date; to: Date; schemaVersion: string }, actorId: string, actor: any) {
    const report = await this.report(kind, input.from, input.to, actor);
    const settings = await SettingsService.getSystemSettingCached();
    const errors: string[] = [];
    const warnings: string[] = [];
    if (!settings.companyLegalName) errors.push("Company legal name is required");
    if (!settings.taxIdentificationNumber) errors.push("Company tax identification/TAN is required");
    if (!settings.addressLine1 || !settings.state || !settings.postalCode) {
      errors.push("Complete company filing address is required");
    }
    if (!report.payrolls.length) errors.push("No payroll records exist for the selected filing period");
    const missingPan = report.payrolls.filter((payroll) =>
      ["FORM16", "FORM24Q"].includes(kind) &&
      payroll.statutoryLines.some((line) => line.ruleType === "TDS") &&
      !payroll.employee.statutoryProfile?.pan,
    );
    if (missingPan.length) {
      errors.push(`${missingPan.length} TDS payroll record(s) have no employee PAN`);
    }
    const lineTypes = new Set(report.payrolls.flatMap((payroll) => payroll.statutoryLines.map((line) => line.ruleType)));
    if (kind === "FORM24Q" && !lineTypes.has("TDS")) errors.push("Form 24Q requires TDS payroll lines");
    if (kind === "CHALLAN" && lineTypes.size === 0) errors.push("Challan dataset has no statutory liability lines");
    if (kind === "STATUTORY_BONUS" && !lineTypes.has("STATUTORY_BONUS")) warnings.push("No statutory bonus line exists in this period");
    warnings.push("Confirm the government utility/schema version again immediately before submission.");
    const payload = {
      manifest: {
        kind,
        schemaVersion: input.schemaVersion,
        periodStart: input.from,
        periodEnd: input.to,
        generatedAt: new Date(),
        company: {
          legalName: settings.companyLegalName,
          registrationNumber: settings.registrationNumber,
          taxIdentificationNumber: settings.taxIdentificationNumber,
          address: [settings.addressLine1, settings.addressLine2, settings.city, settings.state, settings.postalCode, settings.country].filter(Boolean).join(", "),
        },
      },
      payrolls: report.payrolls,
    };
    const serialized = JSON.parse(JSON.stringify(payload));
    const artifactChecksum = checksum(serialized);
    return prisma.complianceArtifact.create({
      data: {
        kind,
        periodStart: input.from,
        periodEnd: input.to,
        schemaVersion: input.schemaVersion,
        status: errors.length ? "GENERATED" : "VALIDATED",
        payload: serialized,
        validationSummary: {
          errors,
          warnings,
          payrollCount: report.payrolls.length,
          employeeCount: new Set(report.payrolls.map((payroll) => payroll.employeeId)).size,
          statutoryLineTypes: [...lineTypes],
        },
        checksum: artifactChecksum,
        generatedByUserId: actorId,
      },
    });
  }

  private static artifactEmployeeIds(artifact: any) {
    const payrolls = Array.isArray(artifact?.payload?.payrolls) ? artifact.payload.payrolls : [];
    return [...new Set(payrolls.map((payroll: any) => String(payroll.employeeId || "")).filter(Boolean))] as string[];
  }

  private static async assertArtifactScope(artifact: any, actor: any) {
    const employeeIds = this.artifactEmployeeIds(artifact);
    if (!employeeIds.length) return;
    const visible = await readPrisma.employee.count({
      where: { AND: [this.employeeWhere(actor), { id: { in: employeeIds } }] },
    });
    if (visible !== employeeIds.length) throw new AppError("Compliance artifact contains employees outside your assigned organization scope", 403);
  }

  static async listArtifacts(actor: any) {
    const artifacts = await readPrisma.complianceArtifact.findMany({ orderBy: { generatedAt: "desc" }, take: 1000 });
    const visible = [];
    for (const artifact of artifacts) {
      try {
        await this.assertArtifactScope(artifact, actor);
        visible.push({ ...artifact, payload: undefined });
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 403) throw error;
      }
    }
    return visible;
  }

  static async artifactFile(id: string, actor: any) {
    const artifact = await readPrisma.complianceArtifact.findUnique({ where: { id } });
    if (!artifact) throw new AppError("Compliance artifact not found", 404);
    await this.assertArtifactScope(artifact, actor);
    const content = JSON.stringify({
      id: artifact.id,
      kind: artifact.kind,
      schemaVersion: artifact.schemaVersion,
      status: artifact.status,
      checksum: artifact.checksum,
      validation: artifact.validationSummary,
      data: artifact.payload,
    }, null, 2);
    const filename = `${artifact.kind}_${dateKey(artifact.periodStart)}_${dateKey(artifact.periodEnd)}_${artifact.schemaVersion}.json`.replace(/[^A-Za-z0-9_.-]/g, "_");
    return { content, filename };
  }

  static async reviewArtifact(id: string, status: "APPROVED" | "REJECTED", actorId: string, actor: any) {
    const artifact = await readPrisma.complianceArtifact.findUnique({ where: { id } });
    if (!artifact) throw new AppError("Compliance artifact not found", 404);
    await this.assertArtifactScope(artifact, actor);
    if (artifact.generatedByUserId === actorId) throw new AppError("Maker-checker control requires a different reviewer", 409);
    if (status === "APPROVED" && artifact.status !== "VALIDATED") {
      throw new AppError("Only a fully validated artifact can be approved", 409);
    }
    if (!["GENERATED", "VALIDATED"].includes(artifact.status)) throw new AppError("Compliance artifact is already reviewed", 409);
    return prisma.complianceArtifact.update({
      where: { id },
      data: { status, approvedByUserId: actorId, approvedAt: new Date() },
    });
  }

  static async markArtifactFiled(id: string, filingReference: string, filedAt: Date | undefined, actor: any) {
    const artifact = await readPrisma.complianceArtifact.findUnique({ where: { id } });
    if (!artifact) throw new AppError("Compliance artifact not found", 404);
    await this.assertArtifactScope(artifact, actor);
    if (artifact.status !== "APPROVED") throw new AppError("Approve the artifact before recording a filing reference", 409);
    return prisma.complianceArtifact.update({
      where: { id },
      data: { status: "FILED", filingReference, filedAt: filedAt || new Date() },
    });
  }
}
