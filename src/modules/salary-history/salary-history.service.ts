import { Role } from "@prisma/client";
import { SalaryHistoryRepository } from "./salary-history.repository";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import { assertSalaryHistoryNotLocked } from "../../shared/payroll/payroll-lock.util";
import { CacheService } from "../../utils/cache";
import { AppError } from "../../shared/utils/app-error";
import { isSelfServiceRole } from "../../shared/security/role-policy";

const formatDate = (date: Date) => date.toISOString().slice(0, 10);
const SALARY_HISTORY_READ_CACHE_PREFIX = "salary-history-read";
const SALARY_HISTORY_READ_CACHE_TTL = 60;

const invalidateSalaryHistoryReadCaches = (employeeId: string) => {
  void Promise.all([
    CacheService.delByPattern(
      `${SALARY_HISTORY_READ_CACHE_PREFIX}:${employeeId}:*`,
    ),
    CacheService.delByPattern("dashboard:*"),
    CacheService.delByPattern("dashboard-summary:*"),
  ]);
};

const ensureDateOnOrAfterJoining = (params: {
  date: Date;
  joiningDate: Date;
  action: string;
}) => {
  if (formatDate(params.date) < formatDate(params.joiningDate)) {
    throw new Error(
      `${params.action} cannot be before employee joining date ${formatDate(params.joiningDate)}`,
    );
  }
};

type SalaryHistoryBatchResult = {
  salaryHistoryId: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  message: string;
};

const buildSalaryHistoryBatchSummary = (
  totalSelected: number,
  results: SalaryHistoryBatchResult[],
) => ({
  totalSelected,
  processed: results.filter((item) => item.status === "SUCCESS").length,
  skipped: results.filter((item) => item.status === "SKIPPED").length,
  failed: results.filter((item) => item.status === "FAILED").length,
});

type SalaryHistoryAuthUser = {
  id: string;
  role: Role;
};

export class SalaryHistoryService {
  private static ensureAllowedReadAccess(
    employee: { id: string; role: Role },
    currentUserRole: Role,
    currentUserId: string,
  ) {
    if (isSelfServiceRole(currentUserRole) && employee.id !== currentUserId) {
      throw new AppError("You can view only your own salary history", 403);
    }

    if (
      !isSelfServiceRole(currentUserRole) &&
      employee.role === Role.SUPER_ADMIN
    ) {
      throw new AppError("Vendor identities do not have company salary", 403);
    }
  }

  private static ensureAllowedWriteAccess(
    employee: { id: string; role: Role },
    authUser: SalaryHistoryAuthUser,
  ) {
    if (isSelfServiceRole(authUser.role) && employee.id !== authUser.id) {
      throw new AppError("You can manage only your own salary history", 403);
    }

    if (
      !isSelfServiceRole(authUser.role) &&
      employee.role === Role.SUPER_ADMIN
    ) {
      throw new AppError("Vendor identities do not have company salary", 403);
    }
  }

  static async createSalaryHistory(
    data: {
      employeeId: string;
      salaryAmount: number;
      effectiveFrom: string;
    },
    authUser: SalaryHistoryAuthUser,
    actingUserId?: string | null,
  ) {
    const employee = await SalaryHistoryRepository.findEmployee(
      data.employeeId,
    );

    if (!employee) {
      throw new Error("Employee not found");
    }

    this.ensureAllowedWriteAccess(employee, authUser);

    if (employee.status !== "ACTIVE") {
      throw new Error("Cannot add salary history for inactive employee");
    }

    const effectiveFrom = new Date(data.effectiveFrom);

    if (Number.isNaN(effectiveFrom.getTime())) {
      throw new Error("Invalid effectiveFrom date format");
    }

    ensureDateOnOrAfterJoining({
      date: effectiveFrom,
      joiningDate: employee.joiningDate,
      action: "Salary history effective date",
    });

    await assertSalaryHistoryNotLocked({
      employeeId: data.employeeId,
      effectiveFrom,
    });

    const existingRecord =
      await SalaryHistoryRepository.findByEmployeeAndEffectiveDate(
        data.employeeId,
        effectiveFrom,
      );

    if (existingRecord) {
      throw new Error(
        "Salary history already exists for this employee on this effective date",
      );
    }

    const salaryHistory = await SalaryHistoryRepository.create({
      employeeId: data.employeeId,
      salaryAmount: data.salaryAmount,
      effectiveFrom,
      createdByUserId: actingUserId ?? null,
      updatedByUserId: actingUserId ?? null,
      approvedByUserId: actingUserId ?? null,
      approvedAt: new Date(),
    });

    invalidateSalaryHistoryReadCaches(data.employeeId);

    return salaryHistory;
  }

  static async getCurrentSalarySummary(
    employeeIds: string[],
    authUser: { id: string; role: Role },
  ) {
    const uniqueEmployeeIds = Array.from(new Set(employeeIds.filter(Boolean)));

    if (!uniqueEmployeeIds.length) {
      return [];
    }

    const [employees, currentSalaries] = await Promise.all([
      SalaryHistoryRepository.findEmployeesForSummary(uniqueEmployeeIds),
      SalaryHistoryRepository.getCurrentSalaries(uniqueEmployeeIds),
    ]);
    const salaryByEmployeeId = new Map<string, (typeof currentSalaries)[number]>();

    for (const salary of currentSalaries) {
      if (!salaryByEmployeeId.has(salary.employeeId)) {
        salaryByEmployeeId.set(salary.employeeId, salary);
      }
    }

    return employees
      .filter((employee) => {
        if (isSelfServiceRole(authUser.role)) {
          return employee.id === authUser.id;
        }

        return employee.role !== Role.SUPER_ADMIN;
      })
      .map((employee) => ({
        employee,
        salary: salaryByEmployeeId.get(employee.id) ?? null,
      }));
  }

  static async bulkCreateSalaryHistory(
    records: {
      employeeId: string;
      salaryAmount: number;
      effectiveFrom: string;
    }[],
    authUser: SalaryHistoryAuthUser,
    actingUserId?: string | null,
  ) {
    const seenKeys = new Set<string>();
    const results: SalaryHistoryBatchResult[] = [];
    const recordsByIndex = records.map((record) => ({
      record,
      effectiveFrom: new Date(record.effectiveFrom),
    }));

    for (const { record, effectiveFrom } of recordsByIndex) {
      const batchKey = `${record.employeeId}|${formatDate(effectiveFrom)}`;

      if (seenKeys.has(batchKey)) {
        results.push({
          salaryHistoryId: null,
          employeeId: record.employeeId,
          employeeCode: null,
          employeeName: null,
          status: "SKIPPED",
          message:
            "Duplicate employee/effective date in this batch was skipped",
        });
        continue;
      }

      seenKeys.add(batchKey);

      try {
        const salaryHistory = await this.createSalaryHistory(
          record,
          authUser,
          actingUserId,
        );
        const employee = await SalaryHistoryRepository.findEmployee(
          record.employeeId,
        );

        results.push({
          salaryHistoryId: salaryHistory.id,
          employeeId: salaryHistory.employeeId,
          employeeCode: employee?.employeeCode ?? null,
          employeeName: employee?.name ?? null,
          status: "SUCCESS",
          message: "Salary revision created successfully",
        });
      } catch (error) {
        const employee = await SalaryHistoryRepository.findEmployee(
          record.employeeId,
        );

        results.push({
          salaryHistoryId: null,
          employeeId: record.employeeId,
          employeeCode: employee?.employeeCode ?? null,
          employeeName: employee?.name ?? null,
          status: "FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Salary revision failed",
        });
      }
    }

    return {
      success: true,
      message: "Bulk salary revisions processed",
      summary: buildSalaryHistoryBatchSummary(records.length, results),
      results,
    };
  }

  static async listSalaryHistory(
    employeeId: string,
    currentUserRole: Role,
    currentUserId: string,
    query: any,
  ) {
    const { page, limit, skip, take } = getPagination(query);
    const cacheKey = CacheService.buildKey(
      SALARY_HISTORY_READ_CACHE_PREFIX,
      employeeId,
      "list",
      currentUserRole,
      currentUserId,
      page,
      limit,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      return cached;
    }

    const [employee, histories, total] = await Promise.all([
      SalaryHistoryRepository.findEmployeeForRead(employeeId),
      SalaryHistoryRepository.listByEmployee(employeeId, { skip, take }),
      SalaryHistoryRepository.countByEmployee(employeeId),
    ]);

    if (!employee) {
      throw new Error("Employee not found");
    }

    this.ensureAllowedReadAccess(employee, currentUserRole, currentUserId);

    const result = {
      data: {
        employee,
        histories,
      },
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(cacheKey, result, SALARY_HISTORY_READ_CACHE_TTL);

    return result;
  }

  static async getCurrentSalary(
    employeeId: string,
    currentUserRole: Role,
    currentUserId: string,
  ) {
    const cacheKey = CacheService.buildKey(
      SALARY_HISTORY_READ_CACHE_PREFIX,
      employeeId,
      "current",
      currentUserRole,
      currentUserId,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      return cached;
    }

    const [employee, salary] = await Promise.all([
      SalaryHistoryRepository.findEmployeeForRead(employeeId),
      SalaryHistoryRepository.getCurrentSalary(employeeId),
    ]);

    if (!employee) {
      throw new Error("Employee not found");
    }

    this.ensureAllowedReadAccess(employee, currentUserRole, currentUserId);

    const result = {
      employee,
      salary,
    };

    void CacheService.set(cacheKey, result, SALARY_HISTORY_READ_CACHE_TTL);

    return result;
  }

  static async resolveSalary(
    employeeId: string,
    date: string,
    currentUserRole: Role,
    currentUserId: string,
  ) {
    const targetDate = new Date(date);

    if (Number.isNaN(targetDate.getTime())) {
      throw new Error("Invalid date format. Use YYYY-MM-DD or ISO date format");
    }
    const cacheKey = CacheService.buildKey(
      SALARY_HISTORY_READ_CACHE_PREFIX,
      employeeId,
      "resolve",
      currentUserRole,
      currentUserId,
      formatDate(targetDate),
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      return cached;
    }

    const [employee, salary] = await Promise.all([
      SalaryHistoryRepository.findEmployeeForRead(employeeId),
      SalaryHistoryRepository.resolveSalaryByDate(employeeId, targetDate),
    ]);

    if (!employee) {
      throw new Error("Employee not found");
    }

    this.ensureAllowedReadAccess(employee, currentUserRole, currentUserId);

    if (!salary) {
      throw new AppError("No salary history found for the selected date", 404);
    }

    const result = {
      employee,
      targetDate,
      salary,
    };

    void CacheService.set(cacheKey, result, SALARY_HISTORY_READ_CACHE_TTL);

    return result;
  }

  static async updateSalaryHistory(
    id: string,
    data: {
      salaryAmount?: number;
      effectiveFrom?: string;
      correctionReason: string;
    },
    authUser: SalaryHistoryAuthUser,
    actingUserId?: string | null,
  ) {
    const existing = await SalaryHistoryRepository.findById(id);

    if (!existing) {
      throw new Error("Salary history record not found");
    }

    this.ensureAllowedWriteAccess(existing.employee, authUser);

    let effectiveFrom: Date | undefined;

    if (data.effectiveFrom) {
      effectiveFrom = new Date(data.effectiveFrom);

      if (Number.isNaN(effectiveFrom.getTime())) {
        throw new Error("Invalid effectiveFrom date format");
      }

      ensureDateOnOrAfterJoining({
        date: effectiveFrom,
        joiningDate: existing.employee.joiningDate,
        action: "Salary history effective date",
      });

      const duplicate =
        await SalaryHistoryRepository.findByEmployeeAndEffectiveDate(
          existing.employeeId,
          effectiveFrom,
        );

      if (duplicate && duplicate.id !== id) {
        throw new Error(
          "Another salary history already exists for this employee on this effective date",
        );
      }
    }

    await assertSalaryHistoryNotLocked({
      employeeId: existing.employeeId,
      effectiveFrom: existing.effectiveFrom,
    });

    if (effectiveFrom) {
      await assertSalaryHistoryNotLocked({
        employeeId: existing.employeeId,
        effectiveFrom,
      });
    }

    const salaryHistory = await SalaryHistoryRepository.update(id, {
      ...(data.salaryAmount !== undefined && {
        salaryAmount: data.salaryAmount,
      }),
      ...(effectiveFrom && {
        effectiveFrom,
      }),
      updatedByUserId: actingUserId ?? null,
    });

    invalidateSalaryHistoryReadCaches(existing.employeeId);

    return salaryHistory;
  }

  static async deleteSalaryHistory(
    id: string,
    authUser: SalaryHistoryAuthUser,
    reason?: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new Error("Delete reason is required");
    }

    const existing = await SalaryHistoryRepository.findById(id);

    if (!existing) {
      throw new Error("Salary history record not found");
    }

    this.ensureAllowedWriteAccess(existing.employee, authUser);

    const histories = await SalaryHistoryRepository.listByEmployee(
      existing.employeeId,
    );

    if (histories.length <= 1) {
      throw new Error(
        "Cannot delete the only salary history record for this employee",
      );
    }

    await assertSalaryHistoryNotLocked({
      employeeId: existing.employeeId,
      effectiveFrom: existing.effectiveFrom,
    });

    const salaryHistory = await SalaryHistoryRepository.delete(id);

    invalidateSalaryHistoryReadCaches(existing.employeeId);

    return salaryHistory;
  }
}
