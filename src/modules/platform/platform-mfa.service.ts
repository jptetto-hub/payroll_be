import { controlPool, ensureControlSchema } from "../../config/control-db";
import { AppError } from "../../shared/utils/app-error";
import {
  decryptPlatformSecret,
  encryptPlatformSecret,
} from "../../shared/security/platform-secret.util";
import {
  buildTotpUri,
  createTotpSecret,
  verifyTotp,
} from "../../shared/security/totp.util";
import { PlatformAuditService } from "./platform-audit.service";

export class PlatformMfaService {
  static async beginEnrollment(platformUserId: string) {
    await ensureControlSchema();
    const user = await controlPool.query(
      "SELECT id, email, phone, mfa_enabled FROM platform_users WHERE id = $1 AND status = 'ACTIVE'",
      [platformUserId],
    );
    if (!user.rowCount) throw new AppError("Platform administrator was not found", 404);
    if (user.rows[0].mfa_enabled) {
      throw new AppError("MFA is already enabled for this account", 409);
    }
    const secret = createTotpSecret();
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    await controlPool.query(
      `UPDATE platform_users
       SET mfa_pending_secret_encrypted = $2,
           mfa_pending_expires_at = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [platformUserId, encryptPlatformSecret(secret), expiresAt],
    );
    const account = user.rows[0].email || user.rows[0].phone;
    return {
      secret,
      provisioningUri: buildTotpUri({ secret, account }),
      expiresAt: expiresAt.toISOString(),
    };
  }

  static async confirmEnrollment(
    platformUserId: string,
    code: string,
    context?: { ipAddress?: string; userAgent?: string },
  ) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT mfa_pending_secret_encrypted, mfa_pending_expires_at
       FROM platform_users WHERE id = $1 AND status = 'ACTIVE'`,
      [platformUserId],
    );
    const row = result.rows[0];
    if (!row?.mfa_pending_secret_encrypted || !row.mfa_pending_expires_at) {
      throw new AppError("Start MFA enrollment before verifying a code", 409);
    }
    if (new Date(row.mfa_pending_expires_at).getTime() <= Date.now()) {
      throw new AppError("MFA enrollment expired. Start again.", 410);
    }
    const secret = decryptPlatformSecret(row.mfa_pending_secret_encrypted);
    if (!verifyTotp(secret, code)) {
      throw new AppError("Invalid authenticator code", 401);
    }
    await controlPool.query(
      `UPDATE platform_users
       SET mfa_secret_encrypted = mfa_pending_secret_encrypted,
           mfa_pending_secret_encrypted = NULL,
           mfa_pending_expires_at = NULL,
           mfa_enabled = true,
           updated_at = NOW()
       WHERE id = $1`,
      [platformUserId],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: platformUserId,
      action: "MFA_ENABLED",
      entityType: "PLATFORM_USER",
      entityId: platformUserId,
      description: "Vendor Super Admin enabled multi-factor authentication",
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
    });
  }

  static async verifyForLogin(encryptedSecret: string, code?: string | null) {
    if (!code) throw new AppError("Authenticator code is required", 401);
    const secret = decryptPlatformSecret(encryptedSecret);
    if (!verifyTotp(secret, code)) {
      throw new AppError("Invalid authenticator code", 401);
    }
  }
}
