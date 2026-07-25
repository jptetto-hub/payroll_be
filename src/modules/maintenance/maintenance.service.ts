import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../shared/utils/app-error";
import { SettingsService } from "../settings/settings.service";

const RETENTION_CLEANUP_ENABLED =
  process.env.RETENTION_CLEANUP_ENABLED === "true";
const AUDIT_LOG_DELETE_ARCHIVED_ENABLED =
  process.env.AUDIT_LOG_DELETE_ARCHIVED_ENABLED === "true";
const AUDIT_LOG_ARCHIVE_BATCH_SIZE = Number(
  process.env.AUDIT_LOG_ARCHIVE_BATCH_SIZE || 1000,
);

function daysAgo(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

export class MaintenanceService {
  static assertAuthorized(actor: { role: Role }) {
    if (actor.role !== Role.SUPER_ADMIN) {
      throw new AppError("Only SUPER_ADMIN can perform maintenance operations", 403);
    }
  }

  static async archiveOldAuditLogs() {
    const retentionDays = Number(
      process.env.AUDIT_LOG_ARCHIVE_AFTER_DAYS ||
        process.env.AUDIT_LOG_RETENTION_DAYS ||
        180,
    );
    const cutoffDate = daysAgo(retentionDays);

    const oldLogs = await prisma.auditLog.findMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
      take: AUDIT_LOG_ARCHIVE_BATCH_SIZE,
      orderBy: {
        createdAt: "asc",
      },
    });

    if (oldLogs.length === 0) {
      return {
        archived: 0,
        deleted: 0,
        deleteArchivedEnabled: AUDIT_LOG_DELETE_ARCHIVED_ENABLED,
        retentionDays,
        cutoffDate,
      };
    }

    const archiveResult = await prisma.$transaction(async (tx) => {
      const archived = await tx.auditLogArchive.createMany({
        data: oldLogs.map((log) => ({
          id: log.id,
          userId: log.userId,
          employeeId: log.employeeId,
          action: String(log.action),
          module: log.module,
          entityId: log.entityId,
          oldData: log.oldData ?? Prisma.JsonNull,
          newData: log.newData ?? Prisma.JsonNull,
          description: log.description,
          status: log.status,
          ipAddress: log.ipAddress,
          userAgent: log.userAgent,
          deviceInfo: log.deviceInfo,
          requestId: log.requestId,
          sessionId: log.sessionId,
          originalCreatedAt: log.createdAt,
        })),
        skipDuplicates: true,
      });

      if (!AUDIT_LOG_DELETE_ARCHIVED_ENABLED) {
        return {
          archived: archived.count,
          deleted: 0,
        };
      }

      const deleted = await tx.auditLog.deleteMany({
        where: {
          id: {
            in: oldLogs.map((log) => log.id),
          },
        },
      });

      return {
        archived: archived.count,
        deleted: deleted.count,
      };
    });

    return {
      archived: archiveResult.archived,
      scanned: oldLogs.length,
      deleted: archiveResult.deleted,
      deleteArchivedEnabled: AUDIT_LOG_DELETE_ARCHIVED_ENABLED,
      retentionDays,
      cutoffDate,
    };
  }

  static async cleanupOldSchedulerRuns(retentionDays = 30) {
    const cutoffDate = daysAgo(retentionDays);

    const runResult = await prisma.schedulerRun.deleteMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    const result = await prisma.schedulerRunItem.deleteMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    return {
      deletedRuns: runResult.count,
      deletedOrphanItems: result.count,
      retentionDays,
      cutoffDate,
    };
  }

  static async deleteOldAuditLogs(retentionDays: number) {
    const cutoffDate = daysAgo(retentionDays);
    const [activeLogs, archivedLogs] = await prisma.$transaction([
      prisma.auditLog.deleteMany({
        where: { createdAt: { lt: cutoffDate } },
      }),
      prisma.auditLogArchive.deleteMany({
        where: { originalCreatedAt: { lt: cutoffDate } },
      }),
    ]);

    return {
      deletedActiveLogs: activeLogs.count,
      deletedArchivedLogs: archivedLogs.count,
      retentionDays,
      cutoffDate,
    };
  }

  static async deleteAllAuditLogs() {
    const [activeLogs, archivedLogs] = await prisma.$transaction([
      prisma.auditLog.deleteMany(),
      prisma.auditLogArchive.deleteMany(),
    ]);

    return {
      deletedActiveLogs: activeLogs.count,
      deletedArchivedLogs: archivedLogs.count,
      retentionDays: 0,
      policy: "DELETE_ALL",
    };
  }

  static async deleteAllCompletedSchedulerRuns() {
    const result = await prisma.schedulerRun.deleteMany({
      where: {
        status: {
          in: ["COMPLETED", "FAILED", "PARTIAL_SUCCESS"],
        },
      },
    });

    return {
      deletedRuns: result.count,
      retentionDays: 0,
      policy: "DELETE_ALL_COMPLETED_HISTORY",
    };
  }

  static async runCleanup(options: { force?: boolean } = {}) {
    const setting = await SettingsService.getSystemSettingCached();
    const autoEnabled =
      setting.retentionAutoCleanupEnabled ?? RETENTION_CLEANUP_ENABLED;

    if (!options.force && !autoEnabled) {
      return {
        enabled: false,
        message:
          "Automatic retention cleanup is disabled in Settings.",
      };
    }

    const auditRetentionDays = options.force
      ? setting.auditLogRetentionDays
      : 15;
    const schedulerRetentionDays = options.force
      ? setting.schedulerRetentionDays
      : 15;
    const [auditLogs, schedulerRuns] = await Promise.all([
      auditRetentionDays === 0
        ? this.deleteAllAuditLogs()
        : auditRetentionDays
          ? this.deleteOldAuditLogs(auditRetentionDays)
        : Promise.resolve({
            skipped: true,
            reason: "Audit log retention is not configured",
          }),
      schedulerRetentionDays === 0
        ? this.deleteAllCompletedSchedulerRuns()
        : schedulerRetentionDays
          ? this.cleanupOldSchedulerRuns(schedulerRetentionDays)
        : Promise.resolve({
            skipped: true,
            reason: "Scheduler retention is not configured",
          }),
    ]);

    return {
      enabled: true,
      mode: options.force ? "MANUAL" : "AUTO_MONTH_END",
      auditLogs,
      schedulerRuns,
    };
  }
}
