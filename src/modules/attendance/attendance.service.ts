import {
  AttendanceStatus,
  AttendanceWorkflowStatus,
  Prisma,
  Role,
} from "@prisma/client";
import { AttendanceRepository } from "./attendance.repository";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import {
  buildCursorPaginationMeta,
  getCursorPagination,
} from "../../shared/utils/cursor-pagination.util";
import {
  assertAttendanceNotLocked,
  isAttendanceDateLockedByPayroll,
} from "../../shared/payroll/payroll-lock.util";
import { OvertimeService } from "../../services/overtime.service";
import { AppError } from "../../shared/utils/app-error";
import { CacheService } from "../../utils/cache";
import { getBusinessDate } from "../../shared/time/business-date.util";

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const invalidateAttendanceCaches = () => {
  void Promise.all([
    CacheService.delByPattern("attendance-read:*"),
    CacheService.delByPattern("attendance-requests-read:*"),
    CacheService.delByPattern("dashboard:*"),
    CacheService.delByPattern("dashboard-summary:*"),
    CacheService.delByPattern("attendance-summary:*"),
  ]);
};

const attendanceReadCacheKey = (
  section: string,
  ...parts: Array<string | number | undefined>
) => CacheService.buildKey("attendance-read", section, ...parts);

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
    throw new Error("Future attendance is not allowed");
  }
};

const isSunday = (date: Date) => date.getUTCDay() === 0;

const hasOtInput = (input: AttendanceOtInput) =>
  Number(input.otHours ?? 0) > 0 ||
  Boolean(input.otStartTime && input.otEndTime) ||
  Boolean(input.otEntries?.length);

const ensureSundayAttendanceIsOtOnly = (
  attendanceDate: Date,
  input: AttendanceOtInput,
  options?: { allowExplicitOtClear?: boolean },
) => {
  if (!isSunday(attendanceDate)) {
    return;
  }

  const explicitOtClear =
    options?.allowExplicitOtClear &&
    ((Array.isArray(input.otEntries) && input.otEntries.length === 0) ||
      (hasOwn(input, "otHours") &&
        Number(input.otHours ?? 0) === 0 &&
        !input.otStartTime &&
        !input.otEndTime &&
        !input.checkInTime &&
        !input.checkOutTime));

  if (explicitOtClear) {
    return;
  }

  if (!hasOtInput(input)) {
    throw new Error("Sunday attendance is skipped. Add OT hours only for Sunday.");
  }
};

const ensureValidRange = (fromDate: Date, toDate: Date) => {
  if (fromDate > toDate) {
    throw new Error("From date cannot be greater than To date");
  }

  const diffMs = toDate.getTime() - fromDate.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);

  if (diffDays > 366) {
    throw new Error("Date range cannot exceed 366 days");
  }
};

const ensureAllowedEmployeeAccess = (
  targetEmployeeRole: Role,
  currentUserRole: Role,
) => {
  if (currentUserRole === Role.ADMIN && targetEmployeeRole !== Role.USER) {
    throw new Error("ADMIN can manage attendance only for USER employees");
  }
};

type AttendanceOtInput = {
  checkInTime?: string | Date | null;
  checkOutTime?: string | Date | null;
  otStartTime?: string | Date | null;
  otEndTime?: string | Date | null;
  otEntries?: {
    startTime?: string | Date | null;
    endTime?: string | Date | null;
  }[];
  otHours?: number | null;
  otManualOverride?: boolean;
  otOverrideReason?: string | null;
  lateMinutes?: number;
};

const parseOptionalDateTime = (value?: string | Date | null) => {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid date-time value");
  }

  return parsed;
};

const buildAttendancePayload = async (
  attendanceDate: Date,
  input: AttendanceOtInput,
  settings?: any[],
) => {
  const checkInTime = parseOptionalDateTime(input.checkInTime);
  const checkOutTime = parseOptionalDateTime(input.checkOutTime);
  const otStartTime = parseOptionalDateTime(input.otStartTime);
  const otEndTime = parseOptionalDateTime(input.otEndTime);
  const otEntries = input.otEntries?.map((entry) => ({
    startTime: parseOptionalDateTime(entry.startTime),
    endTime: parseOptionalDateTime(entry.endTime),
  }));
  const setting = settings
    ? OvertimeService.resolveSettingFromList(settings, attendanceDate)
    : await OvertimeService.getSettingForDate(attendanceDate);
  const ot = await OvertimeService.calculateForAttendance({
    attendanceDate,
    checkInTime,
    checkOutTime,
    otStartTime,
    otEndTime,
    ...(otEntries !== undefined && { otEntries }),
    ...(input.otHours !== undefined && { otHours: input.otHours }),
    ...(input.otManualOverride !== undefined && {
      otManualOverride: input.otManualOverride,
    }),
    ...(input.otOverrideReason !== undefined && {
      otOverrideReason: input.otOverrideReason,
    }),
    setting,
  });
  const lateMinutes = Number(input.lateMinutes ?? 0);

  if (!Number.isInteger(lateMinutes) || lateMinutes < 0) {
    throw new Error("Late deduction must be a whole number of minutes");
  }

  if (lateMinutes > 0) {
    if (isSunday(attendanceDate)) {
      throw new Error("Late deduction cannot be added on a Sunday rest day");
    }

    const standardMinutes = Number(setting?.standardMinutes ?? 0);
    if (lateMinutes > standardMinutes) {
      throw new Error("Late deduction must be within the regular working hours");
    }
  }

  return {
    checkInTime,
    checkOutTime,
    ...ot,
    lateMinutes,
  };
};

const hasOwn = (value: object, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);

const attendanceKey = (employeeId: string, date: Date) =>
  `${employeeId}_${formatDate(date)}`;

const getDateBounds = (dates: Date[]) => ({
  minDate: new Date(Math.min(...dates.map((date) => date.getTime()))),
  maxDate: new Date(Math.max(...dates.map((date) => date.getTime()))),
});

const assertNotLockedFromPreloadedPayrolls = (
  employeeId: string,
  date: Date,
  payrolls: {
    employeeId: string;
    salaryType: "MONTHLY" | "WEEKLY";
    periodStart: Date;
    periodEnd: Date;
  }[],
) => {
  const locked = payrolls.some(
    (payroll) =>
      payroll.employeeId === employeeId &&
      isAttendanceDateLockedByPayroll(payroll, date),
  );

  if (locked) {
    throw new AppError(
      "Attendance is locked because payroll is already generated for this period. Cancel or recalculate payroll before editing.",
      400,
    );
  }
};

const getOrdinalDay = (day: number) => {
  if (day > 3 && day < 21) return `${day}th`;

  const suffix = ["th", "st", "nd", "rd"][day % 10] ?? "th";
  return `${day}${suffix}`;
};

const staleAttendanceError = () =>
  new AppError(
    "This attendance record was updated by another user. Please refresh and try again.",
    409,
  );

const duplicateAttendanceError = () =>
  new AppError(
    "Attendance already exists for this employee on this date",
    409,
  );

const assertWorkflowNotLocked = (attendance: { workflowStatus?: unknown }) => {
  if (attendance.workflowStatus === AttendanceWorkflowStatus.LOCKED) {
    throw new AppError(
      "Attendance is locked. Reopen it before editing.",
      400,
    );
  }
};

const formatMonth = (date: Date) =>
  date.toLocaleString("en-US", { month: "long", timeZone: "UTC" });

const formatDateRange = (start: Date, end: Date) => {
  const startDay = getOrdinalDay(start.getUTCDate());
  const endDay = getOrdinalDay(end.getUTCDate());
  const startMonth = formatMonth(start);
  const endMonth = formatMonth(end);

  if (start.getTime() === end.getTime()) {
    return `${startDay} of ${startMonth}`;
  }

  if (
    start.getUTCFullYear() === end.getUTCFullYear() &&
    start.getUTCMonth() === end.getUTCMonth()
  ) {
    return `${startDay} to ${endDay} of ${startMonth}`;
  }

  return `${startDay} of ${startMonth} to ${endDay} of ${endMonth}`;
};

const formatDateRanges = (dates: Date[]) => {
  const sortedDates = [...dates].sort((a, b) => a.getTime() - b.getTime());
  const ranges: string[] = [];

  let rangeStart = sortedDates[0];
  let previousDate = sortedDates[0];

  if (!rangeStart || !previousDate) {
    return "";
  }

  for (const date of sortedDates.slice(1)) {
    const diffDays = (date.getTime() - previousDate.getTime()) / MS_PER_DAY;

    if (diffDays === 1) {
      previousDate = date;
      continue;
    }

    ranges.push(formatDateRange(rangeStart, previousDate));
    rangeStart = date;
    previousDate = date;
  }

  ranges.push(formatDateRange(rangeStart, previousDate));

  if (ranges.length <= 1) {
    return ranges.join("");
  }

  return `${ranges.slice(0, -1).join(", ")} and ${ranges.at(-1)}`;
};

export class AttendanceService {
  static async list(query: any, currentUserRole: Role) {
    if (currentUserRole === Role.USER) {
      throw new Error("USER cannot list all attendance");
    }

    const fromDate = query.from ? normalizeDate(query.from) : undefined;
    const toDate = query.to ? normalizeDate(query.to) : undefined;

    if ((fromDate && !toDate) || (!fromDate && toDate)) {
      throw new Error("Both from and to dates are required");
    }

    if (fromDate && toDate) {
      ensureValidRange(fromDate, toDate);
    }

    if (!query.employeeId) {
      const { limit, cursor } = getCursorPagination(query);
      const attendance = await AttendanceRepository.list({
        take: limit + 1,
        ...(cursor && { cursor }),
        ...(query.status && { status: query.status }),
        ...(fromDate && { from: fromDate }),
        ...(toDate && { to: toDate }),
      });

      return buildCursorPaginationMeta(attendance, limit);
    }

    const { page, limit, skip, take } = getPagination(query);
    const [attendance, total] = await AttendanceRepository.listWithCount({
      skip,
      take,
      employeeId: query.employeeId,
      ...(query.status && { status: query.status }),
      ...(fromDate && { from: fromDate }),
      ...(toDate && { to: toDate }),
    });

    return {
      data: attendance,
      pagination: buildPaginationMeta(total, page, limit),
    };
  }

  static async createAttendance(
    data: {
      employeeId: string;
      date: string;
      status: AttendanceStatus;
    } & AttendanceOtInput,
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const employee = await AttendanceRepository.findEmployee(data.employeeId);

    if (!employee) {
      throw new Error("Employee not found");
    }

    if (employee.status !== "ACTIVE") {
      throw new Error("Cannot add attendance for inactive employee");
    }

    ensureAllowedEmployeeAccess(employee.role, currentUserRole);

    const attendanceDate = normalizeDate(data.date);
    ensureNotFutureDate(attendanceDate);
    ensureDateOnOrAfterJoining({
      date: attendanceDate,
      joiningDate: employee.joiningDate,
      action: "Attendance date",
    });
    await assertAttendanceNotLocked(data.employeeId, attendanceDate);
    ensureSundayAttendanceIsOtOnly(attendanceDate, data);

    const existing = await AttendanceRepository.findByEmployeeAndDate(
      data.employeeId,
      attendanceDate,
    );

    if (existing) {
      throw duplicateAttendanceError();
    }

    let attendance;

    try {
      attendance = await AttendanceRepository.create({
        employeeId: data.employeeId,
        date: attendanceDate,
        status: data.status,
        createdByUserId: actingUserId ?? null,
        updatedByUserId: actingUserId ?? null,
        approvedByUserId: actingUserId ?? null,
        approvedAt: new Date(),
        ...(await buildAttendancePayload(attendanceDate, data)),
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw duplicateAttendanceError();
      }

      throw error;
    }

    invalidateAttendanceCaches();

    return attendance;
  }

  static async bulkAttendance(
    records: ({
      employeeId: string;
      date: string;
      status: AttendanceStatus;
    } & AttendanceOtInput)[],
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const seen = new Set<string>();
    const normalizedInput: {
      employeeId: string;
      attendanceDate: Date;
      status: AttendanceStatus;
      input: AttendanceOtInput;
    }[] = [];
    const existingDatesByEmployee = new Map<
      string,
      { employeeCode: string; dates: Date[] }
    >();

    for (const record of records) {
      const key = `${record.employeeId}_${record.date}`;

      if (seen.has(key)) {
        throw new Error(
          `Duplicate attendance record in request body for employee ${record.employeeId} on ${record.date}`,
        );
      }

      seen.add(key);
      normalizedInput.push({
        employeeId: record.employeeId,
        attendanceDate: normalizeDate(record.date),
        status: record.status,
        input: record,
      });
    }

    const employeeIds = [
      ...new Set(normalizedInput.map((item) => item.employeeId)),
    ];
    const { minDate, maxDate } = getDateBounds(
      normalizedInput.map((item) => item.attendanceDate),
    );
    const [employees, existingAttendances, activePayrolls] = await Promise.all([
      AttendanceRepository.findEmployeesByIds(employeeIds),
      AttendanceRepository.findByEmployeeAndDates(
        normalizedInput.map((item) => ({
          employeeId: item.employeeId,
          date: item.attendanceDate,
        })),
      ),
      AttendanceRepository.findActivePayrollLocks({
        employeeIds,
        minDate,
        maxDate,
      }),
    ]);
    const employeeMap = new Map(
      employees.map((employee) => [employee.id, employee]),
    );
    const existingMap = new Map(
      existingAttendances.map((attendance) => [
        attendanceKey(attendance.employeeId, attendance.date),
        attendance,
      ]),
    );
    const recordsToCreate: typeof normalizedInput = [];

    for (const record of normalizedInput) {
      const employee = employeeMap.get(record.employeeId);

      if (!employee) {
        throw new Error(`Employee not found: ${record.employeeId}`);
      }

      if (employee.status !== "ACTIVE") {
        throw new Error(
          `Cannot mark attendance for inactive employee: ${employee.employeeCode}`,
        );
      }

      ensureAllowedEmployeeAccess(employee.role, currentUserRole);

      const attendanceDate = record.attendanceDate;
      ensureNotFutureDate(attendanceDate);
      ensureDateOnOrAfterJoining({
        date: attendanceDate,
        joiningDate: employee.joiningDate,
        action: `Attendance date for ${employee.employeeCode}`,
      });
      assertNotLockedFromPreloadedPayrolls(
        record.employeeId,
        attendanceDate,
        activePayrolls,
      );
      ensureSundayAttendanceIsOtOnly(attendanceDate, record.input);

      const existing = existingMap.get(
        attendanceKey(record.employeeId, attendanceDate),
      );

      if (existing) {
        const existingDates = existingDatesByEmployee.get(record.employeeId);

        if (existingDates) {
          existingDates.dates.push(attendanceDate);
        } else {
          existingDatesByEmployee.set(record.employeeId, {
            employeeCode: employee.employeeCode,
            dates: [attendanceDate],
          });
        }
      } else {
        recordsToCreate.push(record);
      }
    }

    const settings =
      recordsToCreate.length > 0
        ? await OvertimeService.getSettingsForDateRange(minDate, maxDate)
        : [];
    const createPayloads = await Promise.all(
      recordsToCreate.map(async (record) => ({
        employeeId: record.employeeId,
        date: record.attendanceDate,
        status: record.status,
        createdByUserId: actingUserId ?? null,
        updatedByUserId: actingUserId ?? null,
        approvedByUserId: actingUserId ?? null,
        approvedAt: new Date(),
        ...(await buildAttendancePayload(
          record.attendanceDate,
          record.input,
          settings,
        )),
      })),
    );
    let results: any[] = [];

    try {
      results =
        createPayloads.length > 0
          ? await AttendanceRepository.createMany(createPayloads)
          : [];
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw duplicateAttendanceError();
      }

      throw error;
    }

    if (results.length > 0) {
      invalidateAttendanceCaches();
    }

    const conflicts = [...existingDatesByEmployee.values()].map(
      (item) => `${item.employeeCode}: ${formatDateRanges(item.dates)}`,
    );
    const conflictMessage =
      conflicts.length > 0
        ? `Attendance already exists for ${conflicts.join("; ")}`
        : null;

    return {
      createdCount: results.length,
      skippedCount: normalizedInput.length - results.length,
      records: results,
      conflictMessage,
      conflicts,
    };
  }

  static async listByEmployee(
    employeeId: string,
    currentUserRole: Role,
    currentUserId: string,
    query: any,
  ) {
    if (currentUserRole === Role.USER && employeeId !== currentUserId) {
      throw new Error("USER can view only own attendance");
    }

    const { page, limit, skip, take } = getPagination(query);
    const cacheKey = attendanceReadCacheKey(
      "employee",
      employeeId,
      page,
      limit,
    );
    if (currentUserRole !== Role.USER) {
      const employee =
        await AttendanceRepository.findEmployeeForRead(employeeId);

      if (!employee) {
        throw new Error("Employee not found");
      }

      ensureAllowedEmployeeAccess(employee.role, currentUserRole);
    }

    const cached = await CacheService.get<any>(cacheKey);

    if (cached) return cached;

    const [attendance, total] = await Promise.all([
      AttendanceRepository.listByEmployee(employeeId, { skip, take }),
      AttendanceRepository.countByEmployee(employeeId),
    ]);

    const result = {
      data: attendance,
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(cacheKey, result, 30);

    return result;
  }

  static async listByRange(
    employeeId: string,
    from: string,
    to: string,
    authUser: { id: string; role: Role },
    query: any,
  ) {
    if (authUser.role === Role.USER && employeeId !== authUser.id) {
      throw new Error("USER can view only own attendance");
    }

    const fromDate = normalizeDate(from);
    const toDate = normalizeDate(to);

    ensureValidRange(fromDate, toDate);

    const { page, limit, skip, take } = getPagination(query);
    const cacheKey = attendanceReadCacheKey(
      "range",
      employeeId,
      formatDate(fromDate),
      formatDate(toDate),
      page,
      limit,
    );
    if (authUser.role !== Role.USER) {
      const employee =
        await AttendanceRepository.findEmployeeForRead(employeeId);

      if (!employee) {
        throw new Error("Employee not found");
      }

      ensureAllowedEmployeeAccess(employee.role, authUser.role);
    }

    const cached = await CacheService.get<any>(cacheKey);

    if (cached) return cached;

    const [attendanceRecords, total, requests] = await Promise.all([
      AttendanceRepository.listByRange(employeeId, fromDate, toDate, {
        skip,
        take,
      }),
      AttendanceRepository.countByRange(employeeId, fromDate, toDate),
      AttendanceRepository.listLatestRequestsByRange(
        employeeId,
        fromDate,
        toDate,
      ),
    ]);

    const latestRequestMap = new Map<string, any>();

    for (const request of requests) {
      const key = `${request.employeeId}_${request.attendanceDate.toISOString().slice(0, 10)}`;

      if (!latestRequestMap.has(key)) {
        latestRequestMap.set(key, request);
      }
    }

    const data = attendanceRecords.map((attendance) => {
      const key = `${attendance.employeeId}_${attendance.date.toISOString().slice(0, 10)}`;
      const latestRequest = latestRequestMap.get(key);

      return {
        ...attendance,
        adminApprovalStatus: latestRequest
          ? latestRequest.status
          : "ADMIN_ATTENDANCE",
        latestAttendanceRequest: latestRequest ?? null,
      };
    });

    const result = {
      data,
      pagination: buildPaginationMeta(total, page, limit),
      rangeSummary: {
        from: formatDate(fromDate),
        to: formatDate(toDate),
        returnedRecords: data.length,
        totalRecords: total,
        page,
        limit,
      },
    };

    void CacheService.set(cacheKey, result, 30);

    return result;
  }

  static async updateAttendance(
    id: string,
    data: { status: AttendanceStatus; version?: number } & AttendanceOtInput,
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);
    assertWorkflowNotLocked(attendance as any);

    ensureNotFutureDate(attendance.date);
    ensureDateOnOrAfterJoining({
      date: attendance.date,
      joiningDate: attendance.employee.joiningDate,
      action: "Attendance date",
    });
    await assertAttendanceNotLocked(attendance.employeeId, attendance.date);
    ensureSundayAttendanceIsOtOnly(attendance.date, {
      checkInTime: hasOwn(data, "checkInTime")
        ? data.checkInTime
        : (attendance as any).checkInTime,
      checkOutTime: hasOwn(data, "checkOutTime")
        ? data.checkOutTime
        : (attendance as any).checkOutTime,
      otStartTime: hasOwn(data, "otStartTime")
        ? data.otStartTime
        : (attendance as any).otStartTime,
      otEndTime: hasOwn(data, "otEndTime")
        ? data.otEndTime
        : (attendance as any).otEndTime,
      otEntries: hasOwn(data, "otEntries")
        ? data.otEntries
        : ((attendance as any).otBreakdown as any)?.entries,
      otHours: hasOwn(data, "otHours") && data.otHours !== undefined
        ? data.otHours
        : Number((attendance as any).otHours ?? 0),
    }, { allowExplicitOtClear: true });

    const updatedAttendance = await AttendanceRepository.updateWithVersion({
      id,
      expectedVersion: data.version,
      data: {
        status: data.status,
        updatedByUserId: actingUserId ?? null,
        workflowStatus:
          (attendance as any).workflowStatus === AttendanceWorkflowStatus.LOCKED
            ? AttendanceWorkflowStatus.LOCKED
            : AttendanceWorkflowStatus.APPROVED,
        ...(await buildAttendancePayload(attendance.date, {
          checkInTime: hasOwn(data, "checkInTime")
            ? data.checkInTime
            : (attendance as any).checkInTime,
          checkOutTime: hasOwn(data, "checkOutTime")
            ? data.checkOutTime
            : (attendance as any).checkOutTime,
          otStartTime: hasOwn(data, "otStartTime")
            ? data.otStartTime
            : (attendance as any).otStartTime,
          otEndTime: hasOwn(data, "otEndTime")
            ? data.otEndTime
            : (attendance as any).otEndTime,
          otEntries: hasOwn(data, "otEntries")
            ? data.otEntries
            : ((attendance as any).otBreakdown as any)?.entries,
          otHours: hasOwn(data, "otHours") && data.otHours !== undefined
            ? data.otHours
            : Number((attendance as any).otHours ?? 0),
          otManualOverride:
            data.otManualOverride ?? (attendance as any).otManualOverride ?? false,
          otOverrideReason:
            hasOwn(data, "otOverrideReason")
              ? data.otOverrideReason
              : (attendance as any).otOverrideReason ?? null,
          lateMinutes: hasOwn(data, "lateMinutes")
            ? data.lateMinutes
            : Number((attendance as any).lateMinutes ?? 0),
        })),
      },
    });

    if (!updatedAttendance) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updatedAttendance;
  }

  static async approveAttendance(
    id: string,
    data: { version?: number; reason?: string },
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);

    const updated = await AttendanceRepository.updateWorkflow({
      id,
      expectedVersion: data.version,
      workflowStatus: AttendanceWorkflowStatus.APPROVED,
      data: {
        approvedByUserId: actingUserId ?? null,
        approvedAt: new Date(),
        rejectedByUserId: null,
        rejectedAt: null,
        rejectionReason: null,
        updatedByUserId: actingUserId ?? null,
      },
    });

    if (!updated) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updated;
  }

  static async rejectAttendance(
    id: string,
    data: { version?: number; reason?: string },
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);
    assertWorkflowNotLocked(attendance as any);
    await assertAttendanceNotLocked(attendance.employeeId, attendance.date);

    const updated = await AttendanceRepository.updateWorkflow({
      id,
      expectedVersion: data.version,
      workflowStatus: AttendanceWorkflowStatus.REJECTED,
      data: {
        rejectedByUserId: actingUserId ?? null,
        rejectedAt: new Date(),
        rejectionReason: data.reason ?? null,
        updatedByUserId: actingUserId ?? null,
      },
    });

    if (!updated) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updated;
  }

  static async lockAttendance(
    id: string,
    data: { version?: number; reason?: string },
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);

    const updated = await AttendanceRepository.updateWorkflow({
      id,
      expectedVersion: data.version,
      workflowStatus: AttendanceWorkflowStatus.LOCKED,
      data: {
        lockedByUserId: actingUserId ?? null,
        lockedAt: new Date(),
        updatedByUserId: actingUserId ?? null,
      },
    });

    if (!updated) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updated;
  }

  static async reopenAttendance(
    id: string,
    data: { version?: number; reason?: string },
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);
    await assertAttendanceNotLocked(attendance.employeeId, attendance.date);

    const updated = await AttendanceRepository.updateWorkflow({
      id,
      expectedVersion: data.version,
      workflowStatus: AttendanceWorkflowStatus.APPROVED,
      data: {
        lockedByUserId: null,
        lockedAt: null,
        updatedByUserId: actingUserId ?? null,
      },
    });

    if (!updated) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updated;
  }

  static async deleteAttendance(id: string, currentUserRole: Role) {
    if (currentUserRole !== Role.SUPER_ADMIN) {
      throw new Error("Only SUPER_ADMIN can delete attendance");
    }

    const attendance = await AttendanceRepository.findById(id);

    if (!attendance) {
      throw new Error("Attendance record not found");
    }

    await assertAttendanceNotLocked(attendance.employeeId, attendance.date);
    assertWorkflowNotLocked(attendance as any);

    const deletedAttendance = await AttendanceRepository.delete(id);

    invalidateAttendanceCaches();

    return deletedAttendance;
  }

  static async bulkUpdateAttendance(
    records: ({
      attendanceId: string;
      status: AttendanceStatus;
      reason: string;
      version?: number;
    } & AttendanceOtInput)[],
    currentUserRole: Role,
    actingUserId?: string | null,
  ) {
    const seen = new Set<string>();
    const normalizedRecords: ({
      attendanceId: string;
      status: AttendanceStatus;
    } & Awaited<ReturnType<typeof buildAttendancePayload>>)[] = [];

    for (const record of records) {
      if (seen.has(record.attendanceId)) {
        throw new Error(
          `Duplicate attendanceId in request: ${record.attendanceId}`,
        );
      }

      seen.add(record.attendanceId);
    }

    const attendanceIds = records.map((record) => record.attendanceId);
    const attendances =
      await AttendanceRepository.findManyByIdsForWrite(attendanceIds);
    const attendanceMap = new Map(
      attendances.map((attendance) => [attendance.id, attendance]),
    );
    const missingId = attendanceIds.find((id) => !attendanceMap.has(id));

    if (missingId) {
      throw new Error(`Attendance record not found: ${missingId}`);
    }

    const { minDate, maxDate } = getDateBounds(
      attendances.map((attendance) => attendance.date),
    );
    const employeeIds = [
      ...new Set(attendances.map((attendance) => attendance.employeeId)),
    ];
    const [activePayrolls, settings] = await Promise.all([
      AttendanceRepository.findActivePayrollLocks({
        employeeIds,
        minDate,
        maxDate,
      }),
      OvertimeService.getSettingsForDateRange(minDate, maxDate),
    ]);

    const payloadPromises = records.map(async (record) => {
      const attendance = attendanceMap.get(record.attendanceId)!;

      ensureAllowedEmployeeAccess(attendance.employee.role, currentUserRole);
      assertWorkflowNotLocked(attendance as any);
      ensureNotFutureDate(attendance.date);
      ensureDateOnOrAfterJoining({
        date: attendance.date,
        joiningDate: attendance.employee.joiningDate,
        action: "Attendance date",
      });
      assertNotLockedFromPreloadedPayrolls(
        attendance.employeeId,
        attendance.date,
        activePayrolls,
      );
      ensureSundayAttendanceIsOtOnly(attendance.date, {
        checkInTime: hasOwn(record, "checkInTime")
          ? record.checkInTime
          : (attendance as any).checkInTime,
        checkOutTime: hasOwn(record, "checkOutTime")
          ? record.checkOutTime
          : (attendance as any).checkOutTime,
        otStartTime: hasOwn(record, "otStartTime")
          ? record.otStartTime
          : (attendance as any).otStartTime,
        otEndTime: hasOwn(record, "otEndTime")
          ? record.otEndTime
          : (attendance as any).otEndTime,
        otEntries: hasOwn(record, "otEntries")
          ? record.otEntries
          : ((attendance as any).otBreakdown as any)?.entries,
        otHours: hasOwn(record, "otHours") && record.otHours !== undefined
          ? record.otHours
          : Number((attendance as any).otHours ?? 0),
      }, { allowExplicitOtClear: true });

      return {
        attendanceId: record.attendanceId,
        status: record.status,
        version: record.version,
        updatedByUserId: actingUserId ?? null,
        ...(await buildAttendancePayload(
          attendance.date,
          {
            checkInTime: hasOwn(record, "checkInTime")
              ? record.checkInTime
              : (attendance as any).checkInTime,
            checkOutTime: hasOwn(record, "checkOutTime")
              ? record.checkOutTime
              : (attendance as any).checkOutTime,
            otStartTime: hasOwn(record, "otStartTime")
              ? record.otStartTime
              : (attendance as any).otStartTime,
            otEndTime: hasOwn(record, "otEndTime")
              ? record.otEndTime
              : (attendance as any).otEndTime,
            otEntries: hasOwn(record, "otEntries")
              ? record.otEntries
              : ((attendance as any).otBreakdown as any)?.entries,
            otHours: hasOwn(record, "otHours") && record.otHours !== undefined
              ? record.otHours
              : Number((attendance as any).otHours ?? 0),
            otManualOverride:
              record.otManualOverride ??
              (attendance as any).otManualOverride ??
              false,
            otOverrideReason:
              hasOwn(record, "otOverrideReason")
                ? record.otOverrideReason
                : (attendance as any).otOverrideReason ?? null,
            lateMinutes: hasOwn(record, "lateMinutes")
              ? record.lateMinutes
              : Number((attendance as any).lateMinutes ?? 0),
          },
          settings,
        )),
      };
    });

    normalizedRecords.push(...(await Promise.all(payloadPromises)));

    const updatedAttendances =
      await AttendanceRepository.updateMany(normalizedRecords);

    if (updatedAttendances.length !== normalizedRecords.length) {
      throw staleAttendanceError();
    }

    invalidateAttendanceCaches();

    return updatedAttendances;
  }

  static async bulkDeleteAttendance(
    attendanceIds: string[],
    currentUserRole: Role,
    reason: string,
  ) {
    if (currentUserRole !== Role.SUPER_ADMIN) {
      throw new Error("Only SUPER_ADMIN can bulk delete attendance");
    }

    if (!reason || reason.trim().length < 5) {
      throw new Error("Delete reason is required");
    }

    const seen = new Set<string>();

    for (const attendanceId of attendanceIds) {
      if (seen.has(attendanceId)) {
        throw new Error(`Duplicate attendanceId in request: ${attendanceId}`);
      }

      seen.add(attendanceId);
    }

    const attendances =
      await AttendanceRepository.findManyByIdsForWrite(attendanceIds);

    if (attendances.length !== attendanceIds.length) {
      const attendanceMap = new Map(
        attendances.map((attendance) => [attendance.id, attendance]),
      );
      const missingId = attendanceIds.find((id) => !attendanceMap.has(id));

      throw new Error(`Attendance record not found: ${missingId}`);
    }

    const { minDate, maxDate } = getDateBounds(
      attendances.map((attendance) => attendance.date),
    );
    const activePayrolls = await AttendanceRepository.findActivePayrollLocks({
      employeeIds: [
        ...new Set(attendances.map((attendance) => attendance.employeeId)),
      ],
      minDate,
      maxDate,
    });

    for (const attendance of attendances) {
      assertWorkflowNotLocked(attendance as any);
      assertNotLockedFromPreloadedPayrolls(
        attendance.employeeId,
        attendance.date,
        activePayrolls,
      );
    }

    await AttendanceRepository.deleteMany(attendanceIds);

    invalidateAttendanceCaches();

    return attendances;
  }
}
