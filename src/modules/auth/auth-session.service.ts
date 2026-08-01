import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { AuditActorType, Role } from "@prisma/client";
import { env } from "../../config/env";
import { redis } from "../../config/redis";
import { readPrisma } from "../../config/prisma";
import { getTenantContext } from "../../config/tenant-context";
import { prisma } from "../../config/prisma";
import { getCurrentAuditMeta } from "../../shared/audit/audit-context";

type SessionTokenPayload = {
  id: string;
  employeeId?: string | null;
  appUserId?: string | null;
  platformUserId?: string | null;
  supportSessionId?: string | null;
  supportSessionExpiresAt?: string | null;
  vendorName?: string | null;
  mfaVerified?: boolean;
  phone: string;
  email?: string | null;
  role: Role;
  companySlug?: string;
};

const sessionKey = (sessionId: string, companySlug?: string) =>
  `auth:session:${companySlug || getTenantContext()?.slug || "default"}:${sessionId}`;
const SESSION_REDIS_TIMEOUT_MS = Number(
  process.env.SESSION_REDIS_TIMEOUT_MS || 500,
);

const withRedisTimeout = <T>(promise: Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timeoutRef = setTimeout(
      () => reject(new Error("Session store operation timed out")),
      SESSION_REDIS_TIMEOUT_MS,
    );

    promise.then(
      (value) => {
        clearTimeout(timeoutRef);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeoutRef);
        reject(error);
      },
    );
  });

const parseCookies = (header?: string) => {
  const cookies = new Map<string, string>();

  for (const item of header?.split(";") ?? []) {
    const separatorIndex = item.indexOf("=");

    if (separatorIndex < 0) continue;

    const key = item.slice(0, separatorIndex).trim();
    const value = item.slice(separatorIndex + 1).trim();

    cookies.set(key, decodeURIComponent(value));
  }

  return cookies;
};

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api",
  maxAge: env.authIdleTimeoutSeconds * 1000,
});

export class AuthSessionService {
  static async create(payload: SessionTokenPayload) {
    const sessionId = randomUUID();
    const token = jwt.sign(
      {
        ...payload,
        sessionId,
      },
      env.jwtSecret,
      {
        expiresIn: env.jwtExpiresIn,
      },
    );

    await withRedisTimeout(
      redis.set(
        sessionKey(sessionId, payload.companySlug),
        payload.id,
        "EX",
        env.authIdleTimeoutSeconds,
      ),
    );

    const auditMeta = getCurrentAuditMeta();
    try {
      await prisma.authSessionRecord.create({
        data: {
          id: sessionId,
          appUserId: payload.appUserId || null,
          externalActorId: payload.platformUserId || null,
          actorType: payload.platformUserId
            ? AuditActorType.VENDOR_SUPPORT
            : AuditActorType.TENANT_USER,
          ipAddress: auditMeta?.ipAddress || null,
          userAgent: auditMeta?.userAgent || null,
          deviceInfo: auditMeta?.deviceInfo || null,
          expiresAt: new Date(Date.now() + env.authIdleTimeoutSeconds * 1000),
        },
      });
    } catch (error) {
      await withRedisTimeout(redis.del(sessionKey(sessionId, payload.companySlug)));
      throw error;
    }

    return { sessionId, token };
  }

  static readToken(req: Request) {
    const cookieToken = parseCookies(req.headers.cookie).get(env.authCookieName);

    if (cookieToken) {
      return {
        token: cookieToken,
        source: "cookie" as const,
      };
    }

    const authHeader = req.headers.authorization;

    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();

      if (token) {
        return {
          token,
          source: "bearer" as const,
        };
      }
    }

    return null;
  }

  static async isActive(sessionId: string, employeeId: string) {
    const redisActive =
      (await withRedisTimeout(redis.get(sessionKey(sessionId)))) === employeeId;
    if (!redisActive) return false;
    const record = await readPrisma.authSessionRecord.findFirst({
      where: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    return Boolean(record);
  }

  static async renew(
    sessionId: string,
    employeeId: string,
    options?: { alreadyValidated?: boolean },
  ) {
    if (
      !options?.alreadyValidated &&
      !(await this.isActive(sessionId, employeeId))
    ) {
      return false;
    }

    await withRedisTimeout(
      redis.expire(sessionKey(sessionId), env.authIdleTimeoutSeconds),
    );
    await prisma.authSessionRecord.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: {
        lastSeenAt: new Date(),
        expiresAt: new Date(Date.now() + env.authIdleTimeoutSeconds * 1000),
      },
    });
    return true;
  }

  static async revoke(sessionId?: string) {
    if (sessionId) {
      await withRedisTimeout(redis.del(sessionKey(sessionId)));
      await prisma.authSessionRecord.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  static async remainingSeconds(sessionId: string) {
    return Math.max(
      await withRedisTimeout(redis.ttl(sessionKey(sessionId))),
      0,
    );
  }

  static findAppUserForLegacyEmployee(employeeId: string) {
    return readPrisma.appUser.findFirst({
      where: {
        employeeId,
        status: "ACTIVE",
      },
      select: {
        id: true,
      },
    });
  }

  static listForUser(appUserId: string) {
    return readPrisma.authSessionRecord.findMany({
      where: { appUserId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: {
        id: true,
        ipAddress: true,
        deviceInfo: true,
        userAgent: true,
        lastSeenAt: true,
        expiresAt: true,
        createdAt: true,
      },
    });
  }

  static async revokeForUser(appUserId: string, sessionId: string) {
    const record = await prisma.authSessionRecord.findFirst({
      where: { id: sessionId, appUserId, revokedAt: null },
      select: { id: true },
    });
    if (!record) return false;
    await this.revoke(record.id);
    return true;
  }

  static async revokeAllForUser(appUserId: string) {
    const sessions = await prisma.authSessionRecord.findMany({
      where: { appUserId, revokedAt: null },
      select: { id: true },
    });

    await Promise.all(sessions.map(({ id }) => this.revoke(id)));
    return sessions.length;
  }

  static async revokeAllUnenrolledUsers() {
    const sessions = await prisma.authSessionRecord.findMany({
      where: {
        revokedAt: null,
        appUser: {
          status: "ACTIVE",
          mfaEnabled: false,
        },
      },
      select: { id: true },
    });

    await Promise.all(sessions.map(({ id }) => this.revoke(id)));
    return sessions.length;
  }

  static setCookie(res: Response, token: string) {
    res.cookie(env.authCookieName, token, cookieOptions());
  }

  static clearCookie(res: Response) {
    const { maxAge: _maxAge, ...options } = cookieOptions();
    res.clearCookie(env.authCookieName, options);
  }
}
