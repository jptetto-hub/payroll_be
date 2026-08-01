import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { logger } from "../config/logger";
import { redis } from "../config/redis";
import { PlatformAuditService } from "../modules/platform/platform-audit.service";

const execFileAsync = promisify(execFile);
const EXPRESSION = process.env.CONTROL_BACKUP_CRON || "15 1 * * *";
const LOCK_KEY = "platform:control-backup:lock";

const runControlBackup = async () => {
  const lock = await redis.set(LOCK_KEY, String(process.pid), "EX", 7200, "NX");
  if (lock !== "OK") {
    logger.info("Platform control backup skipped because another worker owns the lock");
    return;
  }
  try {
    const { stdout } = await execFileAsync(
      "bash",
      [path.resolve(__dirname, "../../scripts/backup-control-db-r2.sh")],
      { timeout: 90 * 60 * 1000, maxBuffer: 1024 * 1024, env: process.env },
    );
    await PlatformAuditService.log({
      action: "CONTROL_DATABASE_BACKUP_COMPLETED",
      entityType: "PLATFORM_CONTROL_DATABASE",
      description: "Encrypted platform control database backup completed",
      metadata: { output: stdout.trim().slice(-1000) },
    });
    try {
      const verification = await execFileAsync(
        "bash",
        [path.resolve(__dirname, "../../scripts/verify-control-backup-r2.sh")],
        { timeout: 90 * 60 * 1000, maxBuffer: 1024 * 1024, env: process.env },
      );
      await PlatformAuditService.log({
        action: "CONTROL_DATABASE_RESTORE_VERIFIED",
        entityType: "PLATFORM_CONTROL_DATABASE",
        description: "Isolated platform control restore verification passed",
        metadata: { output: verification.stdout.trim().slice(-1000) },
      });
    } catch (error) {
      logger.error({ error }, "Platform control restore verification failed");
      await PlatformAuditService.log({
        action: "CONTROL_DATABASE_RESTORE_VERIFICATION_FAILED",
        entityType: "PLATFORM_CONTROL_DATABASE",
        description: "Isolated platform control restore verification failed",
        metadata: {
          error: error instanceof Error ? error.message : "Unknown failure",
        },
      });
    }
  } catch (error) {
    logger.error({ error }, "Platform control database backup failed");
    await PlatformAuditService.log({
      action: "CONTROL_DATABASE_BACKUP_FAILED",
      entityType: "PLATFORM_CONTROL_DATABASE",
      description: "Platform control database backup failed",
      metadata: { error: error instanceof Error ? error.message : "Unknown failure" },
    });
  } finally {
    const owner = await redis.get(LOCK_KEY);
    if (owner === String(process.pid)) await redis.del(LOCK_KEY);
  }
};

export const startPlatformControlBackupCron = async () => {
  if (
    process.env.R2_AUTO_BACKUP_ENABLED === "false" ||
    process.env.R2_CONTROL_BACKUP_ENABLED === "false"
  ) return;
  const { default: cron } = await import("node-cron");
  cron.schedule(EXPRESSION, () => void runControlBackup(), {
    timezone: process.env.CONTROL_BACKUP_CRON_TIMEZONE || "UTC",
  });
  logger.info({ expression: EXPRESSION }, "Platform control backup cron scheduled");
};
