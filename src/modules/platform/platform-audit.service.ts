import { createHash, randomUUID } from "node:crypto";
import { controlPool, ensureControlSchema } from "../../config/control-db";

type PlatformAuditInput = {
  actorPlatformUserId?: string | null;
  companyId?: string | null;
  supportSessionId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export class PlatformAuditService {
  static async log(input: PlatformAuditInput) {
    await ensureControlSchema();
    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('platform-audit-hash-chain'))",
      );
      const previous = await client.query(
        "SELECT entry_hash FROM platform_audit_logs ORDER BY created_at DESC, id DESC LIMIT 1",
      );
      const id = randomUUID();
      const createdAt = new Date();
      const previousHash = previous.rows[0]?.entry_hash || null;
      const metadata = input.metadata || {};
      const canonical = JSON.stringify({
        id,
        actorPlatformUserId: input.actorPlatformUserId || null,
        companyId: input.companyId || null,
        supportSessionId: input.supportSessionId || null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId || null,
        description: input.description,
        metadata,
        ipAddress: input.ipAddress || null,
        userAgent: input.userAgent || null,
        previousHash,
        createdAt: createdAt.toISOString(),
      });
      const entryHash = createHash("sha256").update(canonical).digest("hex");
      await client.query(
        `INSERT INTO platform_audit_logs
          (id, actor_platform_user_id, company_id, support_session_id, action,
           entity_type, entity_id, description, metadata, ip_address, user_agent,
           previous_hash, entry_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14)`,
        [
          id,
          input.actorPlatformUserId || null,
          input.companyId || null,
          input.supportSessionId || null,
          input.action,
          input.entityType,
          input.entityId || null,
          input.description,
          JSON.stringify(metadata),
          input.ipAddress || null,
          input.userAgent || null,
          previousHash,
          entryHash,
          createdAt,
        ],
      );
      await client.query("COMMIT");
      return { id, entryHash, createdAt: createdAt.toISOString() };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  static async list(limit = 100) {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT pal.id, pal.action, pal.entity_type, pal.entity_id,
              pal.description, pal.metadata, pal.ip_address, pal.user_agent,
              pal.previous_hash, pal.entry_hash, pal.created_at,
              pu.name AS actor_name, pc.name AS company_name, pc.slug AS company_slug
       FROM platform_audit_logs pal
       LEFT JOIN platform_users pu ON pu.id = pal.actor_platform_user_id
       LEFT JOIN platform_companies pc ON pc.id = pal.company_id
       ORDER BY pal.created_at DESC, pal.id DESC
       LIMIT $1`,
      [Math.min(Math.max(limit, 1), 500)],
    );
    return result.rows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      description: row.description,
      metadata: row.metadata,
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      previousHash: row.previous_hash,
      entryHash: row.entry_hash,
      createdAt: new Date(row.created_at).toISOString(),
      actorName: row.actor_name || "System",
      companyName: row.company_name || null,
      companySlug: row.company_slug || null,
    }));
  }
}
