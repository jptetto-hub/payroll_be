import { prisma, readPrisma } from "../../config/prisma";
import {
  AttendanceStatus,
  AttendanceWorkflowStatus,
  PayrollStatus,
  Prisma,
} from "@prisma/client";

const stripUndefined = (data: Record<string, any>): Record<string, any> =>
  Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  );

export class AttendanceRepository {
  static findEmployee(employeeId: string) {
    return prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        status: true,
        salaryType: true,
        joiningDate: true,
      },
    });
  }

  static findEmployeeForRead(employeeId: string) {
    return readPrisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        status: true,
        salaryType: true,
        joiningDate: true,
      },
    });
  }

  static findEmployeesByIds(employeeIds: string[]) {
    return prisma.employee.findMany({
      where: {
        id: {
          in: employeeIds,
        },
      },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        role: true,
        status: true,
        salaryType: true,
        joiningDate: true,
      },
    });
  }

  static findById(id: string) {
    return readPrisma.attendance.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            role: true,
            status: true,
            joiningDate: true,
          },
        },
      },
    });
  }

  static findByEmployeeAndDate(employeeId: string, date: Date) {
    return prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId,
          date,
        },
      },
    });
  }

  static findByEmployeeAndDates(
    records: { employeeId: string; date: Date }[],
  ) {
    return prisma.attendance.findMany({
      where: {
        OR: records.map((record) => ({
          employeeId: record.employeeId,
          date: record.date,
        })),
      },
    });
  }

  static findManyByIdsForWrite(attendanceIds: string[]) {
    return prisma.attendance.findMany({
      where: {
        id: {
          in: attendanceIds,
        },
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            role: true,
            status: true,
            joiningDate: true,
          },
        },
      },
    });
  }

  static findActivePayrollLocks(params: {
    employeeIds: string[];
    minDate: Date;
    maxDate: Date;
  }) {
    const maxLockDate = new Date(params.maxDate);
    maxLockDate.setUTCDate(maxLockDate.getUTCDate() + 1);

    return prisma.payroll.findMany({
      where: {
        employeeId: {
          in: params.employeeIds,
        },
        status: {
          in: [PayrollStatus.GENERATED, PayrollStatus.PAID],
        },
        periodStart: {
          lte: maxLockDate,
        },
        periodEnd: {
          gte: params.minDate,
        },
      },
      select: {
        employeeId: true,
        salaryType: true,
        periodStart: true,
        periodEnd: true,
      },
    });
  }

  static create(data: {
    employeeId: string;
    date: Date;
    status: AttendanceStatus;
    checkInTime?: Date | null;
    checkOutTime?: Date | null;
    otStartTime?: Date | null;
    otEndTime?: Date | null;
    otHours?: number;
    otManualOverride?: boolean;
    otOverrideReason?: string | null;
    otBreakdown?: any;
    lateMinutes?: number;
    lateDeductionMode?: string | null;
    lateAllocationMode?: string | null;
    lateDeductionTotal?: number;
    lateDeductionFromSalary?: number;
    lateDeductionFromAdvance?: number;
    lateDeductionMeta?: any;
    createdByUserId?: string | null;
    updatedByUserId?: string | null;
    approvedByUserId?: string | null;
    approvedAt?: Date | null;
  }) {
    return prisma.attendance.create({
      data,
    });
  }

  static createMany(
    records: {
      employeeId: string;
      date: Date;
      status: AttendanceStatus;
      checkInTime?: Date | null;
      checkOutTime?: Date | null;
      otStartTime?: Date | null;
      otEndTime?: Date | null;
      otHours?: number;
      otManualOverride?: boolean;
      otOverrideReason?: string | null;
      otBreakdown?: any;
      lateMinutes?: number;
      lateDeductionMode?: string | null;
      lateAllocationMode?: string | null;
      lateDeductionTotal?: number;
      lateDeductionFromSalary?: number;
      lateDeductionFromAdvance?: number;
      lateDeductionMeta?: any;
      createdByUserId?: string | null;
      updatedByUserId?: string | null;
      approvedByUserId?: string | null;
      approvedAt?: Date | null;
    }[],
  ) {
    return prisma.attendance.createManyAndReturn({
      data: records,
    });
  }

  static upsert(data: {
    employeeId: string;
    date: Date;
    status: AttendanceStatus;
    checkInTime?: Date | null;
    checkOutTime?: Date | null;
    otStartTime?: Date | null;
    otEndTime?: Date | null;
    otHours?: number;
    otManualOverride?: boolean;
    otOverrideReason?: string | null;
    otBreakdown?: any;
    lateMinutes?: number;
    lateDeductionMode?: string | null;
    lateAllocationMode?: string | null;
    lateDeductionTotal?: number;
    lateDeductionFromSalary?: number;
    lateDeductionFromAdvance?: number;
    lateDeductionMeta?: any;
  }) {
    return prisma.attendance.upsert({
      where: {
        employeeId_date: {
          employeeId: data.employeeId,
          date: data.date,
        },
      },
      update: stripUndefined({
        status: data.status,
        checkInTime: data.checkInTime,
        checkOutTime: data.checkOutTime,
        otStartTime: data.otStartTime,
        otEndTime: data.otEndTime,
        otHours: data.otHours,
        otManualOverride: data.otManualOverride,
        otOverrideReason: data.otOverrideReason,
        otBreakdown: data.otBreakdown,
        lateMinutes: data.lateMinutes,
        lateDeductionMode: data.lateDeductionMode,
        lateAllocationMode: data.lateAllocationMode,
        lateDeductionTotal: data.lateDeductionTotal,
        lateDeductionFromSalary: data.lateDeductionFromSalary,
        lateDeductionFromAdvance: data.lateDeductionFromAdvance,
        lateDeductionMeta: data.lateDeductionMeta,
      }),
      create: data,
    });
  }

  static list(params: {
    employeeId?: string;
    employeeIds?: string[];
    employeeWhere?: Prisma.EmployeeWhereInput;
    status?: AttendanceStatus;
    from?: Date;
    to?: Date;
    take: number;
    cursor?: string;
  }) {
    const where = {
      ...(params.employeeId && { employeeId: params.employeeId }),
      ...(params.employeeIds?.length && {
        employeeId: {
          in: params.employeeIds,
        },
      }),
      ...(params.employeeWhere && { employee: params.employeeWhere }),
      ...(params.status && { status: params.status }),
      ...(params.from &&
        params.to && {
          date: {
            gte: params.from,
            lte: params.to,
          },
      }),
    };

    return readPrisma.attendance.findMany({
      where,
      take: params.take,
      ...(params.cursor
        ? {
            skip: 1,
            cursor: { id: params.cursor },
          }
        : {}),
      select: {
        id: true,
        employeeId: true,
        date: true,
        status: true,
        checkInTime: true,
        checkOutTime: true,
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
        lockedByPayrollId: true,
        workflowStatus: true,
        version: true,
        createdByUserId: true,
        updatedByUserId: true,
        approvedByUserId: true,
        approvedAt: true,
        rejectedByUserId: true,
        rejectedAt: true,
        rejectionReason: true,
        lockedByUserId: true,
        lockedAt: true,
        createdAt: true,
        updatedAt: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            name: true,
            phone: true,
            department: true,
            designation: true,
            salaryType: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  static listWithCount(params: {
    employeeId?: string;
    employeeIds?: string[];
    employeeWhere?: Prisma.EmployeeWhereInput;
    status?: AttendanceStatus;
    from?: Date;
    to?: Date;
    skip: number;
    take: number;
  }) {
    const where = {
      ...(params.employeeId && { employeeId: params.employeeId }),
      ...(params.employeeIds?.length && {
        employeeId: {
          in: params.employeeIds,
        },
      }),
      ...(params.employeeWhere && { employee: params.employeeWhere }),
      ...(params.status && { status: params.status }),
      ...(params.from &&
        params.to && {
          date: {
            gte: params.from,
            lte: params.to,
          },
        }),
    };

    return Promise.all([
      readPrisma.attendance.findMany({
        where,
        skip: params.skip,
        take: params.take,
        select: {
          id: true,
          employeeId: true,
          date: true,
          status: true,
          checkInTime: true,
          checkOutTime: true,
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
          lockedByPayrollId: true,
          workflowStatus: true,
          version: true,
          createdByUserId: true,
          updatedByUserId: true,
          approvedByUserId: true,
          approvedAt: true,
          rejectedByUserId: true,
          rejectedAt: true,
          rejectionReason: true,
          lockedByUserId: true,
          lockedAt: true,
          createdAt: true,
          updatedAt: true,
          employee: {
            select: {
              id: true,
              employeeCode: true,
              name: true,
              phone: true,
              department: true,
              designation: true,
              salaryType: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      readPrisma.attendance.count({ where }),
    ]);
  }

  static listByEmployee(
    employeeId: string,
    pagination?: { skip: number; take: number },
  ) {
    return readPrisma.attendance.findMany({
      where: { employeeId },
      ...(pagination && {
        skip: pagination.skip,
        take: pagination.take,
      }),
      orderBy: { date: "desc" },
    });
  }

  static countByEmployee(employeeId: string) {
    return readPrisma.attendance.count({
      where: { employeeId },
    });
  }

  static listByRange(
    employeeId: string,
    from: Date,
    to: Date,
    pagination?: { skip: number; take: number },
  ) {
    return readPrisma.attendance.findMany({
      where: {
        employeeId,
        date: {
          gte: from,
          lte: to,
        },
      },
      ...(pagination && {
        skip: pagination.skip,
        take: pagination.take,
      }),
      orderBy: { date: "asc" },
    });
  }

  static countByRange(
    employeeId: string,
    from: Date,
    to: Date,
  ) {
    return readPrisma.attendance.count({
      where: {
        employeeId,
        date: {
          gte: from,
          lte: to,
        },
      },
    });
  }

  static listLatestRequestsByRange(
    employeeId: string,
    from: Date,
    to: Date,
  ) {
    return readPrisma.attendanceRequest.findMany({
      where: {
        employeeId,
        attendanceDate: {
          gte: from,
          lte: to,
        },
      },
      select: {
        id: true,
        employeeId: true,
        attendanceDate: true,
        oldStatus: true,
        requestedStatus: true,
        requestType: true,
        reason: true,
        status: true,
        requestedById: true,
        approvedById: true,
        approvedAt: true,
        rejectionReason: true,
        requestedCheckInTime: true,
        requestedCheckOutTime: true,
        requestedOtStartTime: true,
        requestedOtEndTime: true,
        requestedOtHours: true,
        requestedOtManualOverride: true,
        requestedOtOverrideReason: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [
        {
          attendanceDate: "asc",
        },
        {
          updatedAt: "desc",
        },
      ],
    });
  }

  static update(id: string, data: { status: AttendanceStatus } & Record<string, any>) {
    return prisma.attendance.update({
      where: { id },
      data,
    });
  }

  static async updateWithVersion(params: {
    id: string;
    expectedVersion?: number;
    data: { status?: AttendanceStatus } & Record<string, any>;
  }) {
    if (!params.expectedVersion) {
      return prisma.attendance.update({
        where: { id: params.id },
        data: {
          ...params.data,
          version: { increment: 1 },
        },
      });
    }

    const result = await prisma.attendance.updateMany({
      where: {
        id: params.id,
        version: params.expectedVersion,
      },
      data: {
        ...params.data,
        version: { increment: 1 },
      },
    });

    if (result.count !== 1) {
      return null;
    }

    return this.findById(params.id);
  }

  static async updateWorkflow(params: {
    id: string;
    expectedVersion?: number;
    workflowStatus: AttendanceWorkflowStatus;
    data?: Record<string, any>;
  }) {
    return this.updateWithVersion({
      id: params.id,
      expectedVersion: params.expectedVersion,
      data: {
        workflowStatus: params.workflowStatus,
        ...(params.data ?? {}),
      },
    });
  }

  static delete(id: string) {
    return prisma.attendance.delete({
      where: { id },
    });
  }

  static updateMany(
    records: {
      attendanceId: string;
      status: AttendanceStatus;
      checkInTime?: Date | null;
      checkOutTime?: Date | null;
      otStartTime?: Date | null;
      otEndTime?: Date | null;
      otHours?: number;
      otManualOverride?: boolean;
      otOverrideReason?: string | null;
      otBreakdown?: any;
      lateMinutes?: number;
      lateDeductionMode?: string | null;
      lateAllocationMode?: string | null;
      lateDeductionTotal?: number;
      lateDeductionFromSalary?: number;
      lateDeductionFromAdvance?: number;
      lateDeductionMeta?: any;
      version?: number;
      updatedByUserId?: string | null;
    }[],
  ) {
    if (records.length === 0) {
      return [];
    }

    const rows = records.map(
      (record) => Prisma.sql`(
        ${record.attendanceId}::text,
        ${record.status}::"AttendanceStatus",
        ${record.checkInTime ?? null}::timestamp,
        ${record.checkOutTime ?? null}::timestamp,
        ${record.otStartTime ?? null}::timestamp,
        ${record.otEndTime ?? null}::timestamp,
        ${record.otHours ?? 0}::numeric,
        ${record.otManualOverride ?? false}::boolean,
        ${record.otOverrideReason ?? null}::text,
        ${JSON.stringify(record.otBreakdown ?? null)}::jsonb,
        ${record.lateMinutes ?? 0}::integer,
        ${record.lateDeductionMode ?? null}::text,
        ${record.lateAllocationMode ?? null}::text,
        ${record.lateDeductionTotal ?? 0}::numeric,
        ${record.lateDeductionFromSalary ?? 0}::numeric,
        ${record.lateDeductionFromAdvance ?? 0}::numeric,
        ${JSON.stringify(record.lateDeductionMeta ?? null)}::jsonb,
        ${record.version ?? null}::integer,
        ${record.updatedByUserId ?? null}::text
      )`,
    );

    return prisma.$queryRaw<any[]>`
      UPDATE "Attendance" AS attendance
      SET
        status = incoming.status,
        "checkInTime" = incoming."checkInTime",
        "checkOutTime" = incoming."checkOutTime",
        "otStartTime" = incoming."otStartTime",
        "otEndTime" = incoming."otEndTime",
        "otHours" = incoming."otHours",
        "otManualOverride" = incoming."otManualOverride",
        "otOverrideReason" = incoming."otOverrideReason",
        "otBreakdown" = incoming."otBreakdown",
        "lateMinutes" = incoming."lateMinutes",
        "lateDeductionMode" = incoming."lateDeductionMode",
        "lateAllocationMode" = incoming."lateAllocationMode",
        "lateDeductionTotal" = incoming."lateDeductionTotal",
        "lateDeductionFromSalary" = incoming."lateDeductionFromSalary",
        "lateDeductionFromAdvance" = incoming."lateDeductionFromAdvance",
        "lateDeductionMeta" = incoming."lateDeductionMeta",
        "updatedByUserId" = incoming."updatedByUserId",
        "version" = attendance."version" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      FROM (
        VALUES ${Prisma.join(rows)}
      ) AS incoming (
        id,
        status,
        "checkInTime",
        "checkOutTime",
        "otStartTime",
        "otEndTime",
        "otHours",
        "otManualOverride",
        "otOverrideReason",
        "otBreakdown",
        "lateMinutes",
        "lateDeductionMode",
        "lateAllocationMode",
        "lateDeductionTotal",
        "lateDeductionFromSalary",
        "lateDeductionFromAdvance",
        "lateDeductionMeta",
        "version",
        "updatedByUserId"
      )
      WHERE attendance.id = incoming.id
        AND (incoming.version IS NULL OR attendance.version = incoming.version)
      RETURNING attendance.*
    `;
  }

  static deleteMany(attendanceIds: string[]) {
    return prisma.attendance.deleteMany({
      where: {
        id: {
          in: attendanceIds,
        },
      },
    });
  }
}
