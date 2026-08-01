import { AuditAction, AuditActorType } from "@prisma/client";
import { AuditLogRepository } from "./audit-log.repository";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import {
  buildCursorPaginationMeta,
  getCursorPagination,
} from "../../shared/utils/cursor-pagination.util";
import { getCurrentAuditMeta } from "../../shared/audit/audit-context";
import { normalizeAuditIpAddress } from "../../shared/audit/audit-ip.util";
import { sanitizeAuditData } from "../../shared/audit/sanitize-audit-data.util";

function normalizeAuditIdList(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const ids = value
      .flatMap((item) => String(item).split(","))
      .map((item) => item.trim())
      .filter(Boolean);

    return ids.length ? Array.from(new Set(ids)) : undefined;
  }

  if (typeof value !== "string") {
    return undefined;
  }

  const ids = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return ids.length ? Array.from(new Set(ids)) : undefined;
}

function normalizeAuditFilters(query: any) {
  const userIds = normalizeAuditIdList(query.userIds);
  const employeeIds = normalizeAuditIdList(query.employeeIds);

  return {
    userId: userIds?.length ? undefined : query.userId,
    userIds,
    appUserId: query.appUserId,
    employeeId: employeeIds?.length ? undefined : query.employeeId,
    employeeIds,
    module: query.module,
    action: query.action,
    status: query.status,
    search: query.search,
    from: query.from,
    to: query.to,
  };
}

export class AuditLogService {
  static async create(data: {
    userId?: string | undefined;
    appUserId?: string | undefined;
    employeeId?: string | undefined;
    action: AuditAction;
    module: string;
    entityId?: string | undefined;
    oldData?: any;
    newData?: any;
    description?: string | undefined;
    status?: string | undefined;
    ipAddress?: string | undefined;
    userAgent?: string | undefined;
    deviceInfo?: string | undefined;
    requestId?: string | undefined;
    sessionId?: string | undefined;
    skipRelationValidation?: boolean | undefined;
    actorType?: AuditActorType;
    externalActorId?: string;
    actorDisplayName?: string;
    supportSessionId?: string;
  }) {
    return this.log(data);
  }

  static async log(data: {
    userId?: string | undefined;
    appUserId?: string | undefined;
    employeeId?: string | undefined;
    action: AuditAction;
    module: string;
    entityId?: string | undefined;
    oldData?: any;
    newData?: any;
    description?: string | undefined;
    status?: string | undefined;
    ipAddress?: string | undefined;
    userAgent?: string | undefined;
    deviceInfo?: string | undefined;
    requestId?: string | undefined;
    sessionId?: string | undefined;
    skipRelationValidation?: boolean | undefined;
    actorType?: AuditActorType;
    externalActorId?: string;
    actorDisplayName?: string;
    supportSessionId?: string;
  }) {
    const context = getCurrentAuditMeta();
    const payload: {
      userId?: string;
      appUserId?: string;
      employeeId?: string;
      action: AuditAction;
      module: string;
      entityId?: string;
      oldData?: any;
      newData?: any;
      description?: string;
      status?: string;
      ipAddress?: string;
      userAgent?: string;
      deviceInfo?: string;
      requestId?: string;
      sessionId?: string;
      actorType?: AuditActorType;
      externalActorId?: string;
      actorDisplayName?: string;
      supportSessionId?: string;
    } = {
      action: data.action,
      module: data.module,
      status: data.status ?? "SUCCESS",
    };

    if (data.userId !== undefined) {
      payload.userId = data.userId;
    }

    if (data.appUserId !== undefined) {
      payload.appUserId = data.appUserId;
    }

    if (data.employeeId !== undefined) {
      payload.employeeId = data.employeeId;
    }

    if (data.entityId !== undefined) {
      payload.entityId = data.entityId;
    }

    if (data.oldData !== undefined) {
      payload.oldData = sanitizeAuditData(data.oldData);
    }

    if (data.newData !== undefined) {
      payload.newData = sanitizeAuditData(data.newData);
    }

    if (data.description !== undefined) {
      payload.description = data.description;
    }

    const ipAddress = normalizeAuditIpAddress(data.ipAddress ?? context?.ipAddress);

    if (ipAddress !== undefined) {
      payload.ipAddress = ipAddress;
    }

    const userAgent = data.userAgent ?? context?.userAgent;
    const deviceInfo = data.deviceInfo ?? context?.deviceInfo;
    const requestId = data.requestId ?? context?.requestId;
    const sessionId = data.sessionId ?? context?.sessionId;
    const actorType = data.actorType ??
      (context?.actorType === "VENDOR_SUPPORT"
        ? AuditActorType.VENDOR_SUPPORT
        : context?.actorType === "SYSTEM"
          ? AuditActorType.SYSTEM
          : AuditActorType.TENANT_USER);
    payload.actorType = actorType;
    const externalActorId = data.externalActorId ?? context?.externalActorId;
    const actorDisplayName = data.actorDisplayName ?? context?.actorDisplayName;
    const supportSessionId = data.supportSessionId ?? context?.supportSessionId;
    if (externalActorId !== undefined) payload.externalActorId = externalActorId;
    if (actorDisplayName !== undefined) payload.actorDisplayName = actorDisplayName;
    if (supportSessionId !== undefined) payload.supportSessionId = supportSessionId;

    if (actorType === AuditActorType.VENDOR_SUPPORT) {
      delete payload.userId;
      delete payload.appUserId;
      delete payload.employeeId;
    }

    if (userAgent !== undefined) {
      payload.userAgent = userAgent;
    }

    if (deviceInfo !== undefined) {
      payload.deviceInfo = deviceInfo;
    }

    if (requestId !== undefined) {
      payload.requestId = requestId;
    }

    if (sessionId !== undefined) {
      payload.sessionId = sessionId;
    }

    return AuditLogRepository.create(payload, {
      skipRelationValidation: data.skipRelationValidation,
    });
  }

  static async list(query: any) {
    const { limit, cursor } = getCursorPagination(query);
    const logs = await AuditLogRepository.list({
      take: limit + 1,
      ...(cursor && { cursor }),
      ...normalizeAuditFilters(query),
    });
    const { data, pagination } = buildCursorPaginationMeta(logs, limit);

    return {
      data,
      pagination,
    };
  }

  static async listArchive(query: any) {
    const { limit, cursor } = getCursorPagination(query);
    const logs = await AuditLogRepository.listArchive({
      take: limit + 1,
      ...(cursor && { cursor }),
      ...normalizeAuditFilters(query),
    });
    const normalizedLogs = logs.map((log: any) => ({
      ...log,
      createdAt: log.originalCreatedAt,
    }));
    const { data, pagination } = buildCursorPaginationMeta(
      normalizedLogs,
      limit,
    );

    return {
      data,
      pagination,
    };
  }

  static async export(query: any) {
    return AuditLogRepository.export({
      ...normalizeAuditFilters(query),
    });
  }

  static async getById(id: string) {
    const log = await AuditLogRepository.findById(id);

    if (!log) {
      throw new Error("Audit log not found");
    }

    return log;
  }

  static async listByUser(userId: string, query: any) {
    const { page, limit, skip, take } = getPagination(query);
    const [logs, total] = await Promise.all([
      AuditLogRepository.listByUser(userId, { skip, take }),
      AuditLogRepository.countByUser(userId),
    ]);

    return {
      data: logs,
      pagination: buildPaginationMeta(total, page, limit),
    };
  }
}
