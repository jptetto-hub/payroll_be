import { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "../shared/utils/app-error";
import { AuditLogService } from "../modules/audit-logs/audit-log.service";
import { logger } from "../config/logger";
import { Sentry } from "../config/sentry";
import { getTenantContext } from "../config/tenant-context";

export const errorHandler = async (
  error: any,
  req: Request,
  res: Response,
  _next: NextFunction,
) => {
  const isPrismaTransactionTimeout =
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2028" ||
      error.message?.includes("Unable to start a transaction"));
  const isPlainApplicationError = error?.constructor === Error;

  const statusCode =
    isPrismaTransactionTimeout
      ? 503
      : error instanceof AppError
      ? error.statusCode
      : error?.statusCode
        ? error.statusCode
        : error?.message?.includes("Unauthorized")
          ? 401
          : error?.message?.includes("Forbidden")
            ? 403
            : error?.message?.includes("not found")
              ? 404
              : error instanceof ZodError
                ? 400
                : isPlainApplicationError
                  ? 400
                : 500;

  // Platform-control, setup, login and signed integration routes do not have a
  // tenant context. Never fall back to DATABASE_URL for their audit record;
  // doing so can target a removed legacy/default database. Tenant failures are
  // immutable-audited only when the request has resolved a company.
  if (getTenantContext()) {
    AuditLogService.log({
      userId: req.user?.id,
      appUserId: req.user?.appUserId ?? undefined,
      action:
        error instanceof ZodError
          ? ("VALIDATION_FAILED" as any)
          : statusCode === 401 || statusCode === 403
            ? ("UNAUTHORIZED" as any)
            : ("FAILED" as any),
      module: "API",
      entityId:
        typeof req.params?.id === "string" ? req.params.id : undefined,
      description:
        error instanceof ZodError
          ? `Validation failed for ${req.method} ${req.originalUrl}`
          : `${req.method} ${req.originalUrl} failed`,
      status: "FAILED",
      newData:
        error instanceof ZodError
          ? { issues: error.issues }
          : { message: error?.message || "Internal server error" },
    }).catch((auditError) => {
      logger.error({ error: auditError }, "Audit failure log failed");
    });
  }

  logger.error(
    {
      requestId: (req as any).requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode,
      userId: req.user?.id,
      role: req.user?.role,
      error: {
        message: error?.message,
        stack: error?.stack,
      },
    },
    "API request failed",
  );

  if (process.env.SENTRY_DSN) {
    Sentry.captureException(error, {
      tags: {
        requestId: (req as any).requestId,
        path: req.originalUrl,
        method: req.method,
      },
      user: {
        id: req.user?.id,
        role: req.user?.role,
      },
    });
  }

  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: "Validation error",
      errors: error.issues,
    });
  }

  const message = isPrismaTransactionTimeout
    ? "Database is busy. Please retry in a moment."
    : process.env.NODE_ENV === "production" && statusCode >= 500
      ? "Internal server error"
      : error?.message || "Internal server error";

  return res.status(statusCode).json({
    success: false,
    message,
    errors:
      process.env.NODE_ENV === "production" && statusCode >= 500
        ? []
        : error instanceof AppError
          ? error.errors
          : error?.errors || [],
    ...(process.env.NODE_ENV !== "production" &&
      process.env.EXPOSE_API_ERROR_STACKS === "true" &&
      !isPrismaTransactionTimeout &&
      error?.stack && {
        stack: error.stack,
      }),
  });
};

export const errorMiddleware = errorHandler;
