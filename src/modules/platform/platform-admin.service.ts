import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { env } from "../../config/env";
import { AppError } from "../../shared/utils/app-error";

export type PlatformAdminRecord = {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: "SUPER_ADMIN";
  isRoot: boolean;
  mfaEnabled: boolean;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  lastLoginAt: string | null;
  companyIds: string[];
};

const toRecord = (row: any): PlatformAdminRecord => ({
  id: row.id,
  name: row.name,
  email: row.email || null,
  phone: row.phone,
  role: "SUPER_ADMIN",
  isRoot: Boolean(row.is_root),
  mfaEnabled: Boolean(row.mfa_enabled),
  status: row.status,
  createdAt: new Date(row.created_at).toISOString(),
  lastLoginAt: row.last_login_at
    ? new Date(row.last_login_at).toISOString()
    : null,
  companyIds: Array.isArray(row.company_ids)
    ? row.company_ids.filter(Boolean)
    : [],
});

export class PlatformAdminService {
  static async getSetupStatus() {
    await ensureControlSchema();
    const result = await controlPool.query(
      "SELECT COUNT(*)::int AS count FROM platform_users",
    );
    const count = Number(result.rows[0]?.count || 0);
    return { initialized: count > 0, administratorCount: count };
  }

  /**
   * Creates the first platform owner from the Admin Portal. The transaction
   * lock makes the first-run flow safe when two setup requests arrive at the
   * same time. Once an owner exists this endpoint can never create another
   * root account.
   */
  static async initializeRoot(input: {
    name: string;
    email?: string | null;
    phone: string;
    password: string;
  }) {
    await ensureControlSchema();
    if (input.password.length < 12) {
      throw new AppError("Platform administrator password must be at least 12 characters", 400);
    }
    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "payroll-platform-first-run",
      ]);
      const existing = await client.query(
        "SELECT 1 FROM platform_users LIMIT 1",
      );
      if (existing.rowCount) {
        throw new AppError(
          "Platform setup is already complete. Sign in with an existing Super Admin.",
          409,
        );
      }
      const duplicate = await client.query(
        "SELECT 1 FROM platform_users WHERE phone = $1 OR ($2::text IS NOT NULL AND LOWER(email) = LOWER($2))",
        [input.phone.trim(), input.email?.trim().toLowerCase() || null],
      );
      if (duplicate.rowCount) {
        throw new AppError("A platform administrator with this phone or email already exists", 409);
      }
      const passwordHash = await bcrypt.hash(input.password, env.bcryptSaltRounds);
      const id = randomUUID();
      await client.query(
        `INSERT INTO platform_users
          (id, name, email, phone, password_hash, role, is_root, status)
         VALUES ($1, $2, $3, $4, $5, 'SUPER_ADMIN', true, 'ACTIVE')`,
        [
          id,
          input.name.trim(),
          input.email?.trim().toLowerCase() || null,
          input.phone.trim(),
          passwordHash,
        ],
      );
      await client.query("COMMIT");
      return (await this.list()).find((item) => item.id === id)!;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  static async list() {
    await ensureControlSchema();
    const result = await controlPool.query(
      `SELECT pu.id, pu.name, pu.email, pu.phone, pu.role, pu.is_root, pu.mfa_enabled, pu.status,
              pu.created_at, pu.last_login_at,
              COALESCE(array_agg(pca.company_id) FILTER (WHERE pca.company_id IS NOT NULL), '{}') AS company_ids
       FROM platform_users pu
       LEFT JOIN platform_company_admins pca ON pca.platform_user_id = pu.id
       GROUP BY pu.id
       ORDER BY pu.name ASC`,
    );
    return result.rows.map(toRecord);
  }

  static async create(input: {
    name: string;
    email?: string | null;
    phone: string;
    password: string;
    companyIds?: string[];
  }) {
    await ensureControlSchema();
    const name = input.name.trim();
    const phone = input.phone.trim();
    const email = input.email?.trim().toLowerCase() || null;
    if (input.password.length < 12) {
      throw new AppError("Platform administrator password must be at least 12 characters", 400);
    }
    const duplicate = await controlPool.query(
      "SELECT 1 FROM platform_users WHERE phone = $1 OR ($2::text IS NOT NULL AND LOWER(email) = LOWER($2))",
      [phone, email],
    );
    if (duplicate.rowCount) {
      throw new AppError("A platform administrator with this phone or email already exists", 409);
    }
    const companyIds = [...new Set(input.companyIds || [])];
    if (companyIds.length) {
      const companyCount = await controlPool.query(
        "SELECT COUNT(*)::int AS count FROM platform_companies WHERE id = ANY($1::text[])",
        [companyIds],
      );
      if (Number(companyCount.rows[0]?.count || 0) !== companyIds.length) {
        throw new AppError("One or more assigned companies were not found", 404);
      }
    }
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(input.password, env.bcryptSaltRounds);
    await controlPool.query(
      `INSERT INTO platform_users (id, name, email, phone, password_hash, role, is_root, status)
       VALUES ($1, $2, $3, $4, $5, 'SUPER_ADMIN', false, 'ACTIVE')`,
      [id, name, email, phone, passwordHash],
    );
    for (const companyId of companyIds) {
      await controlPool.query(
        `INSERT INTO platform_company_admins (platform_user_id, company_id)
         SELECT $1, id FROM platform_companies WHERE id = $2
         ON CONFLICT (platform_user_id, company_id) DO NOTHING`,
        [id, companyId],
      );
    }
    return (await this.list()).find((item) => item.id === id)!;
  }

  static async setStatus(
    id: string,
    status: "ACTIVE" | "INACTIVE",
    actorId?: string,
  ) {
    await ensureControlSchema();
    if (status === "INACTIVE") {
      if (id === actorId) {
        throw new AppError(
          "Revoke your own device session instead of deactivating your account",
          409,
        );
      }
      const active = await controlPool.query(
        "SELECT COUNT(*)::int AS count FROM platform_users WHERE status = 'ACTIVE'",
      );
      if (Number(active.rows[0]?.count || 0) <= 1) {
        throw new AppError("At least one active platform administrator is required", 409);
      }
    }
    const result = await controlPool.query(
      `UPDATE platform_users SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, email, phone, role, is_root, mfa_enabled, status, created_at, last_login_at,
         ARRAY(SELECT company_id FROM platform_company_admins WHERE platform_user_id = platform_users.id) AS company_ids`,
      [id, status],
    );
    if (result.rowCount === 0) throw new AppError("Platform administrator was not found", 404);
    if (status === "INACTIVE") {
      await Promise.all([
        controlPool.query(
          `UPDATE platform_auth_sessions SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE platform_user_id = $1`,
          [id],
        ),
        controlPool.query(
          `UPDATE platform_support_sessions SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE platform_user_id = $1`,
          [id],
        ),
      ]);
    }
    return toRecord(result.rows[0]);
  }
}
