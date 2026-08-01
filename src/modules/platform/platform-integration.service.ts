import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { AuditActorType } from "@prisma/client";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { runWithTenant } from "../../config/tenant-context";
import {
  decryptPlatformSecret,
  encryptPlatformSecret,
} from "../../shared/security/platform-secret.util";
import { AppError } from "../../shared/utils/app-error";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { WorkforceService } from "../workforce/workforce.service";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformCompanyService } from "./platform-company.service";
import { PlatformReleaseGateService } from "./platform-release-gate.service";

const MAX_CLOCK_SKEW_MS = Number(
  process.env.INTEGRATION_WEBHOOK_MAX_SKEW_MS || 5 * 60 * 1000,
);

const publicCredential = (row: any) => ({
  id: row.id,
  kind: row.kind,
  displayName: row.display_name,
  status: row.status,
  lastRotatedAt: row.last_rotated_at,
  revokedAt: row.revoked_at,
  createdAt: row.created_at,
});

const signatureDigest = (
  secret: string,
  timestamp: string,
  eventId: string,
  rawBody: Buffer,
) =>
  createHmac("sha256", secret)
    .update(timestamp)
    .update(".")
    .update(eventId)
    .update(".")
    .update(rawBody)
    .digest("hex");

const secureCompare = (left: string, right: string) => {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    leftBuffer.length > 0 &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
};

export class PlatformIntegrationService {
  static async list(companyId: string) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT id, kind, display_name, status, last_rotated_at, revoked_at, created_at
       FROM platform_integration_credentials
       WHERE company_id = $1 ORDER BY kind ASC`,
      [companyId],
    );
    return result.rows.map(publicCredential);
  }

  static async rotateBiometricSecret(
    companySlug: string,
    displayName: string,
    actorId: string,
  ) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(
      actorId,
      company.id,
    );
    await ensureControlSchema();
    const secret = randomBytes(32).toString("base64url");
    const result = await controlPool.query(
      `INSERT INTO platform_integration_credentials
        (id, company_id, kind, display_name, secret_encrypted, status, created_by,
         last_rotated_at, revoked_at, updated_at)
       VALUES ($1, $2, 'BIOMETRIC', $3, $4, 'ACTIVE', $5, NOW(), NULL, NOW())
       ON CONFLICT (company_id, kind) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         secret_encrypted = EXCLUDED.secret_encrypted,
         status = 'ACTIVE',
         created_by = EXCLUDED.created_by,
         last_rotated_at = NOW(),
         revoked_at = NULL,
         updated_at = NOW()
       RETURNING id, kind, display_name, status, last_rotated_at, revoked_at, created_at`,
      [
        randomUUID(),
        company.id,
        displayName.trim(),
        encryptPlatformSecret(secret),
        actorId,
      ],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "INTEGRATION_SECRET_ROTATED",
      entityType: "INTEGRATION_CREDENTIAL",
      entityId: result.rows[0].id,
      description: `Biometric signing secret rotated for ${company.name}`,
      metadata: { kind: "BIOMETRIC", displayName: displayName.trim() },
    });
    return {
      integration: publicCredential(result.rows[0]),
      signingSecret: secret,
      warning:
        "Copy this secret now. It is encrypted at rest and will not be shown again.",
      signatureFormat:
        "hex(HMAC-SHA256(secret, timestamp + '.' + eventId + '.' + rawRequestBody))",
    };
  }

  static async revokeBiometric(
    companySlug: string,
    actorId: string,
  ) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(
      actorId,
      company.id,
    );
    const result = await controlPool.query(
      `UPDATE platform_integration_credentials
       SET status = 'INACTIVE', revoked_at = NOW(), updated_at = NOW()
       WHERE company_id = $1 AND kind = 'BIOMETRIC'
       RETURNING id, kind, display_name, status, last_rotated_at, revoked_at, created_at`,
      [company.id],
    );
    if (!result.rowCount) {
      throw new AppError("Biometric integration credential was not found", 404);
    }
    await PlatformReleaseGateService.update(
      companySlug,
      "BIOMETRIC_ATTENDANCE",
      {
        status: "CONFIGURING",
        notes: "Signing credential was revoked; rotate and retest before enabling.",
      },
      actorId,
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "INTEGRATION_REVOKED",
      entityType: "INTEGRATION_CREDENTIAL",
      entityId: result.rows[0].id,
      description: `Biometric integration revoked for ${company.name}`,
    });
    return publicCredential(result.rows[0]);
  }

  static async ingestBiometric(input: {
    companySlug: string;
    timestamp: string;
    eventId: string;
    signature: string;
    rawBody: Buffer;
    punches: any[];
  }) {
    const company = await PlatformCompanyService.getBySlug(input.companySlug);
    await PlatformReleaseGateService.assertReady(
      company.id,
      "BIOMETRIC_ATTENDANCE",
    );
    const timestampMs = Number(input.timestamp);
    const normalizedTimestampMs =
      timestampMs < 10_000_000_000 ? timestampMs * 1000 : timestampMs;
    if (
      !Number.isFinite(normalizedTimestampMs) ||
      Math.abs(Date.now() - normalizedTimestampMs) > MAX_CLOCK_SKEW_MS
    ) {
      throw new AppError("Biometric webhook timestamp is expired or invalid", 401);
    }
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(input.eventId)) {
      throw new AppError("Biometric webhook event ID is invalid", 400);
    }
    const credentialResult = await controlPool.query(
      `SELECT * FROM platform_integration_credentials
       WHERE company_id = $1 AND kind = 'BIOMETRIC' AND status = 'ACTIVE'`,
      [company.id],
    );
    const credential = credentialResult.rows[0];
    if (!credential) {
      throw new AppError("Biometric signing credential is not active", 401);
    }
    const signature = input.signature.replace(/^sha256=/i, "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(signature)) {
      throw new AppError("Biometric webhook signature is invalid", 401);
    }
    const expected = signatureDigest(
      decryptPlatformSecret(credential.secret_encrypted),
      input.timestamp,
      input.eventId,
      input.rawBody,
    );
    if (!secureCompare(signature, expected)) {
      throw new AppError("Biometric webhook signature verification failed", 401);
    }

    const integrationEventId = randomUUID();
    const payloadHash = createHash("sha256").update(input.rawBody).digest("hex");
    const inserted = await controlPool.query(
      `INSERT INTO platform_integration_events
        (id, company_id, credential_id, kind, event_id, payload_hash, status)
       VALUES ($1, $2, $3, 'BIOMETRIC', $4, $5, 'PROCESSING')
       ON CONFLICT (company_id, kind, event_id) DO NOTHING
       RETURNING id`,
      [
        integrationEventId,
        company.id,
        credential.id,
        input.eventId,
        payloadHash,
      ],
    );
    if (!inserted.rowCount) {
      throw new AppError("Biometric webhook event was already processed", 409);
    }

    try {
      const result = await runWithTenant(company, async () => {
        const imported = await WorkforceService.importTrustedBiometricPunches(
          input.punches,
        );
        await AuditLogService.log({
          action: "CREATE",
          module: "ATTENDANCE_PUNCH",
          entityId: input.eventId,
          actorType: AuditActorType.SYSTEM,
          externalActorId: credential.id,
          actorDisplayName: credential.display_name,
          description: "Signed biometric punch batch ingested",
          newData: imported,
          skipRelationValidation: true,
        });
        return imported;
      });
      await controlPool.query(
        `UPDATE platform_integration_events
         SET status = 'COMPLETED', processed_at = NOW()
         WHERE id = $1`,
        [integrationEventId],
      );
      return { eventId: input.eventId, ...result };
    } catch (error) {
      await controlPool.query(
        `UPDATE platform_integration_events
         SET status = 'FAILED', error_message = $2, processed_at = NOW()
         WHERE id = $1`,
        [
          integrationEventId,
          error instanceof Error ? error.message.slice(0, 1000) : "Ingestion failed",
        ],
      );
      throw error;
    }
  }
}
