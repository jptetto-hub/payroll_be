import {
  AttendanceRequestType,
  AttendanceStatus,
  Prisma,
  RequestStatus,
  Role,
} from "@prisma/client";
import { AttendanceRequestRepository } from "./attendance-request.repository";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import { assertEmployeeInScope, resolveEmployeeScope } from "../../shared/utils/employee-scope.util";
import {
  assertAttendanceApprovalNotLocked,
  assertAttendanceRequestNotLocked,
} from "../../shared/payroll/payroll-lock.util";
import { CacheService } from "../../utils/cache";
import { getBusinessDate } from "../../shared/time/business-date.util";
import {
  isSelfServiceRole,
  tenantManagedRoles,
} from "../../shared/security/role-policy";
import { AppError } from "../../shared/utils/app-error";

const normalizeDate = (date: string) => {
  const parsed = new Date(`${date}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date format. Use YYYY-MM-DD");
  }

  return parsed;
};

const formatDate = (date: Date) => date.toISOString().slice(0, 10);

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

const ensureNotFutureDate = (date: Date) => {
  if (date > getBusinessDate()) {
    throw new Error("Future attendance request is not allowed");
  }
};

const ensureCurrentAttendanceWeek = (date: Date) => {
  const today = getBusinessDate();
  const day = today.getUTCDay() || 7;
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - day + 1);
  const saturday = new Date(monday);
  saturday.setUTCDate(monday.getUTCDate() + 5);

  if (date < monday || date > saturday) {
    throw new AppError(
      `Employee attendance requests are limited to the current week (${formatDate(monday)} to ${formatDate(saturday)})`,
      400,
    );
  }
};

const isSunday = (date: Date) => date.getUTCDay() === 0;

const ensureSundayRequestIsOtOnly = (
  attendanceDate: Date,
  item: {
    requestedCheckInTime?: string | null;
    requestedCheckOutTime?: string | null;
    requestedOtStartTime?: string | null;
    requestedOtEndTime?: string | null;
    requestedOtHours?: number | null;
  },
) => {
  if (!isSunday(attendanceDate)) {
    return;
  }

  const hasOt =
    Number(item.requestedOtHours ?? 0) > 0 ||
    Boolean(
      (item.requestedOtStartTime || item.requestedCheckInTime) &&
        (item.requestedOtEndTime || item.requestedCheckOutTime),
    );

  if (!hasOt) {
    throw new Error(
      "Sunday attendance is skipped. Submit OT start/end or OT hours only for Sunday.",
    );
  }
};

const parseOptionalDate = (value?: string) => {
  if (!value) return undefined;

  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date format. Use YYYY-MM-DD");
  }

  return parsed;
};

const parseOptionalDateTime = (value?: string | null) => {
  if (!value) return null;

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date-time value");
  }

  return parsed;
};

const hasRequestedOtChange = (item: {
  requestedCheckInTime?: string | null;
  requestedCheckOutTime?: string | null;
  requestedOtStartTime?: string | null;
  requestedOtEndTime?: string | null;
  requestedOtHours?: number | null;
  requestedOtManualOverride?: boolean;
}) =>
  Boolean(
    item.requestedCheckInTime ||
      item.requestedCheckOutTime ||
      item.requestedOtStartTime ||
      item.requestedOtEndTime ||
      item.requestedOtHours !== undefined ||
      item.requestedOtManualOverride !== undefined,
  );

const requestHasOtChange = (request: {
  requestedCheckInTime?: Date | null;
  requestedCheckOutTime?: Date | null;
  requestedOtStartTime?: Date | null;
  requestedOtEndTime?: Date | null;
  requestedOtHours?: unknown;
  requestedOtManualOverride?: boolean | null;
}) =>
  Boolean(
    request.requestedCheckInTime ||
      request.requestedCheckOutTime ||
      request.requestedOtStartTime ||
      request.requestedOtEndTime ||
      request.requestedOtHours !== null ||
      request.requestedOtManualOverride,
  );

const groupByStatus = (requests: any[]) => {
  return {
    pending: requests.filter((item) => item.status === "PENDING"),
    approved: requests.filter((item) => item.status === "APPROVED"),
    rejected: requests.filter((item) => item.status === "REJECTED"),
  };
};

const countRequestedStatus = (requests: any[]) => {
  return {
    present: requests.filter((item) => item.requestedStatus === "PRESENT")
      .length,
    absent: requests.filter((item) => item.requestedStatus === "ABSENT").length,
    halfDay: requests.filter((item) => item.requestedStatus === "HALF_DAY")
      .length,
  };
};

const countGroupedStatus = (requests: any[], status: RequestStatus) =>
  Number(
    requests.find((item) => item.status === status)?._count ?? 0,
  );

const attendanceKey = (employeeId: string, date: Date) =>
  `${employeeId}_${formatDate(date)}`;

const invalidateAttendanceCaches = () => {
  void Promise.all([
    CacheService.delByPattern("attendance-read:*"),
    CacheService.delByPattern("attendance-requests-read:*"),
    CacheService.delByPattern("dashboard:*"),
    CacheService.delByPattern("dashboard-summary:*"),
    CacheService.delByPattern("attendance-summary:*"),
  ]);
};

const attendanceRequestReadCacheKey = (
  section: string,
  ...parts: Array<string | number | undefined>
) => CacheService.buildKey("attendance-requests-read", section, ...parts);

const parseEmployeeIds = (employeeIds?: string) =>
  employeeIds
    ?.split(",")
    .map((item) => item.trim())
    .filter(Boolean) ?? [];

const getRequestEmployeeLabel = (request: any) => ({
  employeeId: request?.employeeId,
  employeeCode: request?.employee?.employeeCode ?? null,
  employeeName: request?.employee?.name ?? null,
});

type AttendanceRequestAuthUser = {
  id: string;
  role: Role;
  accessScopes?: Array<any>;
};

export class AttendanceRequestService {
  private static async ensureCanManageRequestForEmployee(
    employee: { id: string; role: Role },
    authUser: AttendanceRequestAuthUser,
  ) {
    if (isSelfServiceRole(authUser.role) && employee.id !== authUser.id) {
      throw new Error("You can manage only your own attendance requests");
    }

    if (
      !isSelfServiceRole(authUser.role) &&
      employee.role === Role.SUPER_ADMIN
    ) {
      throw new AppError(
        "Vendor identities do not have company attendance requests",
        403,
      );
    }
    if (employee.id === authUser.id) {
      throw new AppError("A user cannot approve or reject their own attendance request", 403);
    }
    await assertEmployeeInScope(authUser, employee.id);
  }

  static async createRequest(
    data: {
      requests: {
        attendanceDate: string;
        requestedStatus: AttendanceStatus;
        requestType: AttendanceRequestType;
        reason: string;
        requestedCheckInTime?: string | null;
        requestedCheckOutTime?: string | null;
        requestedOtStartTime?: string | null;
        requestedOtEndTime?: string | null;
        requestedOtHours?: number | null;
        requestedOtManualOverride?: boolean;
        requestedOtOverrideReason?: string | null;
      }[];
    },
    currentUser: AttendanceRequestAuthUser,
  ) {
    const employee = await AttendanceRequestRepository.findEmployee(
      currentUser.id,
    );

    if (!employee) {
      throw new Error("Employee not found");
    }

    if (employee.id !== currentUser.id) {
      throw new Error("You can create only your own attendance request");
    }

    if (employee.status !== "ACTIVE") {
      throw new Error("Inactive employee cannot create attendance request");
    }

    const seenDates = new Set<string>();

    for (const item of data.requests) {
      if (seenDates.has(item.attendanceDate)) {
        throw new Error(
          `Duplicate attendance date found: ${item.attendanceDate}`,
        );
      }

      seenDates.add(item.attendanceDate);
    }

    const normalizedDates = data.requests.map((item) =>
      normalizeDate(item.attendanceDate),
    );

    normalizedDates.forEach(ensureNotFutureDate);
    if (isSelfServiceRole(currentUser.role)) {
      normalizedDates.forEach(ensureCurrentAttendanceWeek);
    }
    normalizedDates.forEach((date) =>
      ensureDateOnOrAfterJoining({
        date,
        joiningDate: employee.joiningDate,
        action: "Attendance request date",
      }),
    );
    await Promise.all(
      normalizedDates.map((date) =>
        assertAttendanceRequestNotLocked(currentUser.id, date),
      ),
    );

    const pendingRequests =
      await AttendanceRequestRepository.findPendingRequestsByDates(
        currentUser.id,
        normalizedDates,
      );

    if (pendingRequests.length > 0) {
      const dates = pendingRequests
        .map((item) => item.attendanceDate.toISOString().slice(0, 10))
        .join(", ");

      throw new Error(
        `Pending attendance request already exists for: ${dates}`,
      );
    }

    const existingAttendances =
      await AttendanceRequestRepository.findAttendancesByDates(
        currentUser.id,
        normalizedDates,
      );
    const existingAttendanceMap = new Map(
      existingAttendances.map((attendance) => [
        attendanceKey(attendance.employeeId, attendance.date),
        attendance,
      ]),
    );
    const records = [];

    for (const item of data.requests) {
      const attendanceDate = normalizeDate(item.attendanceDate);
      ensureSundayRequestIsOtOnly(attendanceDate, item);

      const existingAttendance = existingAttendanceMap.get(
        attendanceKey(currentUser.id, attendanceDate),
      );

      if (
        item.requestType === AttendanceRequestType.ADD &&
        existingAttendance
      ) {
        throw new Error(
          `Attendance already exists for ${item.attendanceDate}. Use EDIT request`,
        );
      }

      if (
        item.requestType === AttendanceRequestType.EDIT &&
        !existingAttendance
      ) {
        throw new Error(
          `Attendance does not exist for ${item.attendanceDate}. Use ADD request`,
        );
      }

      if (
        item.requestType === AttendanceRequestType.EDIT &&
        existingAttendance?.status === item.requestedStatus &&
        !hasRequestedOtChange(item)
      ) {
        throw new Error(
          `Requested status is same as current attendance status for ${item.attendanceDate}`,
        );
      }

      records.push({
        employeeId: currentUser.id,
        attendanceDate,
        oldStatus: existingAttendance?.status ?? null,
        requestedStatus: item.requestedStatus,
        requestType: item.requestType,
        reason: item.reason,
        requestedById: currentUser.id,
        requestedCheckInTime: parseOptionalDateTime(item.requestedCheckInTime),
        requestedCheckOutTime: parseOptionalDateTime(item.requestedCheckOutTime),
        requestedOtStartTime: parseOptionalDateTime(item.requestedOtStartTime),
        requestedOtEndTime: parseOptionalDateTime(item.requestedOtEndTime),
        requestedOtHours: item.requestedOtHours ?? null,
        requestedOtManualOverride: item.requestedOtManualOverride ?? false,
        requestedOtOverrideReason: item.requestedOtOverrideReason ?? null,
      });
    }

    const result = await AttendanceRequestRepository.createMany(records);

    invalidateAttendanceCaches();

    return result;
  }

  static async myRequests(
    employeeId: string,
    query: {
      from?: string;
      to?: string;
      page?: string | number;
      limit?: string | number;
    },
  ) {
    const { page, limit, skip, take } = getPagination(query);
    const from = parseOptionalDate(query.from);
    const to = parseOptionalDate(query.to);

    if ((from && !to) || (!from && to)) {
      throw new Error("Both from and to dates are required");
    }

    if (from && to && from > to) {
      throw new Error("from date cannot be greater than to date");
    }

    const cacheKey = attendanceRequestReadCacheKey(
      "my",
      employeeId,
      query.from || "all",
      query.to || "all",
      page,
      limit,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) return cached;

    const [statusRows, rangeStatusRows, rangeRequests] = await Promise.all([
      AttendanceRequestRepository.myRequestStatusCounts(employeeId),
      AttendanceRequestRepository.myRequestRangeStatusCounts(
        employeeId,
        from,
        to,
      ),
      AttendanceRequestRepository.myRequestsWithFilter(
        employeeId,
        from,
        to,
        { skip, take },
      ),
    ]);

    const total = rangeStatusRows.reduce(
      (sum, item) => sum + Number(item._count ?? 0),
      0,
    );
    const rangeGrouped = groupByStatus(rangeRequests);

    const result = {
      data: {
        overallCount: {
          total: statusRows.reduce(
            (sum, item) => sum + Number(item._count ?? 0),
            0,
          ),
          pending: countGroupedStatus(statusRows, RequestStatus.PENDING),
          approved: countGroupedStatus(statusRows, RequestStatus.APPROVED),
          rejected: countGroupedStatus(statusRows, RequestStatus.REJECTED),
        },
        rangeCount: {
          total,
          pending: countGroupedStatus(rangeStatusRows, RequestStatus.PENDING),
          approved: countGroupedStatus(rangeStatusRows, RequestStatus.APPROVED),
          rejected: countGroupedStatus(rangeStatusRows, RequestStatus.REJECTED),
        },
        pending: rangeGrouped.pending,
        approved: rangeGrouped.approved,
        rejected: rangeGrouped.rejected,
      },
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(cacheKey, result, 30);

    return result;
  }

  static async pendingRequests(query: {
    employeeId?: string;
    employeeIds?: string;
    from?: string;
    to?: string;
    page?: string | number;
    limit?: string | number;
  }, authUser: { id: string; role: Role }) {
    const { page, limit, skip, take } = getPagination(query);
    const selectedEmployeeIds = parseEmployeeIds(query.employeeIds);
    const scopeEmployeeId = selectedEmployeeIds.length
      ? undefined
      : query.employeeId;
    const { employeeWhere } = resolveEmployeeScope({
      authUser,
      employeeId: scopeEmployeeId,
    });
    const from = parseOptionalDate(query.from);
    const to = parseOptionalDate(query.to);

    if ((from && !to) || (!from && to)) {
      throw new Error("Both from and to dates are required");
    }

    if (from && to && from > to) {
      throw new Error("from date cannot be greater than to date");
    }

    const filters: {
      employeeWhere?: Prisma.EmployeeWhereInput;
      employeeId?: string;
      employeeIds?: string[];
      from?: Date;
      to?: Date;
    } = {
      employeeWhere,
    };

    if (isSelfServiceRole(authUser.role)) {
      filters.employeeId = authUser.id;
      delete filters.employeeWhere;
    } else if (selectedEmployeeIds.length > 0) {
      filters.employeeIds = selectedEmployeeIds;
      if (!isSelfServiceRole(authUser.role)) {
        filters.employeeWhere = {
          ...(filters.employeeWhere ?? {}),
          role: { in: tenantManagedRoles },
        };
      }
    }

    if (from && to) {
      filters.from = from;
      filters.to = to;
    }

    const employeeScopeKey = selectedEmployeeIds.length
      ? selectedEmployeeIds.slice().sort().join(",")
      : query.employeeId || "scope";
    const cacheKey = attendanceRequestReadCacheKey(
      "pending",
      authUser.role,
      authUser.id,
      employeeScopeKey,
      query.from || "all",
      query.to || "all",
      page,
      limit,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) return cached;

    const [overallPendingCount, rangeRequests, total] = await Promise.all([
      AttendanceRequestRepository.pendingRequestsAll(filters),
      AttendanceRequestRepository.pendingRequestsWithFilter(filters, {
        skip,
        take,
      }),
      AttendanceRequestRepository.countPendingRequestsWithFilter(filters),
    ]);

    const statusCounts = countRequestedStatus(rangeRequests);

    const result = {
      data: {
        overallPendingCount,
        employeePendingCount:
          selectedEmployeeIds.length || query.employeeId ? overallPendingCount : 0,
        employeeRangePendingCount: total,
        requestedStatusCounts: statusCounts,
        requests: rangeRequests,
      },
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(cacheKey, result, 30);

    return result;
  }

  static async decisionRequests(
    data: {
      requestIds: string[];
      action: "APPROVE" | "REJECT";
      rejectionReason?: string;
    },
    authUser: AttendanceRequestAuthUser,
  ) {
    const results: Array<{
      id?: string;
      requestId?: string;
      employeeId?: string;
      employeeCode?: string | null;
      employeeName?: string | null;
      status: "SUCCESS" | "SKIPPED" | "FAILED";
      message: string;
    }> = [];
    const seen = new Set<string>();
    const uniqueIds: string[] = [];

    for (const requestId of data.requestIds) {
      if (seen.has(requestId)) {
        results.push({
          requestId,
          status: "SKIPPED",
          message: "Duplicate request selection skipped",
        });
        continue;
      }

      seen.add(requestId);
      uniqueIds.push(requestId);
    }

    if (data.action === "REJECT") {
      if (!data.rejectionReason || data.rejectionReason.trim().length < 5) {
        throw new Error("rejectionReason is required");
      }
    }

    const requests = await AttendanceRequestRepository.findManyByIds(uniqueIds);
    const requestMap = new Map(requests.map((request) => [request.id, request]));

    for (const requestId of uniqueIds) {
      const request = requestMap.get(requestId);

      if (!request) {
        results.push({
          requestId,
          status: "FAILED",
          message: "Attendance request not found",
        });
        continue;
      }

      const employeeLabel = getRequestEmployeeLabel(request);

      try {
        await this.ensureCanManageRequestForEmployee(request.employee, authUser);

        if (request.status !== RequestStatus.PENDING) {
          throw new Error("Only pending requests can be approved or rejected");
        }

        if (request.employee.status !== "ACTIVE") {
          throw new Error("Cannot process requests for inactive employees");
        }

        if (data.action === "REJECT") {
          await AttendanceRequestRepository.rejectRequest({
            requestId,
            approvedById: authUser.id,
            rejectionReason: data.rejectionReason!.trim(),
          });

          results.push({
            id: requestId,
            requestId,
            ...employeeLabel,
            status: "SUCCESS",
            message: "Attendance request rejected successfully",
          });
          continue;
        }

        await assertAttendanceApprovalNotLocked(
          request.employeeId,
          request.attendanceDate,
        );

        const currentAttendance = await AttendanceRequestRepository.findAttendance(
          request.employeeId,
          request.attendanceDate,
        );

        if (request.requestType === AttendanceRequestType.ADD && currentAttendance) {
          throw new Error(
            `Cannot approve ADD request because attendance already exists for ${formatDate(request.attendanceDate)}`,
          );
        }

        if (request.requestType === AttendanceRequestType.EDIT && !currentAttendance) {
          throw new Error(
            `Cannot approve EDIT request because attendance does not exist for ${formatDate(request.attendanceDate)}`,
          );
        }

        if (
          request.requestType === AttendanceRequestType.EDIT &&
          currentAttendance?.status === request.requestedStatus &&
          !requestHasOtChange(request)
        ) {
          throw new Error(
            `Cannot approve because requested status is already applied for ${formatDate(request.attendanceDate)}`,
          );
        }

        await AttendanceRequestRepository.approveRequest({
          requestId,
          approvedById: authUser.id,
          employeeId: request.employeeId,
          attendanceDate: request.attendanceDate,
          requestedStatus: request.requestedStatus,
          requestedCheckInTime: request.requestedCheckInTime,
          requestedCheckOutTime: request.requestedCheckOutTime,
          requestedOtStartTime: request.requestedOtStartTime,
          requestedOtEndTime: request.requestedOtEndTime,
          requestedOtHours:
            request.requestedOtHours === null
              ? null
              : Number(request.requestedOtHours ?? 0),
          requestedOtManualOverride: request.requestedOtManualOverride,
          requestedOtOverrideReason: request.requestedOtOverrideReason,
        });

        results.push({
          id: requestId,
          requestId,
          ...employeeLabel,
          status: "SUCCESS",
          message: "Attendance request approved successfully",
        });
      } catch (error) {
        results.push({
          id: requestId,
          requestId,
          ...employeeLabel,
          status: "FAILED",
          message: error instanceof Error ? error.message : "Request failed",
        });
      }
    }

    const summary = {
      totalSelected: data.requestIds.length,
      processed: results.filter((item) => item.status === "SUCCESS").length,
      skipped: results.filter((item) => item.status === "SKIPPED").length,
      failed: results.filter((item) => item.status === "FAILED").length,
    };

    if (summary.processed > 0) {
      invalidateAttendanceCaches();
    }

    return {
      success: summary.failed === 0,
      summary,
      results,
      count: summary.processed,
      updatedRequests: { count: summary.processed },
      attendanceResults: [],
    };
  }

  static async approveRequest(
    requestId: string,
    authUser: AttendanceRequestAuthUser,
  ) {
    const request = await AttendanceRequestRepository.findById(requestId);

    if (!request) {
      throw new Error("Attendance request not found");
    }

    await this.ensureCanManageRequestForEmployee(request.employee, authUser);

    if (request.status !== RequestStatus.PENDING) {
      throw new Error("Only pending request can be approved");
    }

    if (request.employee.status !== "ACTIVE") {
      throw new Error("Cannot approve request for inactive employee");
    }

    await assertAttendanceApprovalNotLocked(
      request.employeeId,
      request.attendanceDate,
    );

    const currentAttendance = await AttendanceRequestRepository.findAttendance(
      request.employeeId,
      request.attendanceDate,
    );

    if (
      request.requestType === AttendanceRequestType.ADD &&
      currentAttendance
    ) {
      throw new Error(
        "Cannot approve ADD request because attendance already exists",
      );
    }

    if (
      request.requestType === AttendanceRequestType.EDIT &&
      !currentAttendance
    ) {
      throw new Error(
        "Cannot approve EDIT request because attendance does not exist",
      );
    }

    if (
      request.requestType === AttendanceRequestType.EDIT &&
      currentAttendance?.status === request.requestedStatus &&
      !requestHasOtChange(request)
    ) {
      throw new Error(
        "Cannot approve because requested status is already applied",
      );
    }

    const result = await AttendanceRequestRepository.approveRequest({
      requestId,
      approvedById: authUser.id,
      employeeId: request.employeeId,
      attendanceDate: request.attendanceDate,
      requestedStatus: request.requestedStatus,
      requestedCheckInTime: request.requestedCheckInTime,
      requestedCheckOutTime: request.requestedCheckOutTime,
      requestedOtStartTime: request.requestedOtStartTime,
      requestedOtEndTime: request.requestedOtEndTime,
      requestedOtHours:
        request.requestedOtHours === null
          ? null
          : Number(request.requestedOtHours ?? 0),
      requestedOtManualOverride: request.requestedOtManualOverride,
      requestedOtOverrideReason: request.requestedOtOverrideReason,
    });

    invalidateAttendanceCaches();

    return result;
  }

  static async rejectRequest(
    requestId: string,
    authUser: AttendanceRequestAuthUser,
    rejectionReason: string,
  ) {
    const request = await AttendanceRequestRepository.findById(requestId);

    if (!request) {
      throw new Error("Attendance request not found");
    }

    await this.ensureCanManageRequestForEmployee(request.employee, authUser);

    if (request.status !== RequestStatus.PENDING) {
      throw new Error("Only pending request can be rejected");
    }

    const result = await AttendanceRequestRepository.rejectRequest({
      requestId,
      approvedById: authUser.id,
      rejectionReason,
    });

    invalidateAttendanceCaches();

    return result;
  }

  static async deleteOwnRequest(
    requestId: string,
    currentUser: AttendanceRequestAuthUser,
  ) {
    const request = await AttendanceRequestRepository.findById(requestId);

    if (!request) {
      throw new Error("Attendance request not found");
    }

    if (request.employeeId !== currentUser.id) {
      throw new Error("You can delete only your own attendance request");
    }

    if (request.status !== RequestStatus.PENDING) {
      throw new Error("Only pending request can be deleted");
    }

    const deletedRequest =
      await AttendanceRequestRepository.deleteOwnPendingRequest(requestId);

    invalidateAttendanceCaches();

    return deletedRequest;
  }
}
