import { randomUUID } from "crypto";
import { execFile, spawn } from "child_process";
import path from "path";
import { promisify } from "util";
import { prisma } from "../../config/prisma";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/utils/app-error";
import { SystemRestartService } from "./system-restart.service";
import { SettingsService } from "../settings/settings.service";
import { getTenantContext } from "../../config/tenant-context";
import { PlatformOperationsService } from "../platform/platform-operations.service";

const execFileAsync = promisify(execFile);
const BACKEND_DIR = path.resolve(__dirname, "../../..");
const SCRIPTS_DIR = path.join(BACKEND_DIR, "scripts");
const VALID_BACKUP_TYPES = ["daily", "weekly", "monthly", "full"] as const;
const RETENTION_BACKUP_TYPES = ["daily", "weekly", "monthly", "full"] as const;
const FULL_BACKUP_RETENTION = 5;
const BUSINESS_TABLES = [
  "Payslip",
  "PayrollCarryForward",
  "LedgerEntry",
  "SchedulerRunItem",
  "Payroll",
  "AdvancePayment",
  "AttendanceRequest",
  "Attendance",
  "SalaryHistory",
  "DashboardSummary",
  "AuditLog",
  "AuditLogArchive",
  "Employee",
  "WorkHourSetting",
  "SystemSetting",
  "SchedulerRun",
  "WorkerHeartbeat",
];

type BackupType = (typeof VALID_BACKUP_TYPES)[number];
type OperationType = "BACKUP" | "RESTORE" | "VERIFY";
type OperationStatus = "RUNNING" | "COMPLETED" | "FAILED";

type Operation = {
  id: string;
  type: OperationType;
  status: OperationStatus;
  backupType?: BackupType;
  objectKey?: string;
  startedAt: string;
  completedAt?: string;
  message?: string;
};

type R2Object = {
  Key: string;
  LastModified: string;
  Size: number;
  ETag?: string;
};

const operations = new Map<string, Operation>();
let activeOperationId: string | null = null;

const getR2Config = () => {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET || "payroll-db-backups";

  if (!accountId || !/^[a-fA-F0-9]{32}$/.test(accountId)) {
    throw new AppError("R2_ACCOUNT_ID must be the 32-character Cloudflare Account ID", 503);
  }

  if (!accessKeyId || !secretAccessKey) {
    throw new AppError("Cloudflare R2 credentials are not configured", 503);
  }

  return {
    accountId,
    bucket,
    endpoint:
      process.env.R2_ENDPOINT_URL ||
      `https://${accountId}.r2.cloudflarestorage.com`,
    env: {
      ...process.env,
      AWS_ACCESS_KEY_ID: accessKeyId,
      AWS_SECRET_ACCESS_KEY: secretAccessKey,
      AWS_DEFAULT_REGION: process.env.R2_REGION || "auto",
    },
  };
};

const runAws = async (args: string[]) => {
  const config = getR2Config();
  const { stdout } = await execFileAsync(
    "aws",
    ["--endpoint-url", config.endpoint, ...args],
    {
      cwd: BACKEND_DIR,
      env: config.env,
      timeout: Number(process.env.R2_API_TIMEOUT_MS || 30_000),
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  return stdout;
};

const parseBackupType = (value: unknown): BackupType => {
  if (typeof value !== "string" || !VALID_BACKUP_TYPES.includes(value as BackupType)) {
    throw new AppError("backupType must be daily, weekly, monthly, or full", 400);
  }

  return value as BackupType;
};

const getCompanyBackupPrefix = (tenantSlug: string) =>
  `companies/${tenantSlug}`;

const getRelativeBackupKey = (key: string) =>
  key.replace(/^companies\/[a-z0-9-]+\//, "");

const validateObjectKey = (
  value: unknown,
  expectedPrefix: string,
) => {
  if (
    typeof value !== "string" ||
    !value.startsWith(`${expectedPrefix}/`) ||
    !/^(daily|weekly|monthly|full)\/payroll_[A-Za-z0-9_-]+\.sql\.gz(?:\.enc)?$/.test(
      getRelativeBackupKey(value),
    )
  ) {
    throw new AppError("Invalid backup object key", 400);
  }

  return value;
};

const runScriptOperation = (params: {
  type: OperationType;
  scriptName: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
  backupType?: BackupType;
  objectKey?: string;
  onComplete?: (result: { code: number; output: string }) => Promise<void>;
}) => {
  if (activeOperationId) {
    throw new AppError("Another backup or restore operation is already running", 409);
  }

  const id = randomUUID();
  const operation: Operation = {
    id,
    type: params.type,
    status: "RUNNING",
    backupType: params.backupType,
    objectKey: params.objectKey,
    startedAt: new Date().toISOString(),
  };
  operations.set(id, operation);
  activeOperationId = id;

  const child = spawn("bash", [path.join(SCRIPTS_DIR, params.scriptName), ...(params.args ?? [])], {
    cwd: BACKEND_DIR,
    env: { ...process.env, ...params.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const collect = (chunk: Buffer) => {
    output = `${output}${chunk.toString()}`.slice(-4000);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", (error) => {
    operation.status = "FAILED";
    operation.message = error.message;
    operation.completedAt = new Date().toISOString();
    activeOperationId = null;
  });
  child.on("close", (code) => {
    operation.status = code === 0 ? "COMPLETED" : "FAILED";
    operation.message =
      code === 0
        ? `${params.type === "BACKUP" ? "Backup" : params.type === "RESTORE" ? "Restore" : "Restore verification"} completed`
        : output.trim() || `Operation failed with exit code ${code}`;
    operation.completedAt = new Date().toISOString();
    activeOperationId = null;
    logger[code === 0 ? "info" : "error"]({ operation }, "Cloud backup operation finished");

    if (code === 0 && params.type === "RESTORE") {
      void SystemRestartService.requireRestart(
        "Cloud database restore completed",
      ).catch((error) => {
        logger.error({ error }, "Failed to mark service restart required");
      });
    }
    if (params.onComplete) {
      void params.onComplete({ code: code ?? 1, output }).catch((error) => {
        logger.error({ error, operation }, "Backup operation completion hook failed");
      });
    }
  });

  return operation;
};

const getIsoWeekStart = (year: number, week: number) => {
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  const day = januaryFourth.getUTCDay() || 7;
  januaryFourth.setUTCDate(januaryFourth.getUTCDate() - day + 1 + (week - 1) * 7);
  return januaryFourth;
};

const getBackupDate = (key: string) => {
  const relativeKey = getRelativeBackupKey(key);
  const daily = relativeKey.match(/^daily\/payroll_(\d{4})-(\d{2})-(\d{2})_/);
  if (daily) return new Date(Date.UTC(Number(daily[1]), Number(daily[2]) - 1, Number(daily[3])));

  const weekly = relativeKey.match(/^weekly\/payroll_week_(\d{4})-(\d{2})\.sql\.gz(?:\.enc)?$/);
  if (weekly) return getIsoWeekStart(Number(weekly[1]), Number(weekly[2]));

  const monthly = relativeKey.match(/^monthly\/payroll_(\d{4})-(\d{2})\.sql\.gz(?:\.enc)?$/);
  if (monthly) return new Date(Date.UTC(Number(monthly[1]), Number(monthly[2]) - 1, 1));

  return null;
};


const getExpiredByCount = <
  T extends { type: BackupType; key: string; lastModified: string },
>(
  objects: T[],
  limits: Record<(typeof RETENTION_BACKUP_TYPES)[number], number>,
) => {
  const expired: T[] = [];

  for (const type of RETENTION_BACKUP_TYPES) {
    const typedObjects = objects
      .filter((item) => item.type === type)
      .sort((a, b) => {
        const left = getBackupDate(a.key)?.getTime() ?? new Date(a.lastModified).getTime();
        const right = getBackupDate(b.key)?.getTime() ?? new Date(b.lastModified).getTime();
        return right - left;
      });

    expired.push(...typedObjects.slice(limits[type]));
  }

  return expired;
};

export class CloudBackupService {
  static async listBackups() {
    const config = getR2Config();
    const setting = await SettingsService.getSystemSettingCached();
    const tenantSlug = await SettingsService.getBackupTenantSlug();
    const prefix = getCompanyBackupPrefix(tenantSlug);
    const raw = await runAws([
      "s3api",
      "list-objects-v2",
      "--bucket",
      config.bucket,
      "--prefix",
      `${prefix}/`,
      "--output",
      "json",
    ]);
    const objects = ((JSON.parse(raw || "{}").Contents ?? []) as R2Object[])
      .filter((item) =>
        /^(daily|weekly|monthly|full)\/payroll_[A-Za-z0-9_-]+\.sql\.gz(?:\.enc)?$/.test(
          getRelativeBackupKey(item.Key),
        ),
      )
      .map((item) => ({
        key: item.Key,
        relativeKey: getRelativeBackupKey(item.Key),
        type: getRelativeBackupKey(item.Key).split("/")[0] as BackupType,
        lastModified: item.LastModified,
        sizeBytes: item.Size,
        etag: item.ETag?.replaceAll('"', ""),
      }))
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayKey = yesterday.toISOString().slice(0, 10);
    const previousWeek = new Date(now);
    previousWeek.setUTCDate(previousWeek.getUTCDate() - 7);
    const weekStart = new Date(
      Date.UTC(
        previousWeek.getUTCFullYear(),
        previousWeek.getUTCMonth(),
        previousWeek.getUTCDate(),
      ),
    );
    const weekDay = weekStart.getUTCDay() || 7;
    weekStart.setUTCDate(weekStart.getUTCDate() + 4 - weekDay);
    const yearStart = new Date(Date.UTC(weekStart.getUTCFullYear(), 0, 1));
    const previousIsoWeek = `${weekStart.getUTCFullYear()}-${String(
      Math.ceil(
        ((weekStart.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
      ),
    ).padStart(2, "0")}`;
    const previousMonthDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    );
    const previousMonth = `${previousMonthDate.getUTCFullYear()}-${String(
      previousMonthDate.getUTCMonth() + 1,
    ).padStart(2, "0")}`;
    const manualAllowed = {
      daily: !objects.some((item) =>
        item.relativeKey.startsWith(`daily/payroll_${yesterdayKey}_`),
      ),
      weekly: !objects.some(
        (item) =>
        item.relativeKey === `weekly/payroll_week_${previousIsoWeek}.sql.gz` ||
        item.relativeKey === `weekly/payroll_week_${previousIsoWeek}.sql.gz.enc`,
      ),
      monthly: !objects.some(
        (item) =>
          item.relativeKey === `monthly/payroll_${previousMonth}.sql.gz` ||
          item.relativeKey === `monthly/payroll_${previousMonth}.sql.gz.enc`,
      ),
      full: !objects.some((item) =>
        item.relativeKey.startsWith(`full/payroll_${yesterdayKey}_`),
      ),
    };

    return {
      bucket: config.bucket,
      tenantSlug,
      prefix,
      objects,
      manualAllowed,
      retention: {
        dailyDays: setting.dailyBackupRetention ?? 7,
        weeklyWeeks: setting.weeklyBackupRetention ?? 4,
        monthlyMonths: setting.monthlyBackupRetention ?? 12,
        fullRestorePoints: FULL_BACKUP_RETENTION,
        remoteDeleteEnabled:
          setting.remoteBackupDeleteEnabled ??
          (process.env.R2_REMOTE_DELETE_ENABLED === "true"),
        autoEnabled: setting.backupAutoEnabled ?? true,
      },
      activeOperation: activeOperationId ? operations.get(activeOperationId) : null,
    };
  }

  static async startBackup(value: unknown) {
    const backupType = parseBackupType(value);
    const overview = await this.listBackups();
    const setting = await SettingsService.getSystemSettingCached();

    if (!overview.manualAllowed[backupType]) {
      throw new AppError(
        `The expected ${backupType} backup already exists. Manual backup is enabled only when the latest scheduled backup is missing.`,
        409,
      );
    }

    return runScriptOperation({
      type: "BACKUP",
      scriptName: "backup-db-r2.sh",
      backupType,
      env: {
        R2_BACKUP_MODE: backupType,
        R2_TENANT_SLUG: overview.tenantSlug,
        TZ: setting.organizationTimezone,
      },
    });
  }

  static async startScheduledBackup() {
    const tenantSlug = await SettingsService.getBackupTenantSlug();
    const setting = await SettingsService.getSystemSettingCached();
    return runScriptOperation({
      type: "BACKUP",
      scriptName: "backup-db-r2.sh",
      env: {
        R2_BACKUP_MODE: "scheduled",
        R2_TENANT_SLUG: tenantSlug,
        TZ: setting.organizationTimezone,
      },
    });
  }

  static async startRestore(objectKey: unknown, confirmation: unknown) {
    if (confirmation !== "RESTORE_DATABASE") {
      throw new AppError("Type RESTORE_DATABASE to confirm restore", 400);
    }

    const tenantSlug = await SettingsService.getBackupTenantSlug();
    const validKey = validateObjectKey(
      objectKey,
      getCompanyBackupPrefix(tenantSlug),
    );
    return runScriptOperation({
      type: "RESTORE",
      scriptName: "restore-db-r2.sh",
      args: [validKey],
      objectKey: validKey,
      env: {
        CONFIRM_DB_RESTORE: "RESTORE_DATABASE",
        ALLOW_PRODUCTION_DB_RESTORE: "true",
        R2_TENANT_SLUG: tenantSlug,
      },
    });
  }

  static async startVerification(objectKey: unknown) {
    const tenant = getTenantContext();
    if (!tenant) throw new AppError("Tenant context is required", 400);
    const validKey = validateObjectKey(
      objectKey,
      getCompanyBackupPrefix(tenant.slug),
    );
    return runScriptOperation({
      type: "VERIFY",
      scriptName: "verify-backup-r2.sh",
      args: [validKey],
      objectKey: validKey,
      env: { R2_TENANT_SLUG: tenant.slug },
      onComplete: async ({ code, output }) => {
        await PlatformOperationsService.recordBackupVerification({
          companyId: tenant.id,
          objectKey: validKey,
          status: code === 0 ? "PASSED" : "FAILED",
          details: { output: output.slice(-2000), isolatedRestore: true },
        });
      },
    });
  }

  static getOperation(id: string) {
    const operation = operations.get(id);

    if (!operation) {
      throw new AppError("Backup operation not found", 404);
    }

    return operation;
  }

  static async cleanupExpired(params: { confirmation?: unknown; dryRun?: boolean }) {
    const { objects, retention } = await this.listBackups();
    const expired = getExpiredByCount(objects, {
      daily: retention.dailyDays,
      weekly: retention.weeklyWeeks,
      monthly: retention.monthlyMonths,
      full: retention.fullRestorePoints,
    });
    const dryRun = params.dryRun !== false;

    if (dryRun) {
      return { dryRun: true, deleted: [], expired, retention };
    }

    if (!retention.remoteDeleteEnabled) {
      throw new AppError("Remote deletion is disabled in Settings.", 409);
    }

    if (params.confirmation !== "DELETE_EXPIRED_BACKUPS") {
      throw new AppError("Type DELETE_EXPIRED_BACKUPS to confirm remote deletion", 400);
    }

    const config = getR2Config();
    for (const item of expired) {
      await runAws(["s3api", "delete-object", "--bucket", config.bucket, "--key", item.key]);
    }

    return { dryRun: false, deleted: expired, expired, retention };
  }

  static async deleteBackup(objectKey: unknown, confirmation: unknown) {
    const tenantSlug = await SettingsService.getBackupTenantSlug();
    const validKey = validateObjectKey(
      objectKey,
      getCompanyBackupPrefix(tenantSlug),
    );

    if (getRelativeBackupKey(validKey).startsWith("full/")) {
      const { objects } = await this.listBackups();
      const latestFullBackup = objects.find((item) => item.type === "full");
      if (latestFullBackup?.key === validKey) {
        throw new AppError(
          "The latest full restore point is protected and cannot be deleted",
          409,
        );
      }
    }

    const setting = await SettingsService.getSystemSettingCached();

    if (!setting.remoteBackupDeleteEnabled) {
      throw new AppError("Remote backup deletion is disabled in Settings", 409);
    }

    if (confirmation !== "DELETE_BACKUP") {
      throw new AppError("Type DELETE_BACKUP to confirm remote deletion", 400);
    }

    const config = getR2Config();
    await runAws([
      "s3api",
      "delete-object",
      "--bucket",
      config.bucket,
      "--key",
      validKey,
    ]);

    return { deleted: true, objectKey: validKey };
  }

  static async clearDatabase(confirmation: unknown) {
    if (confirmation !== "CLEAR_ALL_DATABASE_RECORDS") {
      throw new AppError("Type CLEAR_ALL_DATABASE_RECORDS to confirm database clear", 400);
    }

    const tables = BUSINESS_TABLES.map((table) => `"${table}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE;`);
    await SystemRestartService.requireRestart("Database records cleared");

    return { cleared: true, tables: BUSINESS_TABLES };
  }
}
