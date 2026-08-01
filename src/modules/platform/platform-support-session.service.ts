import { createHash, randomBytes, randomUUID } from "node:crypto";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { env } from "../../config/env";
import { AppError } from "../../shared/utils/app-error";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformAuthService, type PlatformAdmin } from "./platform-auth.service";
import { PlatformCompanyService, type PlatformCompany } from "./platform-company.service";

const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type ExchangedSupportSession = {
  id: string;
  reason: string;
  ticketReference: string | null;
  expiresAt: string;
  admin: PlatformAdmin;
  company: PlatformCompany;
};

export class PlatformSupportSessionService {
  static async create(
    platformUserId: string,
    companySlug: string,
    input: { reason: string; ticketReference?: string | null; durationMinutes?: number },
    context?: { ipAddress?: string; userAgent?: string },
  ) {
    await ensureControlSchema();
    const appUrl = env.platformAppUrl?.replace(/\/+$/, "");
    if (!appUrl) {
      throw new AppError("PLATFORM_APP_URL is required for vendor support sessions", 503);
    }
    const company = await PlatformCompanyService.getBySlug(companySlug);
    await PlatformCompanyService.assertPlatformAdminCanManage(
      platformUserId,
      company.id,
    );
    const durationMinutes = Math.min(
      Math.max(Number(input.durationMinutes || 30), 5),
      60,
    );
    const token = randomBytes(32).toString("base64url");
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + durationMinutes * 60_000);
    await controlPool.query(
      `INSERT INTO platform_support_sessions
        (id, platform_user_id, company_id, reason, ticket_reference,
         token_hash, expires_at, created_ip, created_user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        platformUserId,
        company.id,
        input.reason.trim(),
        input.ticketReference?.trim() || null,
        tokenHash(token),
        expiresAt,
        context?.ipAddress || null,
        context?.userAgent || null,
      ],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: platformUserId,
      companyId: company.id,
      supportSessionId: id,
      action: "SUPPORT_SESSION_CREATED",
      entityType: "SUPPORT_SESSION",
      entityId: id,
      description: `Vendor support access created for ${company.name}`,
      metadata: {
        reason: input.reason.trim(),
        ticketReference: input.ticketReference?.trim() || null,
        durationMinutes,
      },
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
    });
    const fragment = new URLSearchParams({ company: company.slug, token });
    return {
      id,
      expiresAt: expiresAt.toISOString(),
      entryUrl: `${appUrl}/vendor-support#${fragment.toString()}`,
    };
  }

  static async exchange(
    companySlug: string,
    token: string,
    context?: { ipAddress?: string; userAgent?: string },
  ): Promise<ExchangedSupportSession> {
    await ensureControlSchema();
    const lookup = await controlPool.query(
      `SELECT platform_user_id, company_id
       FROM platform_support_sessions
       WHERE token_hash = $1`,
      [tokenHash(token)],
    );
    const candidate = lookup.rows[0];
    if (!candidate) {
      throw new AppError("Invalid vendor support link", 401);
    }
    const [admin, company] = await Promise.all([
      PlatformAuthService.findById(candidate.platform_user_id),
      PlatformCompanyService.getBySlug(companySlug),
    ]);
    if (!admin.mfaEnabled) {
      throw new AppError("Vendor MFA is required", 403);
    }
    if (company.id !== candidate.company_id) {
      throw new AppError("Invalid vendor support link", 401);
    }
    await PlatformCompanyService.assertPlatformAdminCanManage(admin.id, company.id);

    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT pss.*, pc.slug AS company_slug
         FROM platform_support_sessions pss
         JOIN platform_companies pc ON pc.id = pss.company_id
         WHERE pss.token_hash = $1
         FOR UPDATE`,
        [tokenHash(token)],
      );
      const row = result.rows[0];
      if (!row || row.company_slug !== companySlug.trim().toLowerCase()) {
        throw new AppError("Invalid vendor support link", 401);
      }
      if (row.exchanged_at || row.revoked_at) {
        throw new AppError("Vendor support link has already been used or revoked", 410);
      }
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        throw new AppError("Vendor support link has expired", 410);
      }
      await client.query(
        `UPDATE platform_support_sessions
         SET exchanged_at = NOW(), last_used_at = NOW()
         WHERE id = $1`,
        [row.id],
      );
      await client.query("COMMIT");

      await PlatformAuditService.log({
        actorPlatformUserId: admin.id,
        companyId: company.id,
        supportSessionId: row.id,
        action: "SUPPORT_SESSION_ENTERED",
        entityType: "SUPPORT_SESSION",
        entityId: row.id,
        description: `Vendor entered ${company.name} through an approved support session`,
        metadata: { reason: row.reason, ticketReference: row.ticket_reference },
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
      });
      return {
        id: row.id,
        reason: row.reason,
        ticketReference: row.ticket_reference || null,
        expiresAt: new Date(row.expires_at).toISOString(),
        admin,
        company,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  static async assertActive(
    supportSessionId: string,
    platformUserId: string,
    companyId: string,
  ) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `UPDATE platform_support_sessions
       SET last_used_at = NOW()
       WHERE id = $1 AND platform_user_id = $2 AND company_id = $3
         AND exchanged_at IS NOT NULL AND revoked_at IS NULL AND expires_at > NOW()
       RETURNING expires_at, reason, ticket_reference`,
      [supportSessionId, platformUserId, companyId],
    );
    if (!result.rowCount) {
      throw new AppError("Vendor support session expired or was revoked", 401);
    }
    return {
      expiresAt: new Date(result.rows[0].expires_at).toISOString(),
      reason: result.rows[0].reason,
      ticketReference: result.rows[0].ticket_reference || null,
    };
  }
}
