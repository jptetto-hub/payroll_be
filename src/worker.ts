import "./jobs/payrollScheduler.worker";
import "./jobs/payslip.worker";
import { logger } from "./config/logger";
import { initSentry, Sentry } from "./config/sentry";
import { startWorkerHeartbeat } from "./modules/health/worker-heartbeat.service";
import { startPayrollCron } from "./cron/payroll.cron";
import { startCloudBackupCron } from "./cron/cloud-backup.cron";
import { startRetentionCleanupCron } from "./cron/retention-cleanup.cron";
import { SettingsService } from "./modules/settings/settings.service";
import { startOrganizationTimezoneSubscriber } from "./config/timezone-sync";
import { PlatformCompanyService } from "./modules/platform/platform-company.service";
import { runWithTenant } from "./config/tenant-context";
import { startPlatformControlBackupCron } from "./cron/platform-control-backup.cron";
import { startTenantNotificationWorker } from "./modules/notifications/notification-outbox.service";
import { startPlatformHealthMonitor } from "./modules/platform/platform-health-monitor.service";
import { startTenantLeaveAccrualWorker } from "./modules/workforce/leave-accrual.service";

initSentry();

async function bootstrapWorker() {
  try {
    await PlatformCompanyService.ensureReady();
  } catch (error) {
    logger.error({ error }, "Platform control database initialization failed");
    throw error;
  }

  try {
    await startOrganizationTimezoneSubscriber();
  } catch (error) {
    logger.warn(
      { error },
      "Organization timezone Redis subscriber could not start",
    );
  }

  await startPlatformControlBackupCron();
  startPlatformHealthMonitor();

  const scheduledTenants = new Set<string>();
  const scheduleNewTenants = async () => {
    const companies = await PlatformCompanyService.list(false);
    for (const company of companies) {
      if (scheduledTenants.has(company.slug)) continue;
      await runWithTenant(company, async () => {
      try {
        const timezone = await SettingsService.initializeOrganizationTimezone();
        logger.info({ company: company.slug, timezone }, "Tenant timezone loaded");
        await startPayrollCron();
        await startCloudBackupCron();
        await startRetentionCleanupCron();
        startWorkerHeartbeat(`payroll-worker:${company.slug}`);
        startTenantNotificationWorker();
        startTenantLeaveAccrualWorker();
        scheduledTenants.add(company.slug);
      } catch (error) {
        logger.error({ error, company: company.slug }, "Tenant worker schedules failed to start");
        Sentry.captureException(error, { tags: { company: company.slug } });
      }
      });
    }
    return companies.length;
  };

  const tenantCount = await scheduleNewTenants();
  setInterval(() => {
    void scheduleNewTenants().catch((error) => {
      logger.error({ error }, "Failed to discover newly provisioned tenant workers");
    });
  }, Number(process.env.TENANT_WORKER_DISCOVERY_INTERVAL_MS || 60_000));

  logger.info({ pid: process.pid, tenants: tenantCount }, "Tenant payroll workers started");
}

bootstrapWorker().catch((error) => {
  logger.error({ error }, "Payroll worker bootstrap failed");
  Sentry.captureException(error);
});
