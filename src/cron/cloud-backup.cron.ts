import { logger } from "../config/logger";
import { CloudBackupService } from "../modules/maintenance/cloud-backup.service";
import { getConfiguredTimezone } from "../config/timezone";
import { SettingsService } from "../modules/settings/settings.service";
import { assertCurrentTenantActive } from "../jobs/job-tenant";

const CRON_EXPRESSION = process.env.R2_BACKUP_CRON || "0 0 * * *";

const formatDateInTimezone = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${read("year")}-${read("month")}-${read("day")}`;
};

const waitForBackup = async (operationId: string) => {
  while (true) {
    const operation = CloudBackupService.getOperation(operationId);

    if (operation.status !== "RUNNING") {
      return operation;
    }

    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
};

const cleanupExpiredBackups = async () => {
  const setting = await SettingsService.getSystemSettingCached();

  if (!setting.remoteBackupDeleteEnabled) {
    return;
  }

  const cleanup = await CloudBackupService.cleanupExpired({
    dryRun: false,
    confirmation: "DELETE_EXPIRED_BACKUPS",
  });
  logger.info({ cleanup }, "Scheduled R2 retention cleanup completed");
};

const runScheduledBackup = async (reason: string) => {
  await assertCurrentTenantActive();
  const operation = await CloudBackupService.startScheduledBackup();
  const result = await waitForBackup(operation.id);

  if (result.status !== "COMPLETED") {
    logger.error({ operation: result, reason }, "Scheduled R2 backup failed");
    return;
  }

  logger.info({ operation: result, reason }, "Scheduled R2 backup completed");
  const overview = await CloudBackupService.listBackups();
  const latestDaily = overview.objects.find((item) => item.type === "daily");
  if (latestDaily) {
    const verification = await CloudBackupService.startVerification(latestDaily.key);
    const verificationResult = await waitForBackup(verification.id);
    if (verificationResult.status !== "COMPLETED") {
      logger.error({ verification: verificationResult }, "Automated isolated restore verification failed");
    } else {
      logger.info({ objectKey: latestDaily.key }, "Automated isolated restore verification passed");
    }
  }
  await cleanupExpiredBackups();
};

const runStartupCatchUpBackup = async (timezone: string) => {
  if (process.env.R2_BACKUP_RUN_ON_STARTUP === "false") {
    return;
  }

  try {
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = formatDateInTimezone(yesterdayDate, timezone);
    const backups = await CloudBackupService.listBackups();
    const hasYesterdayBackup = backups.objects.some((item) =>
      item.relativeKey.startsWith(`daily/payroll_${yesterday}_`),
    );

    if (hasYesterdayBackup) {
      logger.info(
        { date: yesterday },
        "R2 startup backup skipped: previous day backup already exists",
      );
      return;
    }

    logger.warn(
      { date: yesterday },
      "R2 startup backup catch-up running because previous day backup is missing",
    );
    await runScheduledBackup("STARTUP_CATCH_UP");
  } catch (error) {
    logger.error({ error }, "R2 startup backup catch-up failed");
  }
};

export const startCloudBackupCron = async () => {
  const { default: cron } = await import("node-cron");

  const setting = await SettingsService.getSystemSettingCached();

  if (
    process.env.R2_AUTO_BACKUP_ENABLED === "false" ||
    !setting.backupAutoEnabled
  ) {
    logger.info("Cloudflare R2 automatic backup cron is disabled");
    return;
  }

  const cronTimezone = getConfiguredTimezone(
    process.env.R2_BACKUP_CRON_TIMEZONE || setting.organizationTimezone,
  );

  cron.schedule(
    CRON_EXPRESSION,
    async () => {
      try {
        await runScheduledBackup("CRON");
      } catch (error) {
        logger.error({ error }, "Scheduled R2 backup cron failed");
      }
    },
    { timezone: cronTimezone },
  );

  logger.info(
    { expression: CRON_EXPRESSION, timezone: cronTimezone },
    "Cloudflare R2 backup cron scheduled",
  );

  void runStartupCatchUpBackup(cronTimezone);
};
