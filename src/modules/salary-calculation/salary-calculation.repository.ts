import { prisma } from "../../config/prisma";
import { AccessScopeType, PayrollStatus, Role } from "@prisma/client";
import { resolveEmployeeScope } from "../../shared/utils/employee-scope.util";

export class SalaryCalculationRepository {
  static findEmployee(
    employeeId: string,
    authUser?: {
      id: string;
      role: Role;
      accessScopes?: Array<{ scopeType: AccessScopeType; scopeId: string }>;
    },
  ) {
    const employeeWhere = authUser
      ? resolveEmployeeScope({ authUser, employeeId }).employeeWhere
      : { id: employeeId };
    return prisma.employee.findFirst({
      where: employeeWhere,
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        status: true,
        salaryType: true,
        advanceDeductionMode: true,
        salaryStructureId: true,
        salaryStructure: {
          select: {
            id: true,
            code: true,
            name: true,
            components: {
              orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
              select: {
                id: true,
                parentId: true,
                code: true,
                name: true,
                componentType: true,
                calculationType: true,
                value: true,
                displayOrder: true,
                isTaxable: true,
                affectsGross: true,
                affectsNet: true,
              },
            },
          },
        },
        joiningDate: true,
        locationId: true,
        exitDate: true,
      },
    });
  }

  static findEmployeesForPreviewScope(params: {
    employeeIds?: string[];
    authUser?: {
      id: string;
      role: Role;
      accessScopes?: Array<{ scopeType: AccessScopeType; scopeId: string }>;
    };
  }) {
    const employeeIds = params.employeeIds ?? [];
    const authUser = params.authUser;

    const employeeScope = authUser
      ? resolveEmployeeScope({ authUser }).employeeWhere
      : {};

    return prisma.employee.findMany({
      where: {
        AND: [
          { status: "ACTIVE" },
          employeeScope,
          ...(employeeIds.length > 0 ? [{ id: { in: employeeIds } }] : []),
        ],
      },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        status: true,
        salaryType: true,
        advanceDeductionMode: true,
        salaryStructureId: true,
        salaryStructure: {
          select: {
            id: true,
            code: true,
            name: true,
            components: {
              orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
              select: {
                id: true,
                parentId: true,
                code: true,
                name: true,
                componentType: true,
                calculationType: true,
                value: true,
                displayOrder: true,
                isTaxable: true,
                affectsGross: true,
                affectsNet: true,
              },
            },
          },
        },
        joiningDate: true,
        locationId: true,
        exitDate: true,
      },
      orderBy: {
        employeeCode: "asc",
      },
    });
  }

  static getSalaryHistories(employeeId: string, periodEnd: Date) {
    return prisma.salaryHistory.findMany({
      where: {
        employeeId,
        effectiveFrom: {
          lte: periodEnd,
        },
      },
      select: {
        id: true,
        employeeId: true,
        salaryAmount: true,
        effectiveFrom: true,
      },
      orderBy: {
        effectiveFrom: "asc",
      },
    });
  }

  static getAttendance(employeeId: string, periodStart: Date, periodEnd: Date) {
    return prisma.attendance.findMany({
      where: {
        employeeId,
        date: {
          gte: periodStart,
          lte: periodEnd,
        },
      },
      select: {
        id: true,
        employeeId: true,
        date: true,
        status: true,
        otHours: true,
        otStartTime: true,
        otEndTime: true,
        otManualOverride: true,
        otOverrideReason: true,
        otBreakdown: true,
        lateMinutes: true,
        lateDeductionMode: true,
        lateAllocationMode: true,
        lateDeductionTotal: true,
        lateDeductionFromSalary: true,
        lateDeductionFromAdvance: true,
        lateDeductionMeta: true,
      },
      orderBy: {
        date: "asc",
      },
    });
  }

  static getApprovedLeaves(employeeId: string, periodStart: Date, periodEnd: Date) {
    return prisma.leaveRequest.findMany({
      where: {
        employeeId,
        status: "APPROVED",
        fromDate: { lte: periodEnd },
        toDate: { gte: periodStart },
      },
      select: {
        id: true,
        fromDate: true,
        toDate: true,
        days: true,
        paidDays: true,
        lopDays: true,
        leaveType: { select: { code: true, name: true, paid: true } },
      },
      orderBy: { fromDate: "asc" },
    });
  }

  static async getWorkCalendar(
    employeeId: string,
    locationId: string | null,
    periodStart: Date,
    periodEnd: Date,
  ) {
    const [holidays, assignments] = await Promise.all([
      prisma.holiday.findMany({
        where: {
          isActive: true,
          optional: false,
          date: { gte: periodStart, lte: periodEnd },
          OR: [{ locationId: null }, ...(locationId ? [{ locationId }] : [])],
        },
        select: { date: true },
      }),
      prisma.shiftAssignment.findMany({
        where: {
          employeeId,
          effectiveFrom: { lte: periodEnd },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
          shift: { isActive: true },
        },
        include: { shift: true },
        orderBy: { effectiveFrom: "desc" },
      }),
    ]);
    return { holidays, assignments };
  }

  static findActivePayrollSnapshot(
    employeeId: string,
    periodStart: Date,
    periodEnd: Date,
  ) {
    return prisma.payroll.findFirst({
      where: {
        employeeId,
        periodStart,
        periodEnd,
        status: {
          in: [PayrollStatus.GENERATED, PayrollStatus.PAID],
        },
      },
      orderBy: {
        version: "desc",
      },
    });
  }

  static getAdvances(employeeId: string, periodStart: Date, periodEnd: Date) {
    return prisma.advancePayment.findMany({
      where: {
        employeeId,
        cycleStartDate: periodStart,
        cycleEndDate: periodEnd,
        isSettled: false,
      },
      select: {
        id: true,
        employeeId: true,
        amount: true,
        remainingAmount: true,
        settledAmount: true,
        carryForwardAmount: true,
        settlementStatus: true,
        isSettled: true,
        payCycleType: true,
        cycleStartDate: true,
        cycleEndDate: true,
        date: true,
        lockedByPayrollId: true,
      },
      orderBy: {
        date: "asc",
      },
    });
  }

  static getOutstandingAdvances(employeeId: string, periodEnd: Date) {
    return prisma.advancePayment.findMany({
      where: {
        employeeId,
        date: {
          lte: periodEnd,
        },
        isSettled: false,
        remainingAmount: {
          gt: 0,
        },
      },
      select: {
        id: true,
        employeeId: true,
        amount: true,
        remainingAmount: true,
        settledAmount: true,
        carryForwardAmount: true,
        settlementStatus: true,
        isSettled: true,
        payCycleType: true,
        cycleStartDate: true,
        cycleEndDate: true,
        date: true,
        lockedByPayrollId: true,
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });
  }

  static getUnlockedManualDeductionsBefore(
    employeeId: string,
    periodStart: Date,
  ) {
    return prisma.advanceManualDeduction.findMany({
      where: {
        employeeId,
        periodEnd: {
          lt: periodStart,
        },
        lockedByPayrollId: null,
      },
      orderBy: [{ periodStart: "asc" }, { createdAt: "asc" }],
    });
  }

  static getManualDeduction(
    employeeId: string,
    periodStart: Date,
    periodEnd: Date,
  ) {
    return prisma.advanceManualDeduction.findUnique({
      where: {
        employeeId_periodStart_periodEnd: {
          employeeId,
          periodStart,
          periodEnd,
        },
      },
    });
  }

  static getUnprocessedEarlierAdvances(employeeId: string, periodStart: Date) {
    return prisma.advancePayment.findMany({
      where: {
        employeeId,
        cycleEndDate: {
          lt: periodStart,
        },
        isSettled: false,
        remainingAmount: {
          gt: 0,
        },
        lockedByPayrollId: null,
      },
      select: {
        id: true,
        cycleStartDate: true,
        cycleEndDate: true,
        remainingAmount: true,
      },
      orderBy: {
        cycleStartDate: "asc",
      },
    });
  }

  static async getAdvancesWithCancelledPayrollSnapshot(
    employeeId: string,
    periodStart: Date,
    periodEnd: Date,
  ) {
    const [advances, cancelledPayrolls] = await Promise.all([
      this.getAdvances(employeeId, periodStart, periodEnd),
      prisma.payroll.findMany({
        where: {
          employeeId,
          periodStart,
          periodEnd,
          status: PayrollStatus.CANCELLED,
        },
        select: {
          advanceBreakdown: true,
        },
        orderBy: [{ version: "desc" }, { createdAt: "desc" }],
      }),
    ]);
    const includedIds = new Set(advances.map((advance) => advance.id));

    const snapshotAdvancesById = new Map<string, any>();
    for (const payroll of cancelledPayrolls) {
      const payrollSnapshotAdvances =
        ((payroll.advanceBreakdown as any)?.advances as any[]) ?? [];

      for (const advance of payrollSnapshotAdvances) {
        if (advance?.id && !snapshotAdvancesById.has(advance.id)) {
          snapshotAdvancesById.set(advance.id, advance);
        }
      }
    }

    const snapshotAdvances = [...snapshotAdvancesById.values()];
    const missingSnapshotAdvances = snapshotAdvances.filter(
      (advance) => advance?.id && !includedIds.has(advance.id),
    );

    if (missingSnapshotAdvances.length === 0) {
      return advances;
    }

    const snapshotById = new Map(
      missingSnapshotAdvances.map((advance) => [advance.id, advance]),
    );
    const restoredRows = await prisma.advancePayment.findMany({
      where: {
        employeeId,
        id: {
          in: missingSnapshotAdvances.map((advance) => advance.id),
        },
        cycleStartDate: periodStart,
        cycleEndDate: periodEnd,
      },
      orderBy: {
        date: "asc",
      },
    });

    const restoredAdvances = restoredRows
      .filter((advance) => advance.isSettled || Number(advance.remainingAmount) <= 0)
      .map((advance) => {
        const snapshot = snapshotById.get(advance.id) as any;
        const restoredRemainingAmount = Number(
          snapshot?.previousRemainingAmount ??
            snapshot?.deductedAmount ??
            snapshot?.remainingAmount ??
            advance.amount,
        );

        return {
          ...advance,
          remainingAmount: restoredRemainingAmount,
          settledAmount: Number(snapshot?.previousSettledAmount ?? 0),
          carryForwardAmount: Number(snapshot?.previousCarryForwardAmount ?? 0),
          settlementStatus:
            snapshot?.previousSettlementStatus ?? advance.settlementStatus,
          isSettled: snapshot?.previousIsSettled ?? false,
          __restoreBeforeSettlement: true,
          __previousSettledAmount: Number(snapshot?.previousSettledAmount ?? 0),
        };
      });

    return [...advances, ...restoredAdvances].sort(
      (a, b) => a.date.getTime() - b.date.getTime(),
    );
  }
}
