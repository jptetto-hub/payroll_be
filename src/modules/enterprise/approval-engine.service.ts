import { ApprovalStatus, Prisma, Role } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";
import { AppError } from "../../shared/utils/app-error";
import { resolveEmployeeScope } from "../../shared/utils/employee-scope.util";
import { PermissionService } from "../permissions/permission.service";
import { SettingsService } from "../settings/settings.service";

type Actor = {
  id: string;
  employeeId?: string;
  appUserId?: string | null;
  role: Role;
  accessScopes?: Array<any>;
};

type ApprovalContext = {
  amount?: number | null;
  branchId?: string | null;
  departmentId?: string | null;
  locationId?: string | null;
  salaryType?: string | null;
  category?: string | null;
  requesterRole?: string | null;
  [key: string]: unknown;
};

const actorId = (actor: Actor) => actor.appUserId || actor.id;
const addHours = (date: Date, hours?: number | null) =>
  hours ? new Date(date.getTime() + hours * 60 * 60 * 1000) : null;

const includesOrEmpty = (values: unknown, actual: unknown) =>
  !Array.isArray(values) || values.length === 0 || values.includes(actual);

const conditionsMatch = (conditions: any, context: ApprovalContext) => {
  const amount = Number(context.amount ?? 0);
  if (conditions.amountMin != null && amount < Number(conditions.amountMin)) return false;
  if (conditions.amountMax != null && amount > Number(conditions.amountMax)) return false;
  if (!includesOrEmpty(conditions.branchIds, context.branchId)) return false;
  if (!includesOrEmpty(conditions.departmentIds, context.departmentId)) return false;
  if (!includesOrEmpty(conditions.locationIds, context.locationId)) return false;
  if (!includesOrEmpty(conditions.salaryTypes, context.salaryType)) return false;
  if (!includesOrEmpty(conditions.categories, context.category)) return false;
  if (!includesOrEmpty(conditions.requesterRoles, context.requesterRole)) return false;
  return true;
};

export class ApprovalEngineService {
  static listWorkflows() {
    return readPrisma.approvalWorkflow.findMany({
      include: { levels: { orderBy: { levelNumber: "asc" } } },
      orderBy: [{ entityType: "asc" }, { priority: "asc" }, { name: "asc" }],
    });
  }

  static async createWorkflow(data: any) {
    const validPermissions = new Set(await PermissionService.getAllPermissionKeys());
    for (const level of data.levels) {
      if (!validPermissions.has(level.requiredPermission)) {
        throw new AppError(`Unknown approval permission: ${level.requiredPermission}`, 400);
      }
      if (level.escalationPermission && !validPermissions.has(level.escalationPermission)) {
        throw new AppError(`Unknown escalation permission: ${level.escalationPermission}`, 400);
      }
    }
    return prisma.approvalWorkflow.create({
      data: {
        code: data.code.toUpperCase(),
        name: data.name,
        entityType: data.entityType,
        priority: data.priority,
        conditions: data.conditions,
        isActive: data.isActive,
        levels: { create: data.levels },
      },
      include: { levels: { orderBy: { levelNumber: "asc" } } },
    });
  }

  static async setWorkflowActive(id: string, isActive: boolean) {
    const existing = await readPrisma.approvalWorkflow.findUnique({ where: { id } });
    if (!existing) throw new AppError("Approval workflow not found", 404);
    return prisma.approvalWorkflow.update({ where: { id }, data: { isActive } });
  }

  static async submit(input: {
    entityType: string;
    entityId: string;
    employeeId?: string | null;
    requester: Actor;
    amount?: number | null;
    context?: ApprovalContext;
  }) {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings.advancedApprovalsEnabled) return null;
    const context: ApprovalContext = {
      ...(input.context || {}),
      amount: input.amount ?? input.context?.amount ?? null,
      requesterRole: input.requester.role,
    };
    const workflows = await readPrisma.approvalWorkflow.findMany({
      where: { entityType: input.entityType, isActive: true },
      include: { levels: { orderBy: { levelNumber: "asc" } } },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    });
    const workflow = workflows.find((candidate) => conditionsMatch(candidate.conditions, context));
    if (!workflow) return null;
    if (!workflow.levels.length) throw new AppError("Approval workflow has no approval levels", 409);
    const pending = await readPrisma.enterpriseApprovalRequest.findFirst({
      where: { entityType: input.entityType, entityId: input.entityId, status: ApprovalStatus.PENDING },
      select: { id: true },
    });
    if (pending) throw new AppError("An approval request is already pending for this record", 409);
    const now = new Date();
    const firstLevel = workflow.levels[0];
    return prisma.enterpriseApprovalRequest.create({
      data: {
        workflowId: workflow.id,
        currentLevelId: firstLevel.id,
        entityType: input.entityType,
        entityId: input.entityId,
        employeeId: input.employeeId || null,
        requesterUserId: actorId(input.requester),
        amount: input.amount == null ? null : input.amount,
        context: context as Prisma.InputJsonValue,
        currentLevel: firstLevel.levelNumber,
        dueAt: addHours(now, firstLevel.slaHours),
      },
      include: {
        workflow: true,
        currentLevelRecord: true,
      },
    });
  }

  static async assertNoPendingRequest(entityType: string, entityId: string) {
    const pending = await readPrisma.enterpriseApprovalRequest.findFirst({
      where: { entityType, entityId, status: ApprovalStatus.PENDING },
      select: { id: true },
    });
    if (pending) {
      throw new AppError("This record is controlled by the multi-level approval inbox", 409);
    }
  }

  private static async allowedEmployeeIds(actor: Actor) {
    if (actor.role === Role.ADMIN || actor.role === Role.SUPER_ADMIN) return null;
    const rows = await readPrisma.employee.findMany({
      where: resolveEmployeeScope({ authUser: actor as any }).employeeWhere,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  static async listInbox(actor: Actor, ownOnly = false, status?: string) {
    const id = actorId(actor);
    const allowedIds = await this.allowedEmployeeIds(actor);
    const where: Prisma.EnterpriseApprovalRequestWhereInput = {
      ...(status && { status: status as ApprovalStatus }),
      ...(ownOnly
        ? { requesterUserId: id }
        : allowedIds
          ? { OR: [{ employeeId: null }, { employeeId: { in: allowedIds } }] }
          : {}),
    };
    return readPrisma.enterpriseApprovalRequest.findMany({
      where,
      include: {
        workflow: true,
        currentLevelRecord: true,
        decisions: { orderBy: { createdAt: "asc" } },
      },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { submittedAt: "desc" }],
      take: 1000,
    });
  }

  private static async assertRequestScope(request: { employeeId: string | null }, actor: Actor) {
    if (!request.employeeId) return;
    const visible = await readPrisma.employee.findFirst({
      where: resolveEmployeeScope({ authUser: actor as any, employeeId: request.employeeId }).employeeWhere,
      select: { id: true },
    });
    if (!visible) throw new AppError("Approval request is outside your assigned organization scope", 403);
  }

  static async decide(requestId: string, decision: "APPROVED" | "REJECTED", comment: string | null | undefined, actor: Actor) {
    const request = await readPrisma.enterpriseApprovalRequest.findUnique({
      where: { id: requestId },
      include: {
        workflow: { include: { levels: { orderBy: { levelNumber: "asc" } } } },
        currentLevelRecord: true,
      },
    });
    if (!request) throw new AppError("Approval request not found", 404);
    await this.assertRequestScope(request, actor);
    if (request.status !== ApprovalStatus.PENDING || !request.currentLevelRecord) {
      throw new AppError("Approval request is already complete", 409);
    }
    const reviewerId = actorId(actor);
    const level = request.currentLevelRecord;
    if (!level.allowSelfApproval && reviewerId === request.requesterUserId) {
      throw new AppError("This approval level does not allow self-approval", 403);
    }
    const permitted = await PermissionService.hasActionPermission({
      appUserId: actor.appUserId,
      legacyRole: actor.role,
      permission: level.requiredPermission,
    });
    if (!permitted) {
      throw new AppError(`This level requires ${level.requiredPermission} permission`, 403);
    }

    return prisma.$transaction(async (tx) => {
      const locked = await tx.enterpriseApprovalRequest.findUnique({
        where: { id: requestId },
        include: { currentLevelRecord: true },
      });
      if (!locked || locked.status !== ApprovalStatus.PENDING || locked.currentLevelId !== level.id) {
        throw new AppError("Approval level changed. Refresh the inbox and try again.", 409);
      }
      try {
        await tx.enterpriseApprovalDecision.create({
          data: {
            requestId,
            levelId: level.id,
            actorUserId: reviewerId,
            decision,
            comment: comment || null,
          },
        });
      } catch (error: any) {
        if (error?.code === "P2002") throw new AppError("You already decided this approval level", 409);
        throw error;
      }

      if (decision === "REJECTED") {
        await tx.enterpriseApprovalRequest.update({
          where: { id: requestId },
          data: { status: ApprovalStatus.REJECTED, decidedAt: new Date(), dueAt: null },
        });
        await this.applyEntityDecision(tx, request.entityType, request.entityId, "REJECTED", reviewerId, comment);
      } else {
        const approvals = await tx.enterpriseApprovalDecision.count({
          where: { requestId, levelId: level.id, decision: ApprovalStatus.APPROVED },
        });
        if (approvals >= level.minimumApprovals) {
          const nextLevel = request.workflow.levels.find((item) => item.levelNumber === level.levelNumber + 1);
          if (nextLevel) {
            await tx.enterpriseApprovalRequest.update({
              where: { id: requestId },
              data: {
                currentLevel: nextLevel.levelNumber,
                currentLevelId: nextLevel.id,
                dueAt: addHours(new Date(), nextLevel.slaHours),
              },
            });
          } else {
            await tx.enterpriseApprovalRequest.update({
              where: { id: requestId },
              data: { status: ApprovalStatus.APPROVED, decidedAt: new Date(), dueAt: null },
            });
            await this.applyEntityDecision(tx, request.entityType, request.entityId, "APPROVED", reviewerId, comment);
          }
        }
      }
      return tx.enterpriseApprovalRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: { workflow: true, currentLevelRecord: true, decisions: { orderBy: { createdAt: "asc" } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private static async applyEntityDecision(tx: any, entityType: string, entityId: string, status: "APPROVED" | "REJECTED", reviewerId: string, note?: string | null) {
    const reviewed = { status, reviewedByUserId: reviewerId, reviewedAt: new Date(), reviewerNote: note || null };
    if (entityType === "TAX_DECLARATION") {
      await tx.taxDeclaration.update({ where: { id: entityId }, data: reviewed });
    } else if (entityType === "BENEFIT_ELECTION") {
      const election = await tx.employeeBenefitElection.findUniqueOrThrow({ where: { id: entityId } });
      await tx.employeeBenefitElection.update({
        where: { id: entityId },
        data: { ...reviewed, ...(status === "APPROVED" && { approvedAmount: election.electedAmount }) },
      });
    } else if (entityType === "CONTRACTOR_PAYMENT") {
      await tx.contractorPayment.update({ where: { id: entityId }, data: reviewed });
    } else if (entityType === "PAY_ADJUSTMENT") {
      await tx.payAdjustment.update({
        where: { id: entityId },
        data: { status, reviewedBy: reviewerId, reviewedAt: new Date() },
      });
    } else if (entityType === "FULL_AND_FINAL") {
      await tx.fullAndFinalSettlement.update({
        where: { id: entityId },
        data: { status, approvedBy: reviewerId, approvedAt: new Date() },
      });
    } else if (entityType === "BANK_PAYMENT_BATCH") {
      await tx.bankPaymentBatch.update({
        where: { id: entityId },
        data: { status: status === "APPROVED" ? "GENERATED" : "CANCELLED" },
      });
    }
  }
}

