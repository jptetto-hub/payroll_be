import { prisma } from "../../config/prisma";
import { getTenantContext } from "../../config/tenant-context";
import { decryptPlatformSecret } from "../../shared/security/platform-secret.util";
import { logger } from "../../config/logger";
import { assertCurrentTenantActive } from "../../jobs/job-tenant";

export class NotificationOutboxService {
  static async processPending() {
    const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
    if (!webhookUrl) return { configured: false, processed: 0 };
    const tenant = getTenantContext();
    if (!tenant) throw new Error("Tenant context is required for notifications");
    const items = await prisma.notificationOutbox.findMany({
      where: { status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 }, availableAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      take: 20,
    });
    let processed = 0;
    for (const item of items) {
      const claimed = await prisma.notificationOutbox.updateMany({ where: { id: item.id, status: item.status }, data: { status: "SENDING", attempts: { increment: 1 } } });
      if (!claimed.count) continue;
      try {
        const payload = item.payload as any;
        const resetToken = item.template === "PASSWORD_RESET" && payload.encryptedToken
          ? decryptPlatformSecret(payload.encryptedToken)
          : undefined;
        const resetUrl = resetToken
          ? `${(process.env.PAYROLL_APP_URL || "http://localhost:5173").replace(/\/$/, "")}/reset-password?company=${encodeURIComponent(tenant.slug)}&token=${encodeURIComponent(resetToken)}`
          : undefined;
        const response = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(process.env.NOTIFICATION_WEBHOOK_TOKEN && { Authorization: `Bearer ${process.env.NOTIFICATION_WEBHOOK_TOKEN}` }) },
          body: JSON.stringify({ tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name }, channel: item.channel, recipient: item.recipient, template: item.template, data: { expiresAt: payload.expiresAt, resetUrl } }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) throw new Error(`Notification provider returned ${response.status}`);
        await prisma.notificationOutbox.update({ where: { id: item.id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
        processed += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Notification delivery failed";
        await prisma.notificationOutbox.update({ where: { id: item.id }, data: { status: "FAILED", lastError: message, availableAt: new Date(Date.now() + 5 * 60_000) } });
        logger.error({ tenant: tenant.slug, notificationId: item.id, error: message }, "Notification delivery failed");
      }
    }
    return { configured: true, processed };
  }
}

export const startTenantNotificationWorker = () => {
  const run = () => void assertCurrentTenantActive()
    .then(() => NotificationOutboxService.processPending())
    .catch((error) => logger.error({ error }, "Notification outbox worker failed"));
  run();
  return setInterval(run, Number(process.env.NOTIFICATION_POLL_INTERVAL_MS || 30_000));
};
