import {
  AdvanceDeductionMode,
  AccessScopeType,
  AttendanceStatus,
  Role,
  SalaryType,
} from "@prisma/client";
import { SalaryCalculationRepository } from "./salary-calculation.repository";
import { PayrollCarryForwardRepository } from "../payroll-carry-forward/payroll-carry-forward.repository";
import { getEffectivePayrollPeriod } from "../../shared/payroll/payrollPeriod.utils";
import { OvertimeService } from "../../services/overtime.service";
import { PerformanceTimer } from "../../utils/performanceTimer";
import { AppError } from "../../shared/utils/app-error";
import { SettingsService } from "../settings/settings.service";
import { CompliancePayrollService } from "../compliance/compliance-payroll.service";
import { isSelfServiceRole } from "../../shared/security/role-policy";

const parseDateOnly = (value: string) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date format. Use YYYY-MM-DD");
  }

  return parsed;
};

const formatDate = (date: Date) => date.toISOString().slice(0, 10);

const addDays = (date: Date | string, days: number) => {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
};

const getAttendanceValue = (status?: AttendanceStatus) => {
  if (status === AttendanceStatus.PRESENT) return 1;
  if (status === AttendanceStatus.HALF_DAY) return 0.5;
  return 0;
};

const isSunday = (date: Date) => date.getUTCDay() === 0;

const roundMoney = (amount: number) => Math.round(amount * 100) / 100;
const roundFinalSalary = (amount: number) => Math.round(amount);

const toNumber = (value: unknown) => Number(value ?? 0);

const buildSalaryStructureSnapshot = (
  structure: any,
  baseSalary: number,
  proratedSalary: number,
) => {
  if (!structure) return null;

  const ratio = baseSalary > 0 ? proratedSalary / baseSalary : 0;
  return {
    id: structure.id,
    code: structure.code,
    name: structure.name,
    components: (structure.components ?? []).map((component: any) => {
      const configuredAmount =
        component.calculationType === "PERCENTAGE_OF_BASE"
          ? roundMoney((baseSalary * Number(component.value)) / 100)
          : roundMoney(Number(component.value));

      return {
        id: component.id,
        parentId: component.parentId,
        code: component.code,
        name: component.name,
        componentType: component.componentType,
        calculationType: component.calculationType,
        configuredValue: Number(component.value),
        configuredAmount,
        proratedAmount: roundMoney(configuredAmount * ratio),
        displayOrder: component.displayOrder,
        isTaxable: component.isTaxable,
        affectsGross: component.affectsGross,
        affectsNet: component.affectsNet,
      };
    }),
  };
};

const getWeeklyCarryInSunday = (params: {
  salaryType: SalaryType;
  periodStart: Date;
  joiningDate: Date;
}) => {
  if (
    params.salaryType !== SalaryType.WEEKLY ||
    params.periodStart.getUTCDay() !== 1
  ) {
    return null;
  }

  const precedingSunday = addDays(params.periodStart, -1);

  return precedingSunday >= params.joiningDate ? precedingSunday : null;
};

const allocateManualAdvanceDeduction = (
  advances: any[],
  requestedAmount: number,
) => {
  let remainingDeduction = roundMoney(requestedAmount);
  const allocatedAdvances = [];

  for (const advance of advances) {
    if (remainingDeduction <= 0) break;

    const remainingAmount = Number(advance.remainingAmount);
    const deductedAmount = roundMoney(
      Math.min(remainingAmount, remainingDeduction),
    );

    if (deductedAmount <= 0) continue;

    allocatedAdvances.push({
      ...advance,
      __deductedAmount: deductedAmount,
      deductedAmount,
    });
    remainingDeduction = roundMoney(remainingDeduction - deductedAmount);
  }

  return allocatedAdvances;
};

const applyUnlockedManualDeductions = (
  advances: any[],
  manualDeductions: Array<{ amount: unknown }>,
) => {
  const adjustedAdvances = advances.map((advance) => ({
    ...advance,
    remainingAmount: roundMoney(Number(advance.remainingAmount ?? 0)),
    settledAmount: roundMoney(Number(advance.settledAmount ?? 0)),
  }));

  for (const manualDeduction of manualDeductions) {
    let remainingDeduction = roundMoney(Number(manualDeduction.amount ?? 0));

    for (const advance of adjustedAdvances) {
      if (remainingDeduction <= 0) break;

      const available = roundMoney(Number(advance.remainingAmount ?? 0));
      const appliedAmount = roundMoney(Math.min(available, remainingDeduction));

      if (appliedAmount <= 0) continue;

      advance.remainingAmount = roundMoney(available - appliedAmount);
      advance.settledAmount = roundMoney(
        Number(advance.settledAmount ?? 0) + appliedAmount,
      );
      advance.isSettled = advance.remainingAmount <= 0;
      remainingDeduction = roundMoney(remainingDeduction - appliedAmount);
    }
  }

  return adjustedAdvances.filter(
    (advance) => Number(advance.remainingAmount) > 0,
  );
};

type SalaryPreviewEmployee = {
  id: string;
  employeeCode: string;
  name: string;
  role: Role;
  status: string;
  salaryType: SalaryType;
  advanceDeductionMode?: AdvanceDeductionMode;
  salaryStructureId?: string | null;
  salaryStructure?: any;
  joiningDate: Date;
  locationId?: string | null;
  exitDate?: Date | null;
};

type SalaryPreviewOptions = {
  employee?: SalaryPreviewEmployee;
  authUser?: {
    id: string;
    role: Role;
    accessScopes?: Array<{ scopeType: AccessScopeType; scopeId: string }>;
  };
  skipActivePayrollSnapshot?: boolean;
  manualDeductionAmountOverride?: number;
  recalculationPayrollSnapshot?: {
    id?: string;
    advanceBreakdown?: unknown;
  };
};

export type LateDeductionCalculationMode = "DAILY" | "WEEKLY_BULK";
export type LateDeductionAllocationMode =
  | "SALARY_ONLY"
  | "ADVANCE_ONLY"
  | "SPLIT_BETWEEN_SALARY_AND_ADVANCE";

export type LateDeductionAllocationInput = {
  calculationMode?: LateDeductionCalculationMode;
  allocationMode?: LateDeductionAllocationMode;
  rows?: Array<{
    employeeId: string;
    salaryDeductionAmount?: number;
    advanceDeductionAmount?: number;
    lateMinutes?: number;
    lateDate?: string;
  }>;
};

const normalizeLateAllocationMode = (
  value?: string,
): LateDeductionAllocationMode =>
  value === "ADVANCE_ONLY" ||
  value === "SPLIT_BETWEEN_SALARY_AND_ADVANCE" ||
  value === "SALARY_ONLY"
    ? value
    : "SALARY_ONLY";

const normalizeLateCalculationMode = (
  value?: string,
): LateDeductionCalculationMode =>
  value === "WEEKLY_BULK" ? "WEEKLY_BULK" : "DAILY";

const getLateAllocationRow = (
  input: LateDeductionAllocationInput | undefined,
  employeeId: string,
) => input?.rows?.find((row) => row.employeeId === employeeId);

const buildLateDeductionAllocation = (params: {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  salaryType: SalaryType;
  lateMinutes: number;
  lateDeductionTotal: number;
  pendingAdvanceBalance: number;
  input?: LateDeductionAllocationInput;
}) => {
  const calculationMode = normalizeLateCalculationMode(
    params.input?.calculationMode,
  );
  const allocationMode = normalizeLateAllocationMode(
    params.input?.allocationMode,
  );
  const requestedRow = getLateAllocationRow(params.input, params.employeeId);
  const total = roundMoney(params.lateDeductionTotal);
  const pendingAdvanceBalance = roundMoney(params.pendingAdvanceBalance);
  const warnings: string[] = [];

  let requestedSalaryAmount = total;
  let requestedAdvanceAmount = 0;

  if (allocationMode === "ADVANCE_ONLY") {
    requestedSalaryAmount = 0;
    requestedAdvanceAmount = total;
  } else if (allocationMode === "SPLIT_BETWEEN_SALARY_AND_ADVANCE") {
    requestedSalaryAmount = roundMoney(
      Number(requestedRow?.salaryDeductionAmount ?? total),
    );
    requestedAdvanceAmount = roundMoney(
      Number(requestedRow?.advanceDeductionAmount ?? 0),
    );
  }

  if (requestedSalaryAmount < 0 || requestedAdvanceAmount < 0) {
    warnings.push("Late deduction split cannot contain negative amounts.");
    requestedSalaryAmount = Math.max(requestedSalaryAmount, 0);
    requestedAdvanceAmount = Math.max(requestedAdvanceAmount, 0);
  }

  if (allocationMode === "SALARY_ONLY") {
    requestedSalaryAmount = total;
    requestedAdvanceAmount = 0;
  }

  let advanceDeductionAmount = roundMoney(
    Math.min(requestedAdvanceAmount, pendingAdvanceBalance, total),
  );
  let salaryDeductionAmount = roundMoney(
    Math.min(requestedSalaryAmount, total - advanceDeductionAmount),
  );

  const requestedTotal = roundMoney(requestedSalaryAmount + requestedAdvanceAmount);
  if (
    allocationMode === "SPLIT_BETWEEN_SALARY_AND_ADVANCE" &&
    requestedTotal !== total
  ) {
    warnings.push(
      `Split amounts must equal late deduction total ${total}. Difference moved to salary deduction.`,
    );
  }

  if (requestedAdvanceAmount > pendingAdvanceBalance) {
    const overflow = roundMoney(requestedAdvanceAmount - pendingAdvanceBalance);
    warnings.push(
      `Only ${pendingAdvanceBalance} advance balance is available. ${overflow} must be deducted from salary or change to salary-only.`,
    );
  }

  if (allocationMode === "ADVANCE_ONLY" && pendingAdvanceBalance <= 0 && total > 0) {
    warnings.push(
      "No advance balance is available. Late deduction was moved to salary.",
    );
  }

  const overflowMovedToSalary = roundMoney(total - advanceDeductionAmount - salaryDeductionAmount);
  salaryDeductionAmount = roundMoney(salaryDeductionAmount + overflowMovedToSalary);

  return {
    employeeId: params.employeeId,
    employeeCode: params.employeeCode,
    employeeName: params.employeeName,
    salaryType: params.salaryType,
    calculationMode,
    allocationMode,
    lateMinutes: params.lateMinutes,
    lateDeductionTotal: total,
    pendingAdvanceBalance,
    salaryDeductionAmount,
    advanceDeductionAmount,
    remainingAdvanceBalance: roundMoney(
      Math.max(pendingAdvanceBalance - advanceDeductionAmount, 0),
    ),
    overflowMovedToSalary: roundMoney(
      Math.max(total - advanceDeductionAmount - requestedSalaryAmount, 0),
    ),
    warnings,
    status: warnings.length ? "WARNING" : "OK",
  };
};

const buildPreviewFromPayrollSnapshot = (
  payroll: any,
  employee: {
    id: string;
    employeeCode: string;
    name: string;
    salaryType: SalaryType;
    joiningDate: Date;
  },
  periodStart: Date,
  periodEnd: Date,
  effectivePeriodStart: Date,
  effectivePeriodEnd: Date,
  joinedDuringCycle: boolean,
  exitedDuringCycle = false,
) => {
  const attendanceBreakdown = (payroll.attendanceBreakdown as any) ?? {};
  const advanceBreakdown = (payroll.advanceBreakdown as any) ?? {};
  const overtimeBreakdown = (payroll.overtimeBreakdown as any) ?? {};
  const salaryBreakdown = ((payroll.salaryBreakdown as any[]) ?? []).map(
    (item) => ({
      ...item,
      salaryAmount: toNumber(item.salaryAmount),
      workingDays: toNumber(item.workingDays),
      presentDays: toNumber(item.presentDays),
      halfDays: toNumber(item.halfDays),
      absentDays: toNumber(item.absentDays),
      missingDays: toNumber(item.missingDays),
      attendedDays: toNumber(item.attendedDays),
      paidLeaveDays: toNumber(item.paidLeaveDays),
      lopDays: toNumber(item.lopDays),
      perDaySalary: toNumber(item.perDaySalary),
      standardSalary: toNumber(item.standardSalary),
      otHours: toNumber(item.otHours),
      otHourlyRate: toNumber(item.otHourlyRate),
      otEarnings: toNumber(item.otEarnings),
      lateMinutes: toNumber(item.lateMinutes),
      lateDeduction: toNumber(item.lateDeduction),
      grossSalary: toNumber(item.grossSalary),
    }),
  );

  const otTotalHours = toNumber(payroll.otTotalHours);
  const otHourlyRate = toNumber(payroll.otHourlyRate);
  const otEarnings = toNumber(payroll.otEarnings);
  const lateMinutes = toNumber(payroll.lateMinutes);
  const lateDeduction = toNumber(payroll.lateDeduction);
  const lateDeductionAllocation = advanceBreakdown.lateDeductionAllocation ?? {};
  const lateDeductionFromSalary = toNumber(
    lateDeductionAllocation.salaryDeductionAmount ?? lateDeduction,
  );
  const lateDeductionFromAdvance = toNumber(
    lateDeductionAllocation.advanceDeductionAmount,
  );
  const advanceDeduction = toNumber(payroll.advanceDeduction);
  const carryForwardApplied = toNumber(payroll.carryForwardApplied);
  const totalDeduction = toNumber(payroll.totalDeduction);
  const rawFinalSalary = toNumber(payroll.rawFinalSalary);
  const finalSalary = toNumber(payroll.finalSalary);
  const carryForwardDeduction = toNumber(payroll.carryForwardDeduction);

  return {
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      name: employee.name,
      salaryType: employee.salaryType,
    },
    period: {
      periodStart: formatDate(periodStart),
      periodEnd: formatDate(periodEnd),
      effectivePeriodStart: formatDate(effectivePeriodStart),
      effectivePeriodEnd: formatDate(effectivePeriodEnd),
      joinedDuringCycle,
      exitedDuringCycle,
    },
    attendanceSummary: {
      workingDays: toNumber(attendanceBreakdown.workingDays ?? payroll.workingDays),
      presentDays: toNumber(attendanceBreakdown.presentDays ?? payroll.presentDays),
      halfDays: toNumber(attendanceBreakdown.halfDays ?? payroll.halfDays),
      absentDays: toNumber(attendanceBreakdown.absentDays ?? payroll.absentDays),
      missingDays: toNumber(attendanceBreakdown.missingDays),
      attendedDays: toNumber(
        attendanceBreakdown.attendedDays ??
          toNumber(payroll.presentDays) + toNumber(payroll.halfDays) * 0.5,
      ),
      paidLeaveDays: toNumber(attendanceBreakdown.paidLeaveDays),
      lopDays: toNumber(attendanceBreakdown.lopDays),
      leaveAllocations: attendanceBreakdown.leaveAllocations ?? [],
      otTotalHours,
      otEarnings,
      lateMinutes,
      lateDeduction,
      effectivePeriodStart: attendanceBreakdown.effectivePeriodStart ??
        formatDate(effectivePeriodStart),
      effectivePeriodEnd: attendanceBreakdown.effectivePeriodEnd ??
        formatDate(effectivePeriodEnd),
      joinedDuringCycle,
      exitedDuringCycle,
    },
    salaryBreakdown,
    advanceSummary: {
      advances: advanceBreakdown.advances ?? [],
      advanceDeduction,
      advanceDeductionMode:
        advanceBreakdown.advanceDeductionMode ?? AdvanceDeductionMode.AUTO,
      manualDeductionId: advanceBreakdown.manualDeductionId ?? null,
      manualDeductionAmount: toNumber(advanceBreakdown.manualDeductionAmount),
      manualOutstandingTotal: toNumber(advanceBreakdown.manualOutstandingTotal),
      lateDeductionAllocation:
        advanceBreakdown.lateDeductionAllocation ?? null,
      lateDeductionFromAdvance,
      remainingAdvanceBalanceAfterLateDeduction: toNumber(
        lateDeductionAllocation.remainingAdvanceBalance,
      ),
    },
    carryForwardSummary: {
      pendingCarryForwards: [],
      appliedCarryForwards:
        advanceBreakdown.carryForwardApplied?.appliedCarryForwards ?? [],
      carryForwardApplied,
    },
    overtimeSummary: {
      otTotalHours,
      otHourlyRate,
      otEarnings,
      lateMinutes,
      lateDeduction,
      segments: overtimeBreakdown.segments ?? salaryBreakdown.map((item) => ({
        salaryHistoryId: item.salaryHistoryId,
        segmentStart: item.segmentStart,
        segmentEnd: item.segmentEnd,
        otHours: toNumber(item.otHours),
        otHourlyRate: toNumber(item.otHourlyRate),
        otEarnings: toNumber(item.otEarnings),
      })),
    },
    complianceSummary: (payroll.statutoryBreakdown as any) ?? {
      otherEarnings: toNumber(payroll.otherEarnings),
      statutoryDeduction: toNumber(payroll.statutoryDeduction),
      otherDeduction: toNumber(payroll.otherDeduction),
      lines: [],
      adjustments: [],
      adjustmentIds: [],
    },
    result: {
      standardSalary: toNumber(payroll.standardSalary),
      grossSalary: toNumber(payroll.grossSalary),
      otTotalHours,
      otHourlyRate,
      otEarnings,
      baseGrossSalary: toNumber(payroll.grossSalary) - toNumber(payroll.otherEarnings),
      otherEarnings: toNumber(payroll.otherEarnings),
      statutoryDeduction: toNumber(payroll.statutoryDeduction),
      otherDeduction: toNumber(payroll.otherDeduction),
      lateMinutes,
      lateDeduction,
      lateDeductionTotal: lateDeduction,
      lateDeductionFromSalary,
      lateDeductionFromAdvance,
      lateDeductionCalculationMode:
        lateDeductionAllocation.calculationMode ?? "DAILY",
      lateDeductionAllocationMode:
        lateDeductionAllocation.allocationMode ?? "SALARY_ONLY",
      lateDeductionOverflowMovedToSalary: toNumber(
        lateDeductionAllocation.overflowMovedToSalary,
      ),
      remainingAdvanceBalanceAfterLateDeduction: toNumber(
        lateDeductionAllocation.remainingAdvanceBalance,
      ),
      advanceDeduction,
      carryForwardApplied,
      totalDeduction,
      rawFinalSalary,
      finalSalary,
      carryForwardDeduction,
      hasCarryForward: carryForwardDeduction > 0,
      isNegativeSalary: rawFinalSalary < 0,
    },
  };
};

export class SalaryCalculationService {
  static async preview(data: {
    employeeId: string;
    periodStart: string;
    periodEnd: string;
    lateDeductionAllocation?: LateDeductionAllocationInput;
  }, options: SalaryPreviewOptions = {}) {
    const timer = new PerformanceTimer("SalaryCalculationService.preview");
    timer.checkpoint("start");

    const periodStart = parseDateOnly(data.periodStart);
    const periodEnd = parseDateOnly(data.periodEnd);
    const missingDates: string[] = [];

    if (periodStart > periodEnd) {
      throw new Error("periodStart cannot be greater than periodEnd");
    }

    const [employee, systemSetting] = await Promise.all([
      options.employee
        ? Promise.resolve(options.employee)
        : SalaryCalculationRepository.findEmployee(data.employeeId, options.authUser),
      SettingsService.getSystemSettingCached(),
    ]);
    timer.checkpoint("employee and product settings fetch");

    if (!employee) {
      throw new Error("Employee not found");
    }

    if (options.authUser && isSelfServiceRole(options.authUser.role) && employee.id !== options.authUser.id) {
      throw new AppError("You can preview only your own salary", 403);
    }

    if (
      options.authUser &&
      !isSelfServiceRole(options.authUser.role) &&
      employee.role === Role.SUPER_ADMIN
    ) {
      throw new AppError("Vendor identities do not have company salary", 403);
    }

    if (employee.status !== "ACTIVE") {
      throw new Error("Cannot calculate salary for inactive employee");
    }

    if (
      systemSetting.salaryStructureMode === "REQUIRED" &&
      !employee.salaryStructureId
    ) {
      throw new AppError(
        "Assign a salary structure to this employee before calculating payroll",
        409,
      );
    }

    if (employee.joiningDate > periodEnd) {
      throw new Error("Employee joining date is after selected salary period");
    }
    if (employee.exitDate && employee.exitDate < periodStart) {
      throw new AppError("Employee exited before the selected salary period", 409);
    }

    const {
      effectivePeriodStart,
      effectivePeriodEnd,
      joinedDuringCycle,
      exitedDuringCycle,
    } = getEffectivePayrollPeriod({
      periodStart,
      periodEnd,
      joiningDate: employee.joiningDate,
      exitDate: employee.exitDate,
    });
    const weeklyCarryInSunday = getWeeklyCarryInSunday({
      salaryType: employee.salaryType,
      periodStart,
      joiningDate: employee.joiningDate,
    });

    const activePayrollSnapshot =
      options.skipActivePayrollSnapshot || options.recalculationPayrollSnapshot
      ? null
      : await SalaryCalculationRepository.findActivePayrollSnapshot(
          data.employeeId,
          periodStart,
          periodEnd,
        );
    timer.checkpoint("active payroll snapshot fetch");

    if (activePayrollSnapshot) {
      const snapshotPreview = buildPreviewFromPayrollSnapshot(
        activePayrollSnapshot,
        employee,
        periodStart,
        periodEnd,
        effectivePeriodStart,
        effectivePeriodEnd,
        joinedDuringCycle,
        exitedDuringCycle,
      );
      timer.checkpoint("snapshot preview build");
      timer.end();

      return snapshotPreview;
    }

    const recalculationAdvanceBreakdown =
      (options.recalculationPayrollSnapshot?.advanceBreakdown as any) ?? null;
    const recalculationCarryForwardSummary =
      recalculationAdvanceBreakdown?.carryForwardApplied ?? null;
    const advanceDeductionMode =
      employee.advanceDeductionMode ?? AdvanceDeductionMode.AUTO;
    const advancesEnabled = systemSetting.advancesEnabled ?? true;

    const [
      salaryHistories,
      attendanceRecords,
      workHourSettings,
      approvedLeaves,
      workCalendar,
      advances,
      pendingCarryForwards,
      unprocessedEarlierAdvances,
      manualDeduction,
      unlockedPriorManualDeductions,
    ] = await Promise.all([
      SalaryCalculationRepository.getSalaryHistories(
        data.employeeId,
        effectivePeriodEnd,
      ),
      SalaryCalculationRepository.getAttendance(
        data.employeeId,
        weeklyCarryInSunday ?? effectivePeriodStart,
        effectivePeriodEnd,
      ),
      OvertimeService.getSettingsForDateRange(
        weeklyCarryInSunday ?? effectivePeriodStart,
        effectivePeriodEnd,
      ),
      SalaryCalculationRepository.getApprovedLeaves(
        data.employeeId,
        effectivePeriodStart,
        effectivePeriodEnd,
      ),
      SalaryCalculationRepository.getWorkCalendar(
        data.employeeId,
        employee.locationId ?? null,
        effectivePeriodStart,
        effectivePeriodEnd,
      ),
      !advancesEnabled
        ? Promise.resolve([])
        : recalculationAdvanceBreakdown
        ? Promise.resolve(recalculationAdvanceBreakdown.advances ?? [])
        : advanceDeductionMode === AdvanceDeductionMode.MANUAL
          ? SalaryCalculationRepository.getOutstandingAdvances(
              data.employeeId,
              periodEnd,
            )
          : SalaryCalculationRepository.getAdvancesWithCancelledPayrollSnapshot(
              data.employeeId,
              periodStart,
              periodEnd,
            ),
      !advancesEnabled
        ? Promise.resolve([])
        : recalculationCarryForwardSummary
        ? Promise.resolve(
            recalculationCarryForwardSummary.pendingCarryForwards ?? [],
          )
        : advanceDeductionMode === AdvanceDeductionMode.MANUAL
          ? Promise.resolve([])
          : PayrollCarryForwardRepository.findPendingByEmployee(
              data.employeeId,
              periodStart,
            ),
      !advancesEnabled ||
      options.recalculationPayrollSnapshot ||
      advancesEnabled &&
      advanceDeductionMode === AdvanceDeductionMode.MANUAL
        ? Promise.resolve([])
        : SalaryCalculationRepository.getUnprocessedEarlierAdvances(
            data.employeeId,
            periodStart,
          ),
      advanceDeductionMode === AdvanceDeductionMode.MANUAL
        ? options.manualDeductionAmountOverride !== undefined
          ? Promise.resolve({
              amount: options.manualDeductionAmountOverride,
            })
          : SalaryCalculationRepository.getManualDeduction(
              data.employeeId,
              periodStart,
              periodEnd,
            )
        : Promise.resolve(null),
      advancesEnabled &&
      advanceDeductionMode === AdvanceDeductionMode.MANUAL &&
      !recalculationAdvanceBreakdown
        ? SalaryCalculationRepository.getUnlockedManualDeductionsBefore(
            data.employeeId,
            periodStart,
          )
        : Promise.resolve([]),
    ]);
    timer.checkpoint("payroll inputs fetch");
    const effectiveAdvances =
      advanceDeductionMode === AdvanceDeductionMode.MANUAL &&
      !recalculationAdvanceBreakdown
        ? applyUnlockedManualDeductions(advances, unlockedPriorManualDeductions)
        : advances;

    if (
      advanceDeductionMode === AdvanceDeductionMode.AUTO &&
      unprocessedEarlierAdvances.length > 0
    ) {
      const pendingCycles = [
        ...new Set(
          unprocessedEarlierAdvances.map(
            (advance) =>
              `${formatDate(advance.cycleStartDate)} to ${formatDate(advance.cycleEndDate)}`,
          ),
        ),
      ];

      throw new Error(
        `Earlier advance deduction cycle is not yet processed: ${pendingCycles.join(", ")}. Generate that payroll first so any unpaid balance is carried forward correctly.`,
      );
    }

    if (salaryHistories.length === 0) {
      throw new Error("No salary history found for this employee");
    }

    const salaryBeforePeriod = salaryHistories
      .filter((item) => item.effectiveFrom <= effectivePeriodStart)
      .at(-1);

    if (!salaryBeforePeriod) {
      throw new Error("No salary history found before selected period start");
    }

    const salaryChangesInsidePeriod = salaryHistories.filter(
      (item) =>
        item.effectiveFrom > effectivePeriodStart &&
        item.effectiveFrom <= effectivePeriodEnd,
    );

    const salaryTimeline = [salaryBeforePeriod, ...salaryChangesInsidePeriod];
    const getCalendarWorkingDates = (from: Date, to: Date) => {
      const holidayDates = new Set(
        workCalendar.holidays.map((holiday) => formatDate(holiday.date)),
      );
      const dates: string[] = [];
      for (let cursor = new Date(from); cursor <= to; cursor = addDays(cursor, 1)) {
        const day = new Date(cursor);
        const assignment = workCalendar.assignments.find(
          (item) =>
            item.effectiveFrom <= day &&
            (!item.effectiveTo || item.effectiveTo >= day),
        );
        const configuredOffDays = assignment?.shift.weeklyOffDays;
        const weeklyOffDays = Array.isArray(configuredOffDays)
          ? configuredOffDays.map(Number)
          : [0];
        const date = formatDate(day);
        if (!weeklyOffDays.includes(day.getUTCDay()) && !holidayDates.has(date)) {
          dates.push(date);
        }
      }
      return dates;
    };
    const cycleWorkingDays = Math.max(
      getCalendarWorkingDates(periodStart, periodEnd).length,
      1,
    );

    const attendanceMap = new Map(
      attendanceRecords.map((item) => [formatDate(item.date), item]),
    );
    const leaveMap = new Map<
      string,
      { paid: number; lop: number; requests: string[] }
    >();
    const leavePayrollAllocationMap = new Map<
      string,
      { leaveRequestId: string; paidDays: number; lopDays: number }
    >();
    for (const leave of approvedLeaves) {
      const leaveDates = getCalendarWorkingDates(leave.fromDate, leave.toDate);
      const requestedDays = Math.max(Number(leave.days), 0);
      const dayValue = leaveDates.length
        ? Math.min(requestedDays / leaveDates.length, 1)
        : 0;
      const paidRatio = requestedDays > 0
        ? Math.min(Number(leave.paidDays) / requestedDays, 1)
        : 0;
      for (const date of leaveDates) {
        if (
          date < formatDate(effectivePeriodStart) ||
          date > formatDate(effectivePeriodEnd)
        ) continue;
        const current = leaveMap.get(date) || { paid: 0, lop: 0, requests: [] };
        const capacity = Math.max(1 - current.paid - current.lop, 0);
        const paid = Math.min(roundMoney(dayValue * paidRatio), capacity);
        const lop = Math.min(
          roundMoney(dayValue - paid),
          Math.max(capacity - paid, 0),
        );
        leaveMap.set(date, {
          paid: roundMoney(current.paid + paid),
          lop: roundMoney(current.lop + lop),
          requests: [...current.requests, leave.id],
        });
        const allocation = leavePayrollAllocationMap.get(leave.id) || {
          leaveRequestId: leave.id,
          paidDays: 0,
          lopDays: 0,
        };
        allocation.paidDays = roundMoney(allocation.paidDays + paid);
        allocation.lopDays = roundMoney(allocation.lopDays + lop);
        leavePayrollAllocationMap.set(leave.id, allocation);
      }
    }

    const segments = [];

    for (let index = 0; index < salaryTimeline.length; index += 1) {
      const salary = salaryTimeline[index];

      if (!salary) continue;

      const segmentStart =
        salary.effectiveFrom > effectivePeriodStart
          ? salary.effectiveFrom
          : effectivePeriodStart;

      const nextSalary = salaryTimeline[index + 1];

      const segmentEnd = nextSalary
        ? addDays(nextSalary.effectiveFrom, -1)
        : effectivePeriodEnd;

      const workingDates = getCalendarWorkingDates(segmentStart, segmentEnd);

      let presentDays = 0;
      let absentDays = 0;
      let halfDays = 0;
      let missingDays = 0;
      let attendedDays = 0;
      let paidLeaveDays = 0;
      let lopDays = 0;
      let otHours = 0;
      let otEarnings = 0;
      let otWeightedRateTotal = 0;
      let lateMinutes = 0;
      let lateDeduction = 0;

      for (const formattedDate of workingDates) {
        const attendance = attendanceMap.get(formattedDate);
        const status = attendance?.status;
        const leave = leaveMap.get(formattedDate);

        if (status === AttendanceStatus.PRESENT) presentDays += 1;
        else if (status === AttendanceStatus.HALF_DAY) halfDays += 1;
        else if (status === AttendanceStatus.ABSENT) absentDays += 1;
        else if (leave && leave.paid + leave.lop > 0) {
          paidLeaveDays = roundMoney(paidLeaveDays + leave.paid);
          lopDays = roundMoney(lopDays + leave.lop);
          absentDays = roundMoney(absentDays + leave.lop);
        }
        else {
          missingDays += 1;
          missingDates.push(formattedDate);
        }

        attendedDays = roundMoney(
          attendedDays + getAttendanceValue(status) + (!attendance && leave ? leave.paid : 0),
        );

        const dailyLateMinutes = Number((attendance as any)?.lateMinutes ?? 0);
        if (dailyLateMinutes > 0) {
          const workDate = new Date(`${formattedDate}T00:00:00.000Z`);
          const workHourSetting = OvertimeService.resolveSettingFromList(
            workHourSettings,
            workDate,
          );
          const dailyHours = Math.max(
            Number(workHourSetting.standardMinutes) / 60,
            1,
          );
          const dailyRate =
            (Number(salary.salaryAmount) / cycleWorkingDays) / dailyHours;
          lateMinutes += dailyLateMinutes;
          lateDeduction = roundMoney(
            lateDeduction + (dailyRate * dailyLateMinutes) / 60,
          );
        }

        const dailyOtHours = Number((attendance as any)?.otHours ?? 0);

        if (dailyOtHours > 0) {
          const workDate = new Date(`${formattedDate}T00:00:00.000Z`);
          const workHourSetting = OvertimeService.resolveSettingFromList(
            workHourSettings,
            workDate,
          );
          const dailyHours = Math.max(
            Number(workHourSetting.standardMinutes) / 60,
            1,
          );
          const dailyRate =
            (Number(salary.salaryAmount) / cycleWorkingDays) / dailyHours;
          const dailyOtEarnings = roundMoney(dailyRate * dailyOtHours);

          otHours = roundMoney(otHours + dailyOtHours);
          otEarnings = roundMoney(otEarnings + dailyOtEarnings);
          otWeightedRateTotal += dailyRate * dailyOtHours;
        }
      }

      const workingDays = workingDates.length;

      // A Monday-Saturday weekly cycle pays the preceding Sunday OT in this
      // cycle because Sunday is a rest day outside normal weekly attendance.
      const overtimeSegmentStart =
        index === 0 && weeklyCarryInSunday
          ? weeklyCarryInSunday
          : segmentStart;
      const sundayOtRecords = attendanceRecords.filter(
        (attendance) =>
          isSunday(attendance.date) &&
          attendance.date >= overtimeSegmentStart &&
          attendance.date <= segmentEnd &&
          Number((attendance as any).otHours ?? 0) > 0,
      );

      for (const attendance of sundayOtRecords) {
        const dailyOtHours = Number((attendance as any).otHours ?? 0);
        const workHourSetting = OvertimeService.resolveSettingFromList(
          workHourSettings,
          attendance.date,
        );
        const dailyHours = Math.max(
          Number(workHourSetting.standardMinutes) / 60,
          1,
        );
        const dailyRate =
          (Number(salary.salaryAmount) / cycleWorkingDays) /
          dailyHours;
        const dailyOtEarnings = roundMoney(dailyRate * dailyOtHours);

        otHours = roundMoney(otHours + dailyOtHours);
        otEarnings = roundMoney(otEarnings + dailyOtEarnings);
        otWeightedRateTotal += dailyRate * dailyOtHours;
      }

      // Salary amount represents the full monthly/weekly cycle rate. When a
      // history changes mid-cycle, each segment earns only its share of that cycle.
      const perDaySalary = Number(salary.salaryAmount) / cycleWorkingDays;

      const segmentGrossSalary = roundMoney(perDaySalary * attendedDays);

      const otHourlyRate =
        otHours > 0 ? roundMoney(otWeightedRateTotal / otHours) : 0;

      segments.push({
        salaryHistoryId: salary.id,
        salaryAmount: Number(salary.salaryAmount),
        segmentStart: formatDate(segmentStart),
        segmentEnd: formatDate(segmentEnd),
        workingDays,
        presentDays,
        halfDays,
        absentDays,
        missingDays,
        attendedDays,
        paidLeaveDays,
        lopDays,
        perDaySalary: roundMoney(perDaySalary),
        standardSalary: segmentGrossSalary,
        otHours,
        otHourlyRate,
        otEarnings,
        lateMinutes,
        lateDeduction,
        grossSalary: roundMoney(segmentGrossSalary + otEarnings),
        salaryStructure: buildSalaryStructureSnapshot(
          employee.salaryStructure,
          Number(salary.salaryAmount),
          segmentGrossSalary,
        ),
      });
    }
    timer.checkpoint("calculation loop");

    const totalWorkingDays = segments.reduce(
      (sum, item) => sum + item.workingDays,
      0,
    );

    const presentDays = segments.reduce(
      (sum, item) => sum + item.presentDays,
      0,
    );
    const halfDays = segments.reduce((sum, item) => sum + item.halfDays, 0);
    const absentDays = segments.reduce((sum, item) => sum + item.absentDays, 0);
    const missingDays = segments.reduce(
      (sum, item) => sum + item.missingDays,
      0,
    );
    const attendedDays = segments.reduce(
      (sum, item) => sum + item.attendedDays,
      0,
    );
    const paidLeaveDays = roundMoney(
      segments.reduce((sum, item) => sum + item.paidLeaveDays, 0),
    );
    const lopDays = roundMoney(
      segments.reduce((sum, item) => sum + item.lopDays, 0),
    );

    const standardSalary = roundMoney(
      segments.reduce((sum, item) => sum + item.standardSalary, 0),
    );
    const otTotalHours = roundMoney(
      segments.reduce((sum, item) => sum + item.otHours, 0),
    );
    const otEarnings = roundMoney(
      segments.reduce((sum, item) => sum + item.otEarnings, 0),
    );
    const otHourlyRate =
      otTotalHours > 0 ? roundMoney(otEarnings / otTotalHours) : 0;
    const lateMinutes = segments.reduce((sum, item) => sum + item.lateMinutes, 0);
    let lateDeduction = roundMoney(
      segments.reduce((sum, item) => sum + item.lateDeduction, 0),
    );
    const savedLateAllocationRows = attendanceRecords.filter(
      (attendance) =>
        Number((attendance as any).lateDeductionTotal ?? 0) > 0 ||
        Number((attendance as any).lateDeductionFromSalary ?? 0) > 0 ||
        Number((attendance as any).lateDeductionFromAdvance ?? 0) > 0,
    );
    const savedLateDeductionTotal = roundMoney(
      savedLateAllocationRows.reduce(
        (sum, attendance) =>
          sum + Number((attendance as any).lateDeductionTotal ?? 0),
        0,
      ),
    );
    const savedLateDeductionAllocation =
      !data.lateDeductionAllocation && savedLateAllocationRows.length > 0
        ? {
            calculationMode: normalizeLateCalculationMode(
              (savedLateAllocationRows.find(
                (attendance) => (attendance as any).lateDeductionMode,
              ) as any)?.lateDeductionMode,
            ),
            allocationMode: normalizeLateAllocationMode(
              (savedLateAllocationRows.find(
                (attendance) => (attendance as any).lateAllocationMode,
              ) as any)?.lateAllocationMode,
            ),
            rows: [
              {
                employeeId: employee.id,
                salaryDeductionAmount: roundMoney(
                  savedLateAllocationRows.reduce(
                    (sum, attendance) =>
                      sum +
                      Number(
                        (attendance as any).lateDeductionFromSalary ?? 0,
                      ),
                    0,
                  ),
                ),
                advanceDeductionAmount: roundMoney(
                  savedLateAllocationRows.reduce(
                    (sum, attendance) =>
                      sum +
                      Number(
                        (attendance as any).lateDeductionFromAdvance ?? 0,
                      ),
                    0,
                  ),
                ),
              },
            ],
          }
        : undefined;

    if (!data.lateDeductionAllocation && savedLateDeductionTotal > 0) {
      lateDeduction = savedLateDeductionTotal;
    }
    const baseGrossSalary = roundMoney(standardSalary + otEarnings);
    const complianceSummary = await CompliancePayrollService.calculate({
      employeeId: employee.id,
      standardSalary,
      baseGrossSalary,
      periodStart,
      periodEnd,
      adjustmentPayrollId: options.recalculationPayrollSnapshot?.id,
    });
    const grossSalary = roundMoney(
      baseGrossSalary + complianceSummary.otherEarnings,
    );
    const manualOutstandingTotal = roundMoney(
      effectiveAdvances.reduce(
        (sum: number, item: any) => sum + Number(item.remainingAmount),
        0,
      ),
    );
    const manualRequestedDeduction =
      advanceDeductionMode === AdvanceDeductionMode.MANUAL
        ? roundMoney(Number((manualDeduction as any)?.amount ?? 0))
        : 0;
    const calculationAdvances =
      advanceDeductionMode === AdvanceDeductionMode.MANUAL
        ? allocateManualAdvanceDeduction(
            effectiveAdvances,
            Math.min(manualRequestedDeduction, manualOutstandingTotal),
          )
        : effectiveAdvances;

    const invalidAdvances = calculationAdvances.filter(
      (item: any) => item.payCycleType !== employee.salaryType,
    );

    if (invalidAdvances.length > 0) {
      throw new Error(
        "Advance pay cycle type does not match employee salary type",
      );
    }

    const hasInvalidRemainingAmount = calculationAdvances.some(
      (item: any) => Number(item.remainingAmount) < 0,
    );

    if (hasInvalidRemainingAmount) {
      throw new Error("Invalid advance remaining amount found");
    }

    const advanceDeduction = roundMoney(
      calculationAdvances.reduce(
        (sum: number, item: any) =>
          sum +
          Number(
            advanceDeductionMode === AdvanceDeductionMode.MANUAL
              ? item.__deductedAmount
              : item.remainingAmount,
          ),
        0,
      ),
    );

    if (advanceDeduction < 0) {
      throw new Error("Invalid advance deduction amount");
    }

    if (missingDates.length > 0) {
      throw new Error(
        `Cannot generate payroll. Attendance missing for dates: ${missingDates.join(", ")}`,
      );
    }

    if (
      advanceDeductionMode === AdvanceDeductionMode.MANUAL &&
      advanceDeduction > grossSalary - lateDeduction
    ) {
      throw new Error(
        `Manual advance deduction cannot exceed payable salary after late deductions. You can deduct up to ${roundMoney(Math.max(grossSalary - lateDeduction, 0))} for this cycle.`,
      );
    }

    const scheduledAdvanceDeduction = advanceDeduction;
    const pendingAdvanceBalanceForLate = roundMoney(
      Math.max(manualOutstandingTotal - scheduledAdvanceDeduction, 0),
    );
    const lateDeductionAllocation = buildLateDeductionAllocation({
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.name,
      salaryType: employee.salaryType,
      lateMinutes,
      lateDeductionTotal: lateDeduction,
      pendingAdvanceBalance: pendingAdvanceBalanceForLate,
      input: data.lateDeductionAllocation ?? savedLateDeductionAllocation,
    });
    const lateDeductionFromSalary =
      lateDeductionAllocation.salaryDeductionAmount;
    const lateDeductionFromAdvance =
      lateDeductionAllocation.advanceDeductionAmount;

    let remainingGrossForCarryForward = roundMoney(
      grossSalary - lateDeductionFromSalary - advanceDeduction,
    );
    let carryForwardApplied = 0;
    const appliedCarryForwards = [];
    const eligibleCarryForwards = pendingCarryForwards.map((item: any) => ({
      ...item,
      amount: Number(item.amount),
      remainingAmount: Number(item.remainingAmount),
      sourceCycleStartDate: formatDate(item.cycleStartDate),
      sourceCycleEndDate: formatDate(item.cycleEndDate),
      appliedToPeriodStart: formatDate(periodStart),
      appliedToPeriodEnd: formatDate(periodEnd),
    }));

    for (const item of eligibleCarryForwards) {
      if (remainingGrossForCarryForward <= 0) break;

      const applyAmount = roundMoney(
        Math.min(item.remainingAmount, remainingGrossForCarryForward),
      );

      if (applyAmount <= 0) continue;

      carryForwardApplied = roundMoney(carryForwardApplied + applyAmount);
      remainingGrossForCarryForward = roundMoney(
        remainingGrossForCarryForward - applyAmount,
      );

      appliedCarryForwards.push({
        id: item.id,
        sourcePayrollId: item.sourcePayrollId,
        amount: item.amount,
        remainingAmount: item.remainingAmount,
        appliedAmount: applyAmount,
        previousStatus: item.status,
        sourceCycleStartDate: item.sourceCycleStartDate,
        sourceCycleEndDate: item.sourceCycleEndDate,
        appliedToPeriodStart: item.appliedToPeriodStart,
        appliedToPeriodEnd: item.appliedToPeriodEnd,
      });
    }

    carryForwardApplied = roundMoney(carryForwardApplied);
    const totalDeduction = roundMoney(
      advanceDeduction +
        carryForwardApplied +
        lateDeductionFromSalary +
        complianceSummary.statutoryDeduction +
        complianceSummary.otherDeduction,
    );
    const rawFinalSalary = roundMoney(grossSalary - totalDeduction);
    const finalSalary =
      rawFinalSalary < 0 ? 0 : roundFinalSalary(rawFinalSalary);
    const carryForwardDeduction =
      rawFinalSalary < 0 ? roundMoney(Math.abs(rawFinalSalary)) : 0;

    const result = {
      employee: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        name: employee.name,
        salaryType: employee.salaryType,
      },
      period: {
        periodStart: formatDate(periodStart),
        periodEnd: formatDate(periodEnd),
        effectivePeriodStart: formatDate(effectivePeriodStart),
        effectivePeriodEnd: formatDate(effectivePeriodEnd),
        joinedDuringCycle,
        exitedDuringCycle,
      },
      attendanceSummary: {
        workingDays: totalWorkingDays,
        presentDays,
        halfDays,
        absentDays,
        missingDays,
        attendedDays,
        paidLeaveDays,
        lopDays,
        leaveAllocations: [...leavePayrollAllocationMap.values()],
        otTotalHours,
        otEarnings,
        lateMinutes,
        lateDeduction,
        effectivePeriodStart: formatDate(effectivePeriodStart),
        effectivePeriodEnd: formatDate(effectivePeriodEnd),
        joinedDuringCycle,
        exitedDuringCycle,
      },
      salaryBreakdown: segments,
      advanceSummary: {
        advances: calculationAdvances,
        advanceDeduction,
        advanceDeductionMode,
        manualDeductionId: (manualDeduction as any)?.id ?? null,
        manualDeductionAmount: manualRequestedDeduction,
        manualOutstandingTotal,
        lateDeductionAllocation,
        lateDeductionFromAdvance,
        remainingAdvanceBalanceAfterLateDeduction:
          lateDeductionAllocation.remainingAdvanceBalance,
      },
      carryForwardSummary: {
        pendingCarryForwards: eligibleCarryForwards,
        appliedCarryForwards,
        carryForwardApplied,
      },
      overtimeSummary: {
        otTotalHours,
        otHourlyRate,
        otEarnings,
        segments: segments.map((item) => ({
          salaryHistoryId: item.salaryHistoryId,
          segmentStart: item.segmentStart,
          segmentEnd: item.segmentEnd,
          otHours: item.otHours,
          otHourlyRate: item.otHourlyRate,
          otEarnings: item.otEarnings,
          lateMinutes: item.lateMinutes,
          lateDeduction: item.lateDeduction,
        })),
      },
      complianceSummary,
      result: {
        standardSalary,
        grossSalary,
        otTotalHours,
        otHourlyRate,
        otEarnings,
        baseGrossSalary,
        otherEarnings: complianceSummary.otherEarnings,
        statutoryDeduction: complianceSummary.statutoryDeduction,
        otherDeduction: complianceSummary.otherDeduction,
        lateMinutes,
        lateDeduction,
        lateDeductionTotal: lateDeduction,
        lateDeductionFromSalary,
        lateDeductionFromAdvance,
        lateDeductionCalculationMode: lateDeductionAllocation.calculationMode,
        lateDeductionAllocationMode: lateDeductionAllocation.allocationMode,
        lateDeductionOverflowMovedToSalary:
          lateDeductionAllocation.overflowMovedToSalary,
        remainingAdvanceBalanceAfterLateDeduction:
          lateDeductionAllocation.remainingAdvanceBalance,
        advanceDeduction,
        carryForwardApplied,
        totalDeduction,
        rawFinalSalary,
        finalSalary,
        carryForwardDeduction,
        hasCarryForward: carryForwardDeduction > 0,
        isNegativeSalary: rawFinalSalary < 0,
      },
    };
    timer.checkpoint("response build");
    timer.end();

    return result;
  }

  static async bulkPreview(data: {
    records: Array<{
      employeeId: string;
      periodStart: string;
      periodEnd: string;
      lateDeductionAllocation?: LateDeductionAllocationInput;
    }>;
  }, options: { authUser?: SalaryPreviewOptions["authUser"] } = {}) {
    const results: Array<{
      id?: string;
      employeeId: string;
      employeeCode?: string | null;
      employeeName?: string | null;
      status: "SUCCESS" | "SKIPPED" | "FAILED";
      message: string;
      preview?: unknown;
    }> = [];
    const seen = new Set<string>();

    for (const record of data.records) {
      const key = `${record.employeeId}:${record.periodStart}:${record.periodEnd}`;

      if (seen.has(key)) {
        results.push({
          employeeId: record.employeeId,
          status: "SKIPPED",
          message: "Duplicate employee and period preview skipped",
        });
        continue;
      }

      seen.add(key);

      try {
        const preview = await this.preview(record, {
          authUser: options.authUser,
        });

        results.push({
          id: record.employeeId,
          employeeId: record.employeeId,
          employeeCode: preview.employee.employeeCode,
          employeeName: preview.employee.name,
          status: "SUCCESS",
          message:
            preview.attendanceSummary.missingDays > 0
              ? `Preview generated with ${preview.attendanceSummary.missingDays} missing attendance day(s)`
              : "Salary preview generated successfully",
          preview,
        });
      } catch (error) {
        results.push({
          id: record.employeeId,
          employeeId: record.employeeId,
          employeeCode: null,
          employeeName: null,
          status: "FAILED",
          message: error instanceof Error ? error.message : "Preview failed",
        });
      }
    }

    const summary = {
      totalSelected: data.records.length,
      processed: results.filter((item) => item.status === "SUCCESS").length,
      skipped: results.filter((item) => item.status === "SKIPPED").length,
      failed: results.filter((item) => item.status === "FAILED").length,
    };

    return {
      success: summary.failed === 0,
      summary,
      results,
    };
  }

  static async lateDeductionPreview(data: {
    employeeIds?: string[];
    periodStart: string;
    periodEnd: string;
    calculationMode: LateDeductionCalculationMode;
    allocationMode: LateDeductionAllocationMode;
    rows?: Array<{
      employeeId: string;
      salaryDeductionAmount?: number;
      advanceDeductionAmount?: number;
      lateMinutes?: number;
      lateDate?: string;
    }>;
  }, options: { authUser?: SalaryPreviewOptions["authUser"] } = {}) {
    const employees =
      await SalaryCalculationRepository.findEmployeesForPreviewScope({
        employeeIds: data.employeeIds,
        authUser: options.authUser,
      });
    const selectedIds = data.employeeIds ?? [];
    const results: Array<{
      employeeId: string | null;
      employeeCode: string | null;
      employeeName: string | null;
      status: "SUCCESS" | "SKIPPED" | "FAILED";
      message: string;
      row?: unknown;
    }> = [];

    for (const employeeId of selectedIds) {
      if (employees.some((employee) => employee.id === employeeId)) continue;

      results.push({
        employeeId,
        employeeCode: null,
        employeeName: null,
        status: "FAILED",
        message: "Employee is not available in your allowed scope",
      });
    }

    for (const employee of employees) {
      try {
        const preview = await this.preview(
          {
            employeeId: employee.id,
            periodStart: data.periodStart,
            periodEnd: data.periodEnd,
            lateDeductionAllocation: {
              calculationMode: data.calculationMode,
              allocationMode: data.allocationMode,
              rows: data.rows,
            },
          },
          {
            ...options,
            employee,
            skipActivePayrollSnapshot: true,
          },
        );
        const requestedRow = data.rows?.find(
          (row) => row.employeeId === employee.id,
        );
        let allocation = preview.advanceSummary.lateDeductionAllocation as any;
        let calculatedLateDeduction = Number(
          preview.result.lateDeductionTotal ?? preview.result.lateDeduction ?? 0,
        );
        let totalLateMinutes = Number(preview.result.lateMinutes ?? 0);

        if (
          requestedRow?.lateMinutes !== undefined &&
          requestedRow.lateDate
        ) {
          const lateDate = parseDateOnly(requestedRow.lateDate);
          const segment = preview.salaryBreakdown.find(
            (item) =>
              requestedRow.lateDate! >= item.segmentStart &&
              requestedRow.lateDate! <= item.segmentEnd,
          );

          if (!segment) {
            throw new Error("Salary rate is unavailable for the selected late date");
          }

          const setting = await OvertimeService.getSettingForDate(lateDate);
          const regularHours = Math.max(
            Number(setting.standardMinutes ?? 0) / 60,
            1,
          );
          const hourlyRate = Number(segment.perDaySalary ?? 0) / regularHours;
          totalLateMinutes = requestedRow.lateMinutes;
          calculatedLateDeduction = roundMoney(
            (hourlyRate * requestedRow.lateMinutes) / 60,
          );
          allocation = buildLateDeductionAllocation({
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            salaryType: employee.salaryType,
            lateMinutes: totalLateMinutes,
            lateDeductionTotal: calculatedLateDeduction,
            pendingAdvanceBalance: Number(
              allocation?.pendingAdvanceBalance ?? 0,
            ),
            input: {
              calculationMode: data.calculationMode,
              allocationMode: data.allocationMode,
              rows: data.rows,
            },
          });
        }
        const status = allocation?.warnings?.length ? "SKIPPED" : "SUCCESS";

        results.push({
          employeeId: employee.id,
          employeeCode: employee.employeeCode,
          employeeName: employee.name,
          status,
          message: allocation?.warnings?.join(" ") || "Late deduction allocation ready",
          row: {
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            name: employee.name,
            salaryType: employee.salaryType,
            lateDays: requestedRow?.lateMinutes
              ? 1
              : preview.salaryBreakdown.filter(
                  (segment) => Number(segment.lateMinutes ?? 0) > 0,
                ).length,
            totalLateMinutes,
            calculatedLateDeduction,
            pendingAdvanceBalance: allocation?.pendingAdvanceBalance ?? 0,
            salaryDeductionAmount: allocation?.salaryDeductionAmount ?? 0,
            advanceDeductionAmount: allocation?.advanceDeductionAmount ?? 0,
            remainingAdvanceBalance:
              allocation?.remainingAdvanceBalance ?? 0,
            overflowMovedToSalary:
              allocation?.overflowMovedToSalary ?? 0,
            grossSalary: Number(preview.result.grossSalary ?? 0),
            scheduledAdvanceDeduction: Number(
              preview.result.advanceDeduction ?? 0,
            ),
            estimatedFinalSalary: roundMoney(
              Math.max(
                Number(preview.result.grossSalary ?? 0) -
                  Number(allocation?.salaryDeductionAmount ?? 0) -
                  Number(preview.result.advanceDeduction ?? 0) -
                  Number(preview.result.carryForwardApplied ?? 0),
                0,
              ),
            ),
            calculationMode: allocation?.calculationMode ?? data.calculationMode,
            allocationMode: allocation?.allocationMode ?? data.allocationMode,
            warning: allocation?.warnings?.join(" ") || "",
            status: allocation?.status ?? "OK",
          },
        });
      } catch (error) {
        results.push({
          employeeId: employee.id,
          employeeCode: employee.employeeCode,
          employeeName: employee.name,
          status: "FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Late deduction preview failed",
        });
      }
    }

    const summary = {
      totalSelected: selectedIds.length || employees.length,
      processed: results.filter((item) => item.status === "SUCCESS").length,
      skipped: results.filter((item) => item.status === "SKIPPED").length,
      failed: results.filter((item) => item.status === "FAILED").length,
    };

    return {
      success: summary.failed === 0,
      summary,
      results,
    };
  }

}
