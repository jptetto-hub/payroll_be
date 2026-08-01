import { logger } from "../../config/logger";
import { PlatformCompanyService } from "./platform-company.service";
import { PlatformOperationsService } from "./platform-operations.service";

const lastAlerts = new Map<string, { signature: string; sentAt: number }>();

const sendAlert = async (company: { id: string; slug: string; name: string }, operations: any) => {
  const webhookUrl =
    process.env.PLATFORM_ALERT_WEBHOOK_URL ||
    process.env.PLATFORM_NOTIFICATION_WEBHOOK_URL;
  if (!webhookUrl) return;
  const signature = JSON.stringify({
    database: operations.health?.database_status,
    worker: operations.health?.worker_status,
    backup: operations.health?.backup_status,
    replicationLagSeconds: operations.health?.replication_lag_seconds,
    migration: operations.migration?.migration_status,
  });
  const previous = lastAlerts.get(company.id);
  if (
    previous?.signature === signature &&
    Date.now() - previous.sentAt < 60 * 60 * 1000
  ) return;
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.NOTIFICATION_WEBHOOK_TOKEN && {
        Authorization: `Bearer ${process.env.NOTIFICATION_WEBHOOK_TOKEN}`,
      }),
    },
    body: JSON.stringify({
      channel: "OPERATIONS",
      template: "TENANT_HEALTH_DEGRADED",
      company: { id: company.id, slug: company.slug, name: company.name },
      data: operations,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Platform alert provider returned ${response.status}`);
  lastAlerts.set(company.id, { signature, sentAt: Date.now() });
};

const sendExpiryAlert = async (
  company: { id: string; slug: string; name: string; validUntil?: string | null },
  operations: any,
) => {
  const webhookUrl =
    process.env.PLATFORM_ALERT_WEBHOOK_URL ||
    process.env.PLATFORM_NOTIFICATION_WEBHOOK_URL;
  if (!webhookUrl) return;
  const subscription = operations.subscription;
  const candidateDates = [
    company.validUntil,
    subscription?.status === "TRIAL"
      ? subscription?.trial_ends_at
      : subscription?.current_period_end,
  ].filter(Boolean).map((value) => new Date(value).getTime());
  if (!candidateDates.length) return;
  const expiresAt = Math.min(...candidateDates);
  const daysRemaining = Math.ceil((expiresAt - Date.now()) / 86_400_000);
  if (daysRemaining > 30 || daysRemaining < 0) return;
  const threshold = daysRemaining <= 1 ? 1 : daysRemaining <= 7 ? 7 : 30;
  const signature = `${expiresAt}:${threshold}`;
  const key = `${company.id}:expiry`;
  if (lastAlerts.get(key)?.signature === signature) return;
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.NOTIFICATION_WEBHOOK_TOKEN && {
        Authorization: `Bearer ${process.env.NOTIFICATION_WEBHOOK_TOKEN}`,
      }),
    },
    body: JSON.stringify({
      channel: "OPERATIONS",
      template: "COMPANY_ACCESS_EXPIRING",
      company: { id: company.id, slug: company.slug, name: company.name },
      data: { expiresAt: new Date(expiresAt).toISOString(), daysRemaining },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Platform alert provider returned ${response.status}`);
  lastAlerts.set(key, { signature, sentAt: Date.now() });
};

const run = async () => {
  const companies = await PlatformCompanyService.list(false);
  for (const company of companies) {
    try {
      const operations = await PlatformOperationsService.checkHealth(company.slug);
      const health = operations.health;
      const replicationLimit = Number(process.env.REPLICATION_LAG_ALERT_SECONDS || 60);
      const degraded = health && (
        health.database_status !== "HEALTHY" ||
        health.worker_status !== "HEALTHY" ||
        health.backup_status !== "HEALTHY" ||
        operations.migration?.migration_status !== "CURRENT" ||
        (health.replication_lag_seconds != null &&
          Number(health.replication_lag_seconds) > replicationLimit)
      );
      if (degraded) {
        logger.warn({ company: company.slug, health }, "Tenant health is degraded");
        await sendAlert(company, operations);
      } else {
        lastAlerts.delete(company.id);
      }
      await sendExpiryAlert(company, operations);
    } catch (error) {
      logger.error({ company: company.slug, error }, "Tenant health monitor failed");
    }
  }
};

export const startPlatformHealthMonitor = () => {
  void run();
  return setInterval(() => void run(), Number(process.env.TENANT_HEALTH_INTERVAL_MS || 300_000));
};
