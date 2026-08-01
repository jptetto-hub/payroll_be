import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { AppError } from "../../shared/utils/app-error";
import { PlatformAuditService } from "./platform-audit.service";
import { getTenantContext } from "../../config/tenant-context";
import { prisma } from "../../config/prisma";
import {
  migrateTenantDatabase,
  PlatformCompanyService,
} from "./platform-company.service";
import { PlatformReleaseGateService } from "./platform-release-gate.service";
import { PlatformIntegrationService } from "./platform-integration.service";

export class PlatformOperationsService {
  private static expectedMigrationName() {
    const directory = path.resolve(__dirname, "../../../prisma/migrations");
    try {
      return fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
        .at(-1) || null;
    } catch {
      return null;
    }
  }
  static async assertEmployeeCapacity() {
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 500);
    const result = await controlPool.query(
      `SELECT employee_limit FROM platform_subscriptions
       WHERE company_id = $1 AND status IN ('TRIAL', 'ACTIVE')`,
      [tenant.id],
    );
    if (!result.rowCount) throw new AppError("Company subscription is not active", 402);
    const limit = result.rows[0].employee_limit;
    if (limit !== null && (await prisma.employee.count()) >= Number(limit)) {
      throw new AppError("Company employee limit has been reached", 402);
    }
  }

  static async updateSubscription(
    companySlug: string,
    input: {
      planCode: string;
      status: "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED";
      employeeLimit?: number | null;
      currentPeriodEnd?: string | null;
      trialEndsAt?: string | null;
      featureEntitlements?: Record<string, boolean>;
    },
    actorId: string,
  ) {
    await ensureControlSchema();
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    if (
      await PlatformReleaseGateService.isReady(
        company.id,
        "SUBSCRIPTION_BILLING",
      )
    ) {
      throw new AppError(
        "Subscription is controlled by the signed billing provider. Move its release gate out of Ready before making a manual change.",
        409,
      );
    }
    await controlPool.query(
      `INSERT INTO platform_subscriptions
        (company_id, plan_code, status, employee_limit, current_period_end,
         trial_ends_at, feature_entitlements, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
       ON CONFLICT (company_id) DO UPDATE SET
         plan_code = EXCLUDED.plan_code,
         status = EXCLUDED.status,
         employee_limit = EXCLUDED.employee_limit,
         current_period_end = EXCLUDED.current_period_end,
         trial_ends_at = EXCLUDED.trial_ends_at,
         feature_entitlements = EXCLUDED.feature_entitlements,
         updated_at = NOW()`,
      [
        company.id,
        input.planCode.trim().toUpperCase(),
        input.status,
        input.employeeLimit ?? null,
        input.currentPeriodEnd ? new Date(input.currentPeriodEnd) : null,
        input.trialEndsAt ? new Date(input.trialEndsAt) : null,
        JSON.stringify(input.featureEntitlements || {}),
      ],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "SUBSCRIPTION_UPDATED",
      entityType: "SUBSCRIPTION",
      entityId: company.id,
      description: `Subscription updated for ${company.name}`,
      metadata: input,
    });
    return this.getOperations(companySlug, actorId);
  }

  static async getOperations(companySlug: string, actorId?: string) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    const [subscription, migration, health, backup, releaseGates, integrations, billingEvents, invoices, recoveryDrills, acceptanceTests] = await Promise.all([
      controlPool.query("SELECT * FROM platform_subscriptions WHERE company_id = $1", [company.id]),
      controlPool.query("SELECT * FROM tenant_schema_versions WHERE company_id = $1", [company.id]),
      controlPool.query("SELECT * FROM tenant_health_checks WHERE company_id = $1", [company.id]),
      controlPool.query(
        "SELECT * FROM backup_verifications WHERE company_id = $1 ORDER BY verified_at DESC LIMIT 1",
        [company.id],
      ),
      PlatformReleaseGateService.list(company.id),
      PlatformIntegrationService.list(company.id),
      controlPool.query(
        `SELECT provider, event_id, event_type, status, error_message, received_at, processed_at
         FROM platform_billing_events WHERE company_id = $1
         ORDER BY received_at DESC LIMIT 10`,
        [company.id],
      ),
      controlPool.query(
        `SELECT provider, provider_invoice_id, invoice_number, currency_code,
                subtotal_minor, tax_minor, total_minor, status, issued_at, paid_at
         FROM platform_invoices WHERE company_id = $1
         ORDER BY issued_at DESC NULLS LAST, created_at DESC LIMIT 10`,
        [company.id],
      ),
      controlPool.query(
        `SELECT id, drill_type, status, started_at, completed_at,
                recovery_point_at, rpo_seconds, rto_seconds,
                evidence_reference, notes, created_at
         FROM platform_recovery_drills WHERE company_id = $1
         ORDER BY completed_at DESC LIMIT 20`,
        [company.id],
      ),
      controlPool.query(
        `SELECT id, capability, test_type, status, completed_at,
                evidence_reference, notes, created_at
         FROM platform_acceptance_tests WHERE company_id = $1
         ORDER BY completed_at DESC LIMIT 100`,
        [company.id],
      ),
    ]);
    return {
      subscription: subscription.rows[0] || null,
      migration: migration.rows[0] || null,
      health: health.rows[0] || null,
      latestBackupVerification: backup.rows[0] || null,
      releaseGates,
      releaseReadiness: {
        ready: releaseGates.filter((gate) => gate.status === "READY").length,
        total: releaseGates.length,
        productionReady: releaseGates.every((gate) => gate.status === "READY"),
      },
      integrations,
      recentBillingEvents: billingEvents.rows,
      recentInvoices: invoices.rows,
      recoveryDrills: recoveryDrills.rows,
      acceptanceTests: acceptanceTests.rows,
      infrastructure: {
        readReplicaConfigured:
          Boolean(company.readDatabaseUrl) &&
          company.readDatabaseUrl !== company.databaseUrl,
      },
    };
  }

  static async updateInfrastructure(
    companySlug: string,
    input: { readDatabaseUrl: string | null },
    actorId: string,
  ) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    let replicaDetails: Record<string, unknown> | null = null;
    if (input.readDatabaseUrl) {
      const parsed = new URL(input.readDatabaseUrl);
      if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
        throw new AppError("Read replica URL must use PostgreSQL", 400);
      }
      if (parsed.pathname.replace(/^\//, "") !== company.databaseName) {
        throw new AppError(
          "Read replica URL must target the same company database name",
          400,
        );
      }
      const replica = new Client({ connectionString: input.readDatabaseUrl });
      try {
        await replica.connect();
        const verification = await replica.query(
          `SELECT pg_is_in_recovery() AS is_standby,
                  current_setting('transaction_read_only') AS read_only,
                  pg_last_xact_replay_timestamp() AS replay_timestamp`,
        );
        if (
          verification.rows[0]?.is_standby !== true ||
          verification.rows[0]?.read_only !== "on"
        ) {
          throw new AppError(
            "The supplied endpoint is not a read-only PostgreSQL standby",
            409,
          );
        }
        replicaDetails = {
          isStandby: true,
          readOnly: true,
          replayTimestamp: verification.rows[0]?.replay_timestamp || null,
        };
      } finally {
        await replica.end().catch(() => undefined);
      }
    }
    await controlPool.query(
      `UPDATE platform_companies
       SET read_database_url = $2, updated_at = NOW() WHERE id = $1`,
      [company.id, input.readDatabaseUrl],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "READ_REPLICA_CONFIGURED",
      entityType: "TENANT_INFRASTRUCTURE",
      entityId: company.id,
      description: input.readDatabaseUrl
        ? `Verified read-only standby configured for ${company.name}`
        : `Read-only standby removed for ${company.name}`,
      metadata: { configured: Boolean(input.readDatabaseUrl), replicaDetails },
    });
    return this.checkHealth(companySlug, actorId);
  }

  static async recordRecoveryDrill(
    companySlug: string,
    input: {
      drillType: "STANDBY_FAILOVER" | "PITR" | "LOGICAL_RESTORE";
      status: "PASSED" | "FAILED";
      startedAt: string;
      completedAt: string;
      recoveryPointAt?: string | null;
      rpoSeconds?: number | null;
      rtoSeconds: number;
      evidenceReference: string;
      notes?: string | null;
    },
    actorId: string,
  ) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    const startedAt = new Date(input.startedAt);
    const completedAt = new Date(input.completedAt);
    if (completedAt <= startedAt) {
      throw new AppError("Recovery drill completion must follow its start", 400);
    }
    const measuredRto = Math.round(
      (completedAt.getTime() - startedAt.getTime()) / 1000,
    );
    if (Math.abs(measuredRto - input.rtoSeconds) > 60) {
      throw new AppError(
        "Recorded RTO must match the drill start and completion timestamps",
        400,
      );
    }
    await controlPool.query(
      `INSERT INTO platform_recovery_drills
        (id, company_id, drill_type, status, started_at, completed_at,
         recovery_point_at, rpo_seconds, rto_seconds, evidence_reference,
         notes, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        company.id,
        input.drillType,
        input.status,
        startedAt,
        completedAt,
        input.recoveryPointAt ? new Date(input.recoveryPointAt) : null,
        input.rpoSeconds ?? null,
        input.rtoSeconds,
        input.evidenceReference.trim(),
        input.notes?.trim() || null,
        actorId,
      ],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "RECOVERY_DRILL_RECORDED",
      entityType: "RECOVERY_DRILL",
      entityId: input.drillType,
      description: `${input.drillType} drill recorded as ${input.status} for ${company.name}`,
      metadata: {
        rpoSeconds: input.rpoSeconds ?? null,
        rtoSeconds: input.rtoSeconds,
        evidenceReference: input.evidenceReference.trim(),
      },
    });
    return this.getOperations(companySlug, actorId);
  }

  static async recordAcceptanceTest(
    companySlug: string,
    input: {
      capability: string;
      testType: string;
      status: "PASSED" | "FAILED";
      completedAt: string;
      evidenceReference: string;
      notes?: string | null;
    },
    actorId: string,
  ) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    const allowed: Record<string, string[]> = {
      STATUTORY_FILING: ["QUALIFIED_REVIEW", "GOVERNMENT_UTILITY_ACCEPTANCE"],
      BIOMETRIC_ATTENDANCE: ["SIGNATURE_VALIDATION", "REPLAY_REJECTION", "PUNCH_RECONCILIATION"],
      BANK_INTEGRATION: ["PROVIDER_FORMAT_ACCEPTANCE", "IDEMPOTENCY", "PAYMENT_RECONCILIATION"],
      BUSINESS_INTEGRATIONS: ["SANDBOX_SYNC", "IDEMPOTENCY", "DATA_RECONCILIATION"],
      WHATSAPP_DELIVERY: ["TEMPLATE_APPROVAL", "CONSENT_FLOW", "DELIVERY_WEBHOOK"],
      SUBSCRIPTION_BILLING: ["SIGNED_WEBHOOK", "INVOICE_TAX_REVIEW", "BILLING_RECONCILIATION"],
      DISASTER_RECOVERY: ["STANDBY_FAILOVER", "PITR"],
    };
    if (!allowed[input.capability]?.includes(input.testType)) {
      throw new AppError("Acceptance test type does not match the selected capability", 400);
    }
    const completedAt = new Date(input.completedAt);
    if (completedAt > new Date()) throw new AppError("Acceptance test completion cannot be in the future", 400);
    await ensureControlSchema();
    const id = randomUUID();
    await controlPool.query(
      `INSERT INTO platform_acceptance_tests
        (id, company_id, capability, test_type, status, completed_at,
         evidence_reference, notes, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, company.id, input.capability, input.testType, input.status, completedAt, input.evidenceReference.trim(), input.notes?.trim() || null, actorId],
    );
    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "ACCEPTANCE_TEST_RECORDED",
      entityType: "ACCEPTANCE_TEST",
      entityId: id,
      description: `${input.capability}/${input.testType} recorded as ${input.status} for ${company.name}`,
      metadata: { capability: input.capability, testType: input.testType, status: input.status, completedAt, evidenceReference: input.evidenceReference.trim() },
    });
    return this.getOperations(companySlug, actorId);
  }

  static async checkHealth(companySlug: string, actorId?: string) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    const startedAt = Date.now();
    let databaseStatus = "HEALTHY";
    let migrationName: string | null = null;
    let errorMessage: string | null = null;
    let workerStatus = "UNKNOWN";
    let replicationLagSeconds: number | null = null;
    const expectedMigrationName = this.expectedMigrationName();
    const client = new Client({ connectionString: company.databaseUrl });
    try {
      await client.connect();
      await client.query("SELECT 1");
      const migration = await client.query(
        `SELECT migration_name FROM _prisma_migrations
         WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
         ORDER BY finished_at DESC LIMIT 1`,
      );
      migrationName = migration.rows[0]?.migration_name || null;
      const heartbeat = await client.query(
        `SELECT "lastSeenAt" FROM "WorkerHeartbeat"
         WHERE name = $1 ORDER BY "lastSeenAt" DESC LIMIT 1`,
        [`payroll-worker:${company.slug}`],
      );
      workerStatus = heartbeat.rows[0]?.lastSeenAt &&
        Date.now() - new Date(heartbeat.rows[0].lastSeenAt).getTime() < 120_000
        ? "HEALTHY" : "STALE";
    } catch (error) {
      databaseStatus = "UNHEALTHY";
      errorMessage = error instanceof Error ? error.message : "Database health check failed";
    } finally {
      await client.end().catch(() => undefined);
    }
    if (company.readDatabaseUrl && company.readDatabaseUrl !== company.databaseUrl) {
      const replica = new Client({ connectionString: company.readDatabaseUrl });
      try {
        await replica.connect();
        const lag = await replica.query(
          "SELECT EXTRACT(EPOCH FROM (NOW() - pg_last_xact_replay_timestamp()))::int AS lag_seconds",
        );
        replicationLagSeconds = lag.rows[0]?.lag_seconds == null ? null : Number(lag.rows[0].lag_seconds);
      } catch (error) {
        workerStatus = workerStatus === "HEALTHY" ? "HEALTHY" : workerStatus;
        errorMessage = `${errorMessage ? `${errorMessage}; ` : ""}read replica check failed`;
      } finally {
        await replica.end().catch(() => undefined);
      }
    }
    const backup = await controlPool.query(
      "SELECT status, verified_at FROM backup_verifications WHERE company_id = $1 ORDER BY verified_at DESC LIMIT 1",
      [company.id],
    );
    const backupStatus = backup.rows[0]?.status === "PASSED" &&
      Date.now() - new Date(backup.rows[0].verified_at).getTime() < 48 * 60 * 60 * 1000
      ? "HEALTHY" : backup.rows[0]?.status || "MISSING";
    await controlPool.query(
      `INSERT INTO tenant_health_checks
        (company_id, database_status, worker_status, backup_status, replication_lag_seconds, last_checked_at, details)
       VALUES ($1, $2, $3, $4, $5, NOW(), $6::jsonb)
       ON CONFLICT (company_id) DO UPDATE SET
         database_status = EXCLUDED.database_status,
         worker_status = EXCLUDED.worker_status,
         backup_status = EXCLUDED.backup_status,
         replication_lag_seconds = EXCLUDED.replication_lag_seconds,
         last_checked_at = NOW(), details = EXCLUDED.details`,
      [
        company.id,
        databaseStatus,
        workerStatus,
        backupStatus,
        replicationLagSeconds,
        JSON.stringify({
          latencyMs: Date.now() - startedAt,
          errorMessage,
          expectedMigrationName,
          currentMigrationName: migrationName,
        }),
      ],
    );
    await controlPool.query(
      `INSERT INTO tenant_schema_versions
        (company_id, migration_name, migration_status, checked_at, error_message)
       VALUES ($1, $2, $3, NOW(), $4)
       ON CONFLICT (company_id) DO UPDATE SET
         migration_name = EXCLUDED.migration_name,
         migration_status = EXCLUDED.migration_status,
         checked_at = NOW(), error_message = EXCLUDED.error_message`,
      [
        company.id,
        migrationName,
        databaseStatus !== "HEALTHY"
          ? "FAILED"
          : expectedMigrationName && migrationName !== expectedMigrationName
            ? "PENDING"
            : "CURRENT",
        errorMessage,
      ],
    );
    return this.getOperations(companySlug, actorId);
  }

  static async migrate(companySlug: string, actorId: string) {
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(actorId, company.id);
    await controlPool.query(
      `INSERT INTO tenant_schema_versions (company_id, migration_status, checked_at)
       VALUES ($1, 'RUNNING', NOW())
       ON CONFLICT (company_id) DO UPDATE SET migration_status = 'RUNNING', checked_at = NOW(), error_message = NULL`,
      [company.id],
    );
    try {
      await migrateTenantDatabase(company.databaseUrl);
      const result = await this.checkHealth(companySlug, actorId);
      await PlatformAuditService.log({
        actorPlatformUserId: actorId,
        companyId: company.id,
        action: "TENANT_MIGRATED",
        entityType: "TENANT_DATABASE",
        entityId: company.id,
        description: `Tenant migrations applied to ${company.name}`,
      });
      return result;
    } catch (error) {
      await controlPool.query(
        `UPDATE tenant_schema_versions SET migration_status = 'FAILED',
         checked_at = NOW(), error_message = $2 WHERE company_id = $1`,
        [company.id, error instanceof Error ? error.message : "Migration failed"],
      );
      throw error;
    }
  }

  static async recordBackupVerification(input: {
    companyId: string;
    objectKey: string;
    checksum?: string | null;
    status: string;
    details?: Record<string, unknown>;
  }) {
    await ensureControlSchema();
    await controlPool.query(
      `INSERT INTO backup_verifications
        (id, company_id, object_key, checksum, status, details)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [randomUUID(), input.companyId, input.objectKey, input.checksum || null, input.status, JSON.stringify(input.details || {})],
    );
  }
}
