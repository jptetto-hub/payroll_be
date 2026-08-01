import { logger } from "../config/logger";
import { getConfiguredTimezone } from "../config/timezone";
import { MaintenanceService } from "../modules/maintenance/maintenance.service";
import { assertCurrentTenantActive } from "../jobs/job-tenant";

const RETENTION_CLEANUP_CRON_EXPRESSION =
  process.env.RETENTION_CLEANUP_CRON_EXPRESSION || "30 2 28-31 * *";

function isMonthEnd(date: Date, timezone: string) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const tomorrow = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date.getTime() + 24 * 60 * 60 * 1000));

  return today.slice(0, 7) !== tomorrow.slice(0, 7);
}

export const startRetentionCleanupCron = async () => {
  const { default: cron } = await import("node-cron");
  const timezone = getConfiguredTimezone(
    process.env.RETENTION_CLEANUP_TIMEZONE ||
      process.env.PAYROLL_CRON_TIMEZONE ||
      process.env.APP_TIMEZONE,
  );

  cron.schedule(
    RETENTION_CLEANUP_CRON_EXPRESSION,
    async () => {
      try {
        if (!isMonthEnd(new Date(), timezone)) {
          return;
        }

        await assertCurrentTenantActive();

        const result = await MaintenanceService.runCleanup();

        logger.info({ result }, "Retention cleanup completed");
      } catch (error) {
        logger.error({ error }, "Retention cleanup failed");
      }
    },
    {
      timezone,
    },
  );

  logger.info(
    {
      enabled: "controlled-by-settings",
      expression: RETENTION_CLEANUP_CRON_EXPRESSION,
      timezone,
      policy: "Month-end cleanup keeps the latest 15 days when enabled",
    },
    "Retention cleanup cron scheduled",
  );
};
