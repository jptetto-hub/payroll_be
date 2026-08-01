import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { env } from "../../config/env";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { AppError } from "../../shared/utils/app-error";
import { PlatformMfaService } from "./platform-mfa.service";
import { PlatformAuditService } from "./platform-audit.service";

const PLATFORM_COOKIE = "platform_admin_session";
const resetTokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type PlatformAdmin = {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: "SUPER_ADMIN";
  isRoot: boolean;
  mfaEnabled: boolean;
  status: "ACTIVE" | "INACTIVE";
};

const toAdmin = (row: any): PlatformAdmin => ({
  id: row.id,
  name: row.name,
  email: row.email || null,
  phone: row.phone,
  role: "SUPER_ADMIN",
  isRoot: Boolean(row.is_root),
  mfaEnabled: Boolean(row.mfa_enabled),
  status: row.status,
});

const parseCookies = (header?: string) => {
  const cookies = new Map<string, string>();
  for (const item of header?.split(";") ?? []) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    cookies.set(
      item.slice(0, separator).trim(),
      decodeURIComponent(item.slice(separator + 1).trim()),
    );
  }
  return cookies;
};

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/platform-control",
  maxAge: 8 * 60 * 60 * 1000,
});

export class PlatformAuthService {
  static async findById(id: string, requireActive = true) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT id, name, email, phone, role, is_root, mfa_enabled, status
       FROM platform_users
       WHERE id = $1`,
      [id],
    );
    if (result.rowCount === 0) {
      throw new AppError("Platform administrator was not found", 404);
    }
    const admin = toAdmin(result.rows[0]);
    if (requireActive && admin.status !== "ACTIVE") {
      throw new AppError("Platform administrator is inactive", 403);
    }
    return admin;
  }

  private static issueToken(
    admin: PlatformAdmin,
    mfaVerified: boolean,
    platformSessionId: string,
  ) {
    return jwt.sign(
      {
        platformUserId: admin.id,
        platformSessionId,
        role: "SUPER_ADMIN",
        mfaVerified,
      },
      env.jwtSecret,
      { expiresIn: "8h" },
    );
  }

  static async login(
    identifier: string,
    password: string,
    otp?: string | null,
    context?: { ipAddress?: string; userAgent?: string },
  ) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT * FROM platform_users
       WHERE (phone = $1 OR LOWER(email) = LOWER($1))
       LIMIT 1`,
      [identifier.trim()],
    );
    if (result.rowCount === 0) {
      throw new AppError("Invalid platform administrator credentials", 401);
    }
    const row = result.rows[0];
    if (row.status !== "ACTIVE") {
      throw new AppError("Platform administrator is inactive", 403);
    }
    if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
      throw new AppError("Platform account is temporarily locked", 423);
    }
    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      await controlPool.query(
        `UPDATE platform_users
         SET failed_login_attempts = failed_login_attempts + 1,
             locked_until = CASE WHEN failed_login_attempts + 1 >= 5
               THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END,
             updated_at = NOW()
         WHERE id = $1`,
        [row.id],
      );
      throw new AppError("Invalid platform administrator credentials", 401);
    }
    if (row.mfa_enabled) {
      await PlatformMfaService.verifyForLogin(row.mfa_secret_encrypted, otp);
    }
    await controlPool.query(
      `UPDATE platform_users
       SET last_login_at = NOW(), failed_login_attempts = 0,
           locked_until = NULL, updated_at = NOW()
       WHERE id = $1`,
      [row.id],
    );
    const admin = toAdmin({ ...row, last_login_at: new Date() });
    const mfaVerified = admin.mfaEnabled;
    const platformSessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await controlPool.query(
      `INSERT INTO platform_auth_sessions
        (id, platform_user_id, ip_address, user_agent, device_info, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        platformSessionId,
        admin.id,
        context?.ipAddress || null,
        context?.userAgent || null,
        context?.userAgent || null,
        expiresAt,
      ],
    );
    const token = this.issueToken(admin, mfaVerified, platformSessionId);
    await PlatformAuditService.log({
      actorPlatformUserId: admin.id,
      action: "PLATFORM_LOGIN",
      entityType: "PLATFORM_USER",
      entityId: admin.id,
      description: "Vendor Super Admin signed in to Platform Control",
      metadata: { mfaVerified },
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
    });
    return {
      token,
      admin,
      platformSessionId,
      mfaSetupRequired: !admin.mfaEnabled,
    };
  }

  static completeMfaEnrollment(admin: PlatformAdmin, platformSessionId: string) {
    return {
      admin: { ...admin, mfaEnabled: true },
      token: this.issueToken(
        { ...admin, mfaEnabled: true },
        true,
        platformSessionId,
      ),
    };
  }

  static setCookie(res: Response, token: string) {
    res.cookie(PLATFORM_COOKIE, token, cookieOptions());
  }

  static clearCookie(res: Response) {
    const { maxAge: _maxAge, ...options } = cookieOptions();
    res.clearCookie(PLATFORM_COOKIE, options);
  }

  static readToken(req: Request) {
    const cookieToken = parseCookies(req.headers.cookie).get(PLATFORM_COOKIE);
    if (cookieToken) return cookieToken;
    const header = req.headers.authorization;
    return header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  }

  static decode(token: string) {
    return jwt.verify(token, env.jwtSecret) as jwt.JwtPayload & {
      platformUserId: string;
      platformSessionId: string;
      role: string;
      mfaVerified?: boolean;
    };
  }

  static async assertSession(platformSessionId: string, platformUserId: string) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `UPDATE platform_auth_sessions
       SET last_seen_at = NOW()
       WHERE id = $1 AND platform_user_id = $2
         AND revoked_at IS NULL AND expires_at > NOW()
       RETURNING id`,
      [platformSessionId, platformUserId],
    );
    if (result.rowCount !== 1) {
      throw new AppError("Platform session is expired or revoked", 401);
    }
  }

  static async listSessions(platformUserId: string, currentSessionId: string) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT id, ip_address, user_agent, device_info, last_seen_at,
              expires_at, revoked_at, created_at
       FROM platform_auth_sessions
       WHERE platform_user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [platformUserId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      ipAddress: row.ip_address || null,
      userAgent: row.user_agent || null,
      deviceInfo: row.device_info || null,
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      current: row.id === currentSessionId,
    }));
  }

  static async revokeSession(
    platformUserId: string,
    platformSessionId: string,
  ) {
    const result = await controlPool.query(
      `UPDATE platform_auth_sessions SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE id = $1 AND platform_user_id = $2
       RETURNING id`,
      [platformSessionId, platformUserId],
    );
    if (result.rowCount !== 1) {
      throw new AppError("Platform session was not found", 404);
    }
  }

  static async requestPasswordReset(
    identifier: string,
    context?: { ipAddress?: string },
  ) {
    await ensureControlSchema();
    const webhookUrl =
      process.env.PLATFORM_NOTIFICATION_WEBHOOK_URL ||
      process.env.NOTIFICATION_WEBHOOK_URL;
    if (!webhookUrl) {
      throw new AppError("Platform password recovery provider is not configured", 503);
    }
    const result = await controlPool.query(
      `SELECT id, name, email, phone FROM platform_users
       WHERE status = 'ACTIVE' AND (phone = $1 OR LOWER(email) = LOWER($1))
       LIMIT 1`,
      [identifier.trim()],
    );
    // Always return the same result so this endpoint cannot enumerate vendor
    // accounts.
    if (result.rowCount === 0) return;

    const admin = result.rows[0];
    const token = randomBytes(32).toString("hex");
    const tokenHash = resetTokenHash(token);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const id = randomUUID();
    await controlPool.query(
      `UPDATE platform_password_reset_tokens SET used_at = COALESCE(used_at, NOW())
       WHERE platform_user_id = $1 AND used_at IS NULL`,
      [admin.id],
    );
    await controlPool.query(
      `INSERT INTO platform_password_reset_tokens
        (id, platform_user_id, token_hash, expires_at, requested_ip)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, admin.id, tokenHash, expiresAt, context?.ipAddress || null],
    );

    const portalUrl = (
      process.env.PLATFORM_ADMIN_PORTAL_URL || "http://127.0.0.1:5174"
    ).replace(/\/$/, "");
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.NOTIFICATION_WEBHOOK_TOKEN && {
            Authorization: `Bearer ${process.env.NOTIFICATION_WEBHOOK_TOKEN}`,
          }),
        },
        body: JSON.stringify({
          channel: admin.email ? "EMAIL" : "SMS",
          recipient: admin.email || admin.phone,
          template: "PLATFORM_PASSWORD_RESET",
          data: {
            name: admin.name,
            expiresAt: expiresAt.toISOString(),
            resetUrl: `${portalUrl}/?resetToken=${encodeURIComponent(token)}`,
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        throw new Error(`Notification provider returned ${response.status}`);
      }
    } catch (error) {
      await controlPool.query(
        "UPDATE platform_password_reset_tokens SET used_at = NOW() WHERE id = $1",
        [id],
      );
      throw new AppError(
        error instanceof Error
          ? `Unable to deliver platform password reset: ${error.message}`
          : "Unable to deliver platform password reset",
        503,
      );
    }
  }

  static async resetPassword(token: string, password: string) {
    await ensureControlSchema();
    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT id, platform_user_id FROM platform_password_reset_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         FOR UPDATE`,
        [resetTokenHash(token)],
      );
      if (result.rowCount !== 1) {
        throw new AppError("Password reset link is invalid or expired", 400);
      }
      const row = result.rows[0];
      const passwordHash = await bcrypt.hash(password, env.bcryptSaltRounds);
      const userUpdate = await client.query(
        `UPDATE platform_users
         SET password_hash = $2, password_changed_at = NOW(),
             failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
         WHERE id = $1 AND status = 'ACTIVE'`,
        [row.platform_user_id, passwordHash],
      );
      if (userUpdate.rowCount !== 1) {
        throw new AppError("Platform administrator is inactive", 403);
      }
      await client.query(
        "UPDATE platform_password_reset_tokens SET used_at = NOW() WHERE id = $1",
        [row.id],
      );
      await client.query(
        `UPDATE platform_auth_sessions SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE platform_user_id = $1`,
        [row.platform_user_id],
      );
      await client.query(
        `UPDATE platform_support_sessions SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE platform_user_id = $1`,
        [row.platform_user_id],
      );
      await client.query("COMMIT");
      await PlatformAuditService.log({
        actorPlatformUserId: row.platform_user_id,
        action: "PLATFORM_PASSWORD_RESET",
        entityType: "PLATFORM_USER",
        entityId: row.platform_user_id,
        description: "Vendor Super Admin reset the platform password",
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
