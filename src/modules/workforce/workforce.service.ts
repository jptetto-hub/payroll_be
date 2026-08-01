import { AccessScopeType, PayrollStatus, Prisma, Role } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";
import { AppError } from "../../shared/utils/app-error";
import { SettingsService } from "../settings/settings.service";
import { CacheService } from "../../utils/cache";
import { LeaveAccrualService } from "./leave-accrual.service";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { getBusinessDate } from "../../shared/time/business-date.util";

dayjs.extend(utc);
dayjs.extend(timezone);

type Actor = { id: string; employeeId?: string; appUserId?: string | null; role: Role };
const adminRoles = new Set<Role>([Role.ADMIN, Role.SUPER_ADMIN]);

const scopeWhere = async (actor: Actor) => {
  if (adminRoles.has(actor.role)) return {};
  if (actor.role === Role.EMPLOYEE_USER) return { id: actor.employeeId || actor.id };
  if (!actor.appUserId) return { id: "__none__" };
  const scopes = await readPrisma.appUserScopeAssignment.findMany({ where: { userId: actor.appUserId } });
  if (!scopes.length || scopes.some((scope) => scope.scopeType === AccessScopeType.COMPANY)) return {};
  const clauses = scopes.map((scope) => {
    if (scope.scopeType === AccessScopeType.BRANCH) return { branchId: scope.scopeId };
    if (scope.scopeType === AccessScopeType.DEPARTMENT) return { departmentId: scope.scopeId };
    if (scope.scopeType === AccessScopeType.LOCATION) return { locationId: scope.scopeId };
    return { id: actor.employeeId || actor.id };
  });
  return { OR: clauses };
};

const assertEmployeeVisible = async (employeeId: string, actor: Actor) => {
  const employee = await readPrisma.employee.findFirst({ where: { id: employeeId, ...(await scopeWhere(actor)) }, select: { id: true } });
  if (!employee) throw new AppError("Employee is outside your assigned organization scope", 403);
};

export class WorkforceService {
  static async overview(actor: Actor) {
    const settings = await SettingsService.getSystemSettingCached();
    const employeeWhere = await scopeWhere(actor);
    const [branches, locations, shifts, holidays, leaveTypes, employeesInScope] = await Promise.all([
      readPrisma.branch.findMany({ orderBy: { name: "asc" } }),
      readPrisma.workLocation.findMany({ include: { branch: { select: { id: true, code: true, name: true } } }, orderBy: { name: "asc" } }),
      readPrisma.shift.findMany({ orderBy: { name: "asc" } }),
      readPrisma.holiday.findMany({ where: { date: { gte: new Date(new Date().getFullYear(), 0, 1) } }, orderBy: { date: "asc" }, take: 250 }),
      readPrisma.leaveType.findMany({ orderBy: { name: "asc" } }),
      readPrisma.employee.count({ where: employeeWhere }),
    ]);
    return { branches, locations, shifts, holidays, leaveTypes, employeesInScope, features: { leaveManagementEnabled: settings.leaveManagementEnabled, biometricIntegrationEnabled: settings.biometricIntegrationEnabled } };
  }

  static createBranch(data: any) { return prisma.branch.create({ data: { ...data, code: data.code.toUpperCase() } }); }
  static createLocation(data: any) { return prisma.workLocation.create({ data: { ...data, code: data.code.toUpperCase() } }); }
  static createShift(data: any) { return prisma.shift.create({ data: { ...data, code: data.code.toUpperCase() } }); }
  static createHoliday(data: any) { return prisma.holiday.create({ data }); }
  static createLeaveType(data: any) { return prisma.leaveType.create({ data: { ...data, code: data.code.toUpperCase() } }); }

  static async assignShift(data: any, actor: Actor) {
    for (const employeeId of data.employeeIds) await assertEmployeeVisible(employeeId, actor);
    const result = await prisma.$transaction(data.employeeIds.map((employeeId: string) => prisma.shiftAssignment.create({ data: { employeeId, shiftId: data.shiftId, effectiveFrom: data.effectiveFrom, effectiveTo: data.effectiveTo } })));
    return { assigned: result.length };
  }

  static async listLeaveRequests(actor: Actor, status?: string) {
    const employeeWhere = await scopeWhere(actor);
    return readPrisma.leaveRequest.findMany({
      where: { employee: employeeWhere, ...(status && { status: status as any }) },
      include: { employee: { select: { id: true, employeeCode: true, name: true } }, leaveType: true },
      orderBy: { createdAt: "desc" }, take: 500,
    });
  }

  static async listLeaveBalances(actor: Actor, requestedEmployeeId?: string) {
    const employeeId = requestedEmployeeId || actor.employeeId || actor.id;
    await assertEmployeeVisible(employeeId, actor);
    await LeaveAccrualService.ensureForEmployee(employeeId, new Date());
    const balances = await readPrisma.leaveBalance.findMany({
      where: { employeeId, year: new Date().getUTCFullYear() },
      include: { leaveType: true },
      orderBy: { leaveType: { name: "asc" } },
    });
    return balances.map((balance) => ({
      ...balance,
      available: LeaveAccrualService.available(balance),
    }));
  }

  static runLeaveAccrual(asOf?: Date) {
    return LeaveAccrualService.run(asOf || new Date());
  }

  static async adjustLeaveBalance(data: any, actor: Actor) {
    await assertEmployeeVisible(data.employeeId, actor);
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    if (data.year > currentYear) {
      throw new AppError("Future-year leave balances cannot be adjusted", 400);
    }
    const accrualAsOf =
      data.year === currentYear
        ? now
        : new Date(Date.UTC(data.year, 11, 31, 23, 59, 59, 999));
    await LeaveAccrualService.ensureForEmployee(
      data.employeeId,
      accrualAsOf,
    );
    const balance = await prisma.leaveBalance.update({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId: data.employeeId,
          leaveTypeId: data.leaveTypeId,
          year: data.year,
        },
      },
      data: { adjusted: { increment: data.days } },
      include: { leaveType: true },
    });
    return {
      ...balance,
      available: LeaveAccrualService.available(balance),
      adjustmentReason: data.reason,
    };
  }

  static async requestLeave(data: any, actor: Actor) {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings.leaveManagementEnabled) throw new AppError("Leave management is disabled", 409);
    const employeeId = data.employeeId || actor.employeeId || actor.id;
    await assertEmployeeVisible(employeeId, actor);
    if (data.toDate < data.fromDate) throw new AppError("Leave end date must be on or after start date", 400);
    if (data.fromDate.getUTCFullYear() !== data.toDate.getUTCFullYear()) {
      throw new AppError("Submit separate leave requests for each calendar year", 400);
    }
    const overlap = await readPrisma.leaveRequest.findFirst({
      where: {
        employeeId,
        status: { in: ["PENDING", "APPROVED"] },
        fromDate: { lte: data.toDate },
        toDate: { gte: data.fromDate },
      },
      select: { id: true },
    });
    if (overlap) throw new AppError("An active leave request already overlaps this date range", 409);
    return prisma.leaveRequest.create({ data: { ...data, employeeId } });
  }

  static async reviewLeave(id: string, data: any, actor: Actor) {
    const request = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { leaveType: true },
    });
    if (!request) throw new AppError("Leave request not found", 404);
    await assertEmployeeVisible(request.employeeId, actor);
    if ((actor.employeeId || actor.id) === request.employeeId) {
      throw new AppError("A user cannot review their own leave request", 403);
    }
    if (request.status !== "PENDING") throw new AppError("Leave request is already reviewed", 409);
    const payroll = await readPrisma.payroll.findFirst({
      where: {
        employeeId: request.employeeId,
        periodStart: { lte: request.toDate },
        periodEnd: { gte: request.fromDate },
        status: {
          in: [
            PayrollStatus.GENERATED,
            PayrollStatus.APPROVED,
            PayrollStatus.PAID,
          ],
        },
      },
      select: { id: true },
    });
    if (payroll) {
      throw new AppError(
        "Leave overlaps locked payroll. Cancel the payroll before reviewing this request.",
        409,
      );
    }

    if (data.status === "APPROVED") {
      await LeaveAccrualService.ensureForEmployee(request.employeeId, request.toDate);
    }

    return prisma.$transaction(async (tx) => {
      let paidDays = 0;
      let lopDays = 0;
      const requestedDays = Number(request.days);
      const year = request.fromDate.getUTCFullYear();

      if (data.status === "APPROVED") {
        const balance = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveTypeId_year: {
              employeeId: request.employeeId,
              leaveTypeId: request.leaveTypeId,
              year,
            },
          },
        });
        const availableDays = balance
          ? Math.max(LeaveAccrualService.available(balance), 0)
          : 0;

        if (request.leaveType.paid) {
          paidDays = Math.min(requestedDays, availableDays);
          lopDays = Math.max(requestedDays - paidDays, 0);
          if (lopDays > 0 && !request.leaveType.lopWhenExhausted) {
            throw new AppError(
              `Insufficient ${request.leaveType.name} balance. Available: ${availableDays} day(s).`,
              409,
            );
          }
        } else {
          lopDays = requestedDays;
        }

        if (paidDays > 0) {
          await tx.leaveBalance.update({
            where: {
              employeeId_leaveTypeId_year: {
                employeeId: request.employeeId,
                leaveTypeId: request.leaveTypeId,
                year,
              },
            },
            data: { used: { increment: paidDays } },
          });
        }
      }

      const updatedCount = await tx.leaveRequest.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: data.status,
          reviewerId: actor.employeeId || actor.id,
          reviewedAt: new Date(),
          reviewerNote: data.note,
          paidDays,
          lopDays,
          allocation: {
            requestedDays,
            paidDays,
            lopDays,
            policy: request.leaveType.code,
          },
        },
      });
      if (updatedCount.count !== 1) {
        throw new AppError("Leave request was already reviewed", 409);
      }
      return tx.leaveRequest.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  static async requestRegularization(data: any, actor: Actor) {
    const employeeId = actor.employeeId || actor.id;
    const existing = await readPrisma.attendanceRegularization.findFirst({
      where: {
        employeeId,
        attendanceDate: data.attendanceDate,
        status: "PENDING",
      },
      select: { id: true },
    });
    if (existing) throw new AppError("A regularization request is already pending for this date", 409);
    return prisma.attendanceRegularization.create({ data: { ...data, employeeId } });
  }

  static async reviewRegularization(id: string, data: any, actor: Actor) {
    const request = await prisma.attendanceRegularization.findUnique({ where: { id } });
    if (!request) throw new AppError("Regularization request not found", 404);
    await assertEmployeeVisible(request.employeeId, actor);
    if ((actor.employeeId || actor.id) === request.employeeId) {
      throw new AppError("A user cannot review their own regularization request", 403);
    }
    if (request.status !== "PENDING") throw new AppError("Regularization request is already reviewed", 409);
    const activePayroll = await readPrisma.payroll.findFirst({
      where: {
        employeeId: request.employeeId,
        periodStart: { lte: request.attendanceDate },
        periodEnd: { gte: request.attendanceDate },
        status: { in: [PayrollStatus.GENERATED, PayrollStatus.APPROVED, PayrollStatus.PAID] },
      },
      select: { id: true },
    });
    if (activePayroll) {
      throw new AppError("Attendance is locked by payroll. Cancel payroll before regularization.", 409);
    }
    return prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceRegularization.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: data.status,
          reviewerId: actor.employeeId || actor.id,
          reviewedAt: new Date(),
          reviewerNote: data.note,
        },
      });
      if (updated.count !== 1) throw new AppError("Regularization request was already reviewed", 409);
      if (data.status === "APPROVED") {
        const attendance = await tx.attendance.findUnique({
          where: {
            employeeId_date: {
              employeeId: request.employeeId,
              date: request.attendanceDate,
            },
          },
        });
        if (attendance?.lockedByPayrollId) {
          throw new AppError("Attendance is locked by payroll", 409);
        }
        await tx.attendance.upsert({
          where: {
            employeeId_date: {
              employeeId: request.employeeId,
              date: request.attendanceDate,
            },
          },
          create: {
            employeeId: request.employeeId,
            date: request.attendanceDate,
            status: "PRESENT",
            checkInTime: request.requestedCheckIn,
            checkOutTime: request.requestedCheckOut,
            workflowStatus: "APPROVED",
            approvedByUserId: actor.appUserId || undefined,
            approvedAt: new Date(),
          },
          update: {
            status: "PRESENT",
            checkInTime: request.requestedCheckIn,
            checkOutTime: request.requestedCheckOut,
            workflowStatus: "APPROVED",
            approvedByUserId: actor.appUserId || undefined,
            approvedAt: new Date(),
            version: { increment: 1 },
          },
        });
      }
      return tx.attendanceRegularization.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  static async importPunches(punches: any[], actor: Actor) {
    const settings = await SettingsService.getSystemSettingCached();
    if (punches.some((punch) => punch.source === "BIOMETRIC") && !settings.biometricIntegrationEnabled) {
      throw new AppError("Biometric ingestion is hidden until the vendor enables a tested integration", 409);
    }
    for (const punch of punches) await assertEmployeeVisible(punch.employeeId, actor);
    const results = [];
    for (const punch of punches) {
      try { results.push(await prisma.attendancePunch.create({ data: punch })); }
      catch (error: any) { if (error?.code !== "P2002") throw error; }
    }
    return { received: punches.length, created: results.length, duplicates: punches.length - results.length };
  }

  static async importTrustedBiometricPunches(punches: any[]) {
    const employeeIds = [...new Set(punches.map((punch) => punch.employeeId))];
    const employees = await readPrisma.employee.findMany({
      where: { id: { in: employeeIds }, status: "ACTIVE" },
      select: { id: true },
    });
    const activeIds = new Set(employees.map((employee) => employee.id));
    const missingIds = employeeIds.filter((employeeId) => !activeIds.has(employeeId));
    if (missingIds.length) {
      throw new AppError(
        `Biometric payload contains ${missingIds.length} unknown or inactive employee(s)`,
        400,
      );
    }

    let created = 0;
    for (const punch of punches) {
      try {
        await prisma.attendancePunch.create({
          data: {
            employeeId: punch.employeeId,
            externalEventId: punch.externalEventId,
            deviceId: punch.deviceId,
            punchedAt: punch.punchedAt,
            direction: punch.direction,
            source: "BIOMETRIC",
            rawPayload: punch.rawPayload,
          },
        });
        created += 1;
      } catch (error: any) {
        if (error?.code !== "P2002") throw error;
      }
    }
    return {
      received: punches.length,
      created,
      duplicates: punches.length - created,
    };
  }

  static async reconcilePunches(
    input: { from: Date; to: Date; employeeIds?: string[]; dryRun: boolean },
    actor: Actor,
  ) {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings.biometricIntegrationEnabled) {
      throw new AppError("Biometric reconciliation is disabled until the vendor release gate is Ready", 409);
    }
    const employeeWhere = await scopeWhere(actor);
    if (input.employeeIds?.length) {
      for (const employeeId of input.employeeIds) await assertEmployeeVisible(employeeId, actor);
    }
    const punches = await readPrisma.attendancePunch.findMany({
      where: {
        status: "PENDING",
        punchedAt: { gte: input.from, lte: input.to },
        employee: {
          ...employeeWhere,
          ...(input.employeeIds?.length ? { id: { in: input.employeeIds } } : {}),
        },
      },
      include: { employee: { select: { id: true, employeeCode: true, name: true } } },
      orderBy: [{ employeeId: "asc" }, { punchedAt: "asc" }],
      take: 25_000,
    });
    const timezoneName = settings.organizationTimezone;
    const employeeIds = [...new Set(punches.map((punch) => punch.employeeId))];
    const rangeStart = new Date(input.from.getTime() - 2 * 24 * 60 * 60 * 1000);
    const rangeEnd = new Date(input.to.getTime() + 2 * 24 * 60 * 60 * 1000);
    const [assignments, payrolls, existingAttendances] = await Promise.all([
      readPrisma.shiftAssignment.findMany({
        where: { employeeId: { in: employeeIds }, effectiveFrom: { lte: rangeEnd }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: rangeStart } }] },
        include: { shift: true },
        orderBy: { effectiveFrom: "desc" },
      }),
      readPrisma.payroll.findMany({
        where: { employeeId: { in: employeeIds }, periodStart: { lte: rangeEnd }, periodEnd: { gte: rangeStart }, status: { in: ["GENERATED", "APPROVED", "PAID"] } },
        select: { id: true, employeeId: true, periodStart: true, periodEnd: true, status: true },
      }),
      readPrisma.attendance.findMany({
        where: { employeeId: { in: employeeIds }, date: { gte: rangeStart, lte: rangeEnd } },
      }),
    ]);

    const dateKey = (date: Date) => date.toISOString().slice(0, 10);
    const localTime = (instant: Date) => new Intl.DateTimeFormat("en-GB", {
      timeZone: timezoneName,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(instant);
    const previousDate = (date: Date) => new Date(date.getTime() - 24 * 60 * 60 * 1000);
    const assignmentFor = (employeeId: string, date: Date) => assignments.find((assignment) =>
      assignment.employeeId === employeeId &&
      assignment.effectiveFrom <= date &&
      (!assignment.effectiveTo || assignment.effectiveTo >= date),
    );
    const resolveWorkDate = (punch: typeof punches[number]) => {
      const candidate = getBusinessDate(punch.punchedAt, timezoneName);
      const previous = previousDate(candidate);
      const priorAssignment = assignmentFor(punch.employeeId, previous);
      if (priorAssignment?.shift.crossesMidnight && localTime(punch.punchedAt) <= priorAssignment.shift.endTime) {
        return previous;
      }
      return candidate;
    };
    const groups = new Map<string, { employee: typeof punches[number]["employee"]; date: Date; punches: typeof punches }>();
    for (const punch of punches) {
      const date = resolveWorkDate(punch);
      const key = `${punch.employeeId}:${dateKey(date)}`;
      const group = groups.get(key) || { employee: punch.employee, date, punches: [] };
      group.punches.push(punch);
      groups.set(key, group);
    }

    const result = {
      dryRun: input.dryRun,
      timezone: timezoneName,
      punches: punches.length,
      groups: groups.size,
      reconciled: 0,
      unpaired: 0,
      locked: 0,
      conflicts: 0,
      duplicates: 0,
      rows: [] as any[],
    };

    for (const group of groups.values()) {
      const sorted = [...group.punches].sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime());
      const inPunches = sorted.filter((punch) => punch.direction === "IN");
      const outPunches = sorted.filter((punch) => punch.direction === "OUT");
      const checkIn = inPunches[0] || (sorted.length >= 2 ? sorted[0] : null);
      const checkOut = [...outPunches].reverse()[0] || (sorted.length >= 2 ? sorted[sorted.length - 1] : null);
      if (!checkIn || !checkOut || checkOut.punchedAt <= checkIn.punchedAt || checkIn.id === checkOut.id) {
        result.unpaired += 1;
        result.rows.push({ employeeCode: group.employee.employeeCode, date: dateKey(group.date), status: "UNPAIRED", punchCount: sorted.length });
        continue;
      }
      const lockedPayroll = payrolls.find((payroll) => payroll.employeeId === group.employee.id && payroll.periodStart <= group.date && payroll.periodEnd >= group.date);
      const existing = existingAttendances.find((attendance) => attendance.employeeId === group.employee.id && dateKey(attendance.date) === dateKey(group.date));
      if (lockedPayroll || existing?.lockedByPayrollId || existing?.lockedAt) {
        result.locked += 1;
        result.rows.push({ employeeCode: group.employee.employeeCode, date: dateKey(group.date), status: "LOCKED", payrollId: lockedPayroll?.id || existing?.lockedByPayrollId });
        continue;
      }
      if (existing?.checkInTime || existing?.checkOutTime) {
        result.conflicts += 1;
        result.rows.push({ employeeCode: group.employee.employeeCode, date: dateKey(group.date), status: "MANUAL_CONFLICT", attendanceId: existing.id });
        continue;
      }
      const assignment = assignmentFor(group.employee.id, group.date);
      const shiftStart = assignment
        ? dayjs.tz(`${dateKey(group.date)} ${assignment.shift.startTime}`, "YYYY-MM-DD HH:mm", timezoneName).toDate()
        : null;
      const lateMinutes = shiftStart ? Math.max(0, Math.floor((checkIn.punchedAt.getTime() - shiftStart.getTime()) / 60_000) - Number(assignment?.shift.graceMinutes || 0)) : 0;
      const selectedIds = [checkIn.id, checkOut.id];
      const duplicateIds = sorted.filter((punch) => !selectedIds.includes(punch.id)).map((punch) => punch.id);
      result.duplicates += duplicateIds.length;
      if (!input.dryRun) {
        await prisma.$transaction(async (tx) => {
          const attendance = await tx.attendance.upsert({
            where: { employeeId_date: { employeeId: group.employee.id, date: group.date } },
            create: {
              employeeId: group.employee.id,
              date: group.date,
              status: "PRESENT",
              checkInTime: checkIn.punchedAt,
              checkOutTime: checkOut.punchedAt,
              lateMinutes,
              workflowStatus: "APPROVED",
              createdByUserId: actor.appUserId || undefined,
              approvedByUserId: actor.appUserId || undefined,
              approvedAt: new Date(),
            },
            update: {
              status: "PRESENT",
              checkInTime: checkIn.punchedAt,
              checkOutTime: checkOut.punchedAt,
              lateMinutes,
              workflowStatus: "APPROVED",
              updatedByUserId: actor.appUserId || undefined,
              approvedByUserId: actor.appUserId || undefined,
              approvedAt: new Date(),
              version: { increment: 1 },
            },
          });
          await tx.attendancePunch.updateMany({
            where: { id: { in: selectedIds }, status: "PENDING" },
            data: { status: "MATCHED", attendanceId: attendance.id, reconciledAt: new Date() },
          });
          if (duplicateIds.length) {
            await tx.attendancePunch.updateMany({
              where: { id: { in: duplicateIds }, status: "PENDING" },
              data: { status: "DUPLICATE", attendanceId: attendance.id, reconciledAt: new Date() },
            });
          }
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      }
      result.reconciled += 1;
      result.rows.push({
        employeeCode: group.employee.employeeCode,
        employeeName: group.employee.name,
        date: dateKey(group.date),
        status: input.dryRun ? "READY" : "RECONCILED",
        checkIn: checkIn.punchedAt,
        checkOut: checkOut.punchedAt,
        lateMinutes,
        duplicatePunches: duplicateIds.length,
      });
    }
    return result;
  }

  static listScopes(userId: string) { return readPrisma.appUserScopeAssignment.findMany({ where: { userId }, orderBy: [{ scopeType: "asc" }, { scopeId: "asc" }] }); }
  static async replaceScopes(userId: string, scopes: Array<{ scopeType: AccessScopeType; scopeId: string }>) {
    const user = await prisma.appUser.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new AppError("User not found", 404);
    await prisma.$transaction(async (tx) => {
      await tx.appUserScopeAssignment.deleteMany({ where: { userId } });
      if (scopes.length) await tx.appUserScopeAssignment.createMany({ data: scopes.map((scope) => ({ userId, ...scope })) });
    });
    await CacheService.delByPattern("*");
    return this.listScopes(userId);
  }
}
