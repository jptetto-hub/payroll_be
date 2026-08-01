import { Client, Pool } from "pg";
import { env } from "./env";

if (process.env.NODE_ENV === "production" && !env.controlDatabaseUrl) {
  throw new Error("CONTROL_DATABASE_URL is required in production");
}

export const controlPool = new Pool({
  connectionString: env.controlDatabaseUrl,
  max: Number(process.env.CONTROL_DATABASE_POOL_MAX || 3),
  connectionTimeoutMillis: Number(
    process.env.DATABASE_POOL_CONNECTION_TIMEOUT_MS || 10_000,
  ),
});

let schemaPromise: Promise<void> | undefined;

export const ensureControlSchema = async () => {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const createSchema = () => controlPool.query(`
        CREATE TABLE IF NOT EXISTS platform_companies (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          app_title TEXT,
          database_name TEXT NOT NULL UNIQUE,
          database_url TEXT NOT NULL,
          read_database_url TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          validity_plan TEXT NOT NULL DEFAULT 'LIFETIME',
          valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          valid_until TIMESTAMPTZ,
          manual_deactivation_only BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          deactivated_at TIMESTAMPTZ,
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS platform_companies_status_idx
          ON platform_companies(status);
        ALTER TABLE platform_companies
          ADD COLUMN IF NOT EXISTS validity_plan TEXT NOT NULL DEFAULT 'LIFETIME',
          ADD COLUMN IF NOT EXISTS valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          ADD COLUMN IF NOT EXISTS valid_until TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS manual_deactivation_only BOOLEAN NOT NULL DEFAULT false;
        CREATE TABLE IF NOT EXISTS platform_users (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT,
          phone TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
          is_root BOOLEAN NOT NULL DEFAULT false,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          last_login_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE platform_users
          ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
          ADD COLUMN IF NOT EXISTS is_root BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT,
          ADD COLUMN IF NOT EXISTS mfa_pending_secret_encrypted TEXT,
          ADD COLUMN IF NOT EXISTS mfa_pending_expires_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        CREATE TABLE IF NOT EXISTS platform_auth_sessions (
          id TEXT PRIMARY KEY,
          platform_user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
          ip_address TEXT,
          user_agent TEXT,
          device_info TEXT,
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS platform_auth_sessions_active_idx
          ON platform_auth_sessions(platform_user_id, revoked_at, expires_at);
        CREATE INDEX IF NOT EXISTS platform_auth_sessions_seen_idx
          ON platform_auth_sessions(last_seen_at DESC);
        CREATE TABLE IF NOT EXISTS platform_password_reset_tokens (
          id TEXT PRIMARY KEY,
          platform_user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TIMESTAMPTZ NOT NULL,
          used_at TIMESTAMPTZ,
          requested_ip TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS platform_password_reset_tokens_active_idx
          ON platform_password_reset_tokens(platform_user_id, expires_at)
          WHERE used_at IS NULL;
        CREATE TABLE IF NOT EXISTS platform_company_admins (
          platform_user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (platform_user_id, company_id)
        );
        CREATE INDEX IF NOT EXISTS platform_company_admins_company_idx
          ON platform_company_admins(company_id);
        CREATE TABLE IF NOT EXISTS platform_support_sessions (
          id TEXT PRIMARY KEY,
          platform_user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE RESTRICT,
          reason TEXT NOT NULL,
          ticket_reference TEXT,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TIMESTAMPTZ NOT NULL,
          exchanged_at TIMESTAMPTZ,
          last_used_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ,
          created_ip TEXT,
          created_user_agent TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS platform_support_sessions_active_idx
          ON platform_support_sessions(platform_user_id, company_id, expires_at)
          WHERE revoked_at IS NULL;
        CREATE TABLE IF NOT EXISTS platform_audit_logs (
          id TEXT PRIMARY KEY,
          actor_platform_user_id TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
          company_id TEXT REFERENCES platform_companies(id) ON DELETE SET NULL,
          support_session_id TEXT REFERENCES platform_support_sessions(id) ON DELETE SET NULL,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          description TEXT NOT NULL,
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          ip_address TEXT,
          user_agent TEXT,
          previous_hash TEXT,
          entry_hash TEXT NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS platform_audit_logs_created_idx
          ON platform_audit_logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS platform_audit_logs_company_idx
          ON platform_audit_logs(company_id, created_at DESC);
        CREATE OR REPLACE FUNCTION prevent_platform_audit_mutation()
        RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'platform audit logs are immutable';
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS platform_audit_logs_immutable ON platform_audit_logs;
        CREATE TRIGGER platform_audit_logs_immutable
          BEFORE UPDATE OR DELETE ON platform_audit_logs
          FOR EACH ROW EXECUTE FUNCTION prevent_platform_audit_mutation();
        CREATE TABLE IF NOT EXISTS platform_subscriptions (
          company_id TEXT PRIMARY KEY REFERENCES platform_companies(id) ON DELETE CASCADE,
          plan_code TEXT NOT NULL DEFAULT 'STANDARD',
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          trial_ends_at TIMESTAMPTZ,
          current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          current_period_end TIMESTAMPTZ,
          employee_limit INTEGER,
          feature_entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS tenant_schema_versions (
          company_id TEXT PRIMARY KEY REFERENCES platform_companies(id) ON DELETE CASCADE,
          migration_name TEXT,
          migration_status TEXT NOT NULL DEFAULT 'UNKNOWN',
          checked_at TIMESTAMPTZ,
          error_message TEXT
        );
        CREATE TABLE IF NOT EXISTS tenant_health_checks (
          company_id TEXT PRIMARY KEY REFERENCES platform_companies(id) ON DELETE CASCADE,
          database_status TEXT NOT NULL DEFAULT 'UNKNOWN',
          worker_status TEXT NOT NULL DEFAULT 'UNKNOWN',
          backup_status TEXT NOT NULL DEFAULT 'UNKNOWN',
          replication_lag_seconds INTEGER,
          last_checked_at TIMESTAMPTZ,
          details JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE TABLE IF NOT EXISTS backup_verifications (
          id TEXT PRIMARY KEY,
          company_id TEXT REFERENCES platform_companies(id) ON DELETE SET NULL,
          object_key TEXT NOT NULL,
          checksum TEXT,
          status TEXT NOT NULL,
          verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          details JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE TABLE IF NOT EXISTS platform_release_gates (
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          capability TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'BLOCKED',
          evidence_reference TEXT,
          notes TEXT,
          reviewed_by TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
          reviewed_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (company_id, capability),
          CONSTRAINT platform_release_gates_status_check
            CHECK (status IN ('BLOCKED', 'CONFIGURING', 'REVIEW_REQUIRED', 'READY'))
        );
        CREATE INDEX IF NOT EXISTS platform_release_gates_status_idx
          ON platform_release_gates(status, capability);
        CREATE TABLE IF NOT EXISTS platform_integration_credentials (
          id TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          display_name TEXT NOT NULL,
          secret_encrypted TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          created_by TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
          last_rotated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (company_id, kind),
          CONSTRAINT platform_integration_credentials_status_check
            CHECK (status IN ('ACTIVE', 'INACTIVE'))
        );
        CREATE INDEX IF NOT EXISTS platform_integration_credentials_company_idx
          ON platform_integration_credentials(company_id, kind, status);
        CREATE TABLE IF NOT EXISTS platform_integration_events (
          id TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          credential_id TEXT REFERENCES platform_integration_credentials(id) ON DELETE SET NULL,
          kind TEXT NOT NULL,
          event_id TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PROCESSING',
          error_message TEXT,
          received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          processed_at TIMESTAMPTZ,
          UNIQUE (company_id, kind, event_id)
        );
        CREATE INDEX IF NOT EXISTS platform_integration_events_company_idx
          ON platform_integration_events(company_id, received_at DESC);
        CREATE TABLE IF NOT EXISTS platform_billing_events (
          id TEXT PRIMARY KEY,
          company_id TEXT REFERENCES platform_companies(id) ON DELETE SET NULL,
          provider TEXT NOT NULL,
          event_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          payload_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PROCESSING',
          error_message TEXT,
          received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          processed_at TIMESTAMPTZ,
          UNIQUE (provider, event_id)
        );
        CREATE INDEX IF NOT EXISTS platform_billing_events_company_idx
          ON platform_billing_events(company_id, received_at DESC);
        CREATE TABLE IF NOT EXISTS platform_invoices (
          id TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          provider_invoice_id TEXT NOT NULL,
          invoice_number TEXT,
          currency_code TEXT NOT NULL DEFAULT 'INR',
          subtotal_minor BIGINT NOT NULL DEFAULT 0,
          tax_minor BIGINT NOT NULL DEFAULT 0,
          total_minor BIGINT NOT NULL DEFAULT 0,
          status TEXT NOT NULL,
          issued_at TIMESTAMPTZ,
          paid_at TIMESTAMPTZ,
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (provider, provider_invoice_id)
        );
        CREATE INDEX IF NOT EXISTS platform_invoices_company_idx
          ON platform_invoices(company_id, issued_at DESC);
        CREATE TABLE IF NOT EXISTS platform_recovery_drills (
          id TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          drill_type TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TIMESTAMPTZ NOT NULL,
          completed_at TIMESTAMPTZ NOT NULL,
          recovery_point_at TIMESTAMPTZ,
          rpo_seconds INTEGER,
          rto_seconds INTEGER NOT NULL,
          evidence_reference TEXT NOT NULL,
          notes TEXT,
          recorded_by TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT platform_recovery_drills_type_check
            CHECK (drill_type IN ('STANDBY_FAILOVER', 'PITR', 'LOGICAL_RESTORE')),
          CONSTRAINT platform_recovery_drills_status_check
            CHECK (status IN ('PASSED', 'FAILED'))
        );
        CREATE INDEX IF NOT EXISTS platform_recovery_drills_company_idx
          ON platform_recovery_drills(company_id, completed_at DESC);
        CREATE TABLE IF NOT EXISTS platform_acceptance_tests (
          id TEXT PRIMARY KEY,
          company_id TEXT NOT NULL REFERENCES platform_companies(id) ON DELETE CASCADE,
          capability TEXT NOT NULL,
          test_type TEXT NOT NULL,
          status TEXT NOT NULL,
          completed_at TIMESTAMPTZ NOT NULL,
          evidence_reference TEXT NOT NULL,
          notes TEXT,
          recorded_by TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT platform_acceptance_tests_status_check
            CHECK (status IN ('PASSED', 'FAILED'))
        );
        CREATE INDEX IF NOT EXISTS platform_acceptance_tests_company_idx
          ON platform_acceptance_tests(company_id, capability, completed_at DESC);
      `);
      try {
        await createSchema();
      } catch (error: any) {
        if (error?.code !== "3D000" || !env.controlDatabaseUrl) throw error;
        const controlUrl = new URL(env.controlDatabaseUrl);
        const databaseName = controlUrl.pathname.replace(/^\//, "");
        const adminUrl = env.databaseAdminUrl || env.databaseUrl;
        if (!databaseName || !adminUrl) throw error;
        const adminClient = new Client({ connectionString: adminUrl });
        await adminClient.connect();
        try {
          const exists = await adminClient.query(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            [databaseName],
          );
          if (exists.rowCount === 0) {
            await adminClient.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`);
          }
        } finally {
          await adminClient.end();
        }
        await createSchema();
      }
    })().catch((error) => {
      schemaPromise = undefined;
      throw error;
    });
  }

  return schemaPromise;
};
