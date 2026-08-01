import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { AppError } from "../../shared/utils/app-error";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformCompanyService } from "./platform-company.service";
import { PlatformReleaseGateService } from "./platform-release-gate.service";

const allowedEvents = new Set([
  "TRIAL_STARTED",
  "SUBSCRIPTION_ACTIVATED",
  "PAYMENT_SUCCEEDED",
  "PAYMENT_FAILED",
  "SUBSCRIPTION_SUSPENDED",
  "SUBSCRIPTION_CANCELLED",
]);

const subscriptionStatus = (eventType: string) => {
  if (eventType === "TRIAL_STARTED") return "TRIAL";
  if (
    eventType === "SUBSCRIPTION_ACTIVATED" ||
    eventType === "PAYMENT_SUCCEEDED"
  ) {
    return "ACTIVE";
  }
  if (eventType === "PAYMENT_FAILED") return "PAST_DUE";
  if (eventType === "SUBSCRIPTION_SUSPENDED") return "SUSPENDED";
  return "CANCELLED";
};

const secureCompare = (left: string, right: string) => {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    leftBuffer.length > 0 &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
};

export class PlatformBillingService {
  static async ingest(input: {
    provider: string;
    timestamp: string;
    eventId: string;
    signature: string;
    rawBody: Buffer;
    payload: {
      eventType: string;
      companySlug: string;
      planCode?: string;
      employeeLimit?: number | null;
      currentPeriodStart?: string | null;
      currentPeriodEnd?: string | null;
      trialEndsAt?: string | null;
      featureEntitlements?: Record<string, boolean>;
      invoice?: {
        providerInvoiceId: string;
        invoiceNumber?: string | null;
        currencyCode?: string;
        subtotalMinor: number;
        taxMinor: number;
        totalMinor: number;
        status: string;
        issuedAt?: string | null;
        paidAt?: string | null;
        metadata?: Record<string, unknown>;
      };
    };
  }) {
    await ensureControlSchema();
    const secret = process.env.BILLING_WEBHOOK_SECRET;
    if (!secret || secret.length < 32) {
      throw new AppError("Subscription billing webhook is not configured", 503);
    }
    const provider = input.provider.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,40}$/.test(provider)) {
      throw new AppError("Billing provider identifier is invalid", 400);
    }
    if (!allowedEvents.has(input.payload.eventType)) {
      throw new AppError("Unsupported billing event type", 400);
    }
    if (!/^[A-Za-z0-9._:-]{8,160}$/.test(input.eventId)) {
      throw new AppError("Billing event ID is invalid", 400);
    }
    const timestampMs = Number(input.timestamp);
    const normalizedTimestampMs =
      timestampMs < 10_000_000_000 ? timestampMs * 1000 : timestampMs;
    const maxSkewMs = Number(
      process.env.INTEGRATION_WEBHOOK_MAX_SKEW_MS || 5 * 60 * 1000,
    );
    if (
      !Number.isFinite(normalizedTimestampMs) ||
      Math.abs(Date.now() - normalizedTimestampMs) > maxSkewMs
    ) {
      throw new AppError("Billing webhook timestamp is expired or invalid", 401);
    }
    const signature = input.signature.replace(/^sha256=/i, "").toLowerCase();
    const expected = createHmac("sha256", secret)
      .update(input.timestamp)
      .update(".")
      .update(input.eventId)
      .update(".")
      .update(input.rawBody)
      .digest("hex");
    if (
      !/^[a-f0-9]{64}$/.test(signature) ||
      !secureCompare(signature, expected)
    ) {
      throw new AppError("Billing webhook signature verification failed", 401);
    }

    const company = await PlatformCompanyService.getBySlug(
      input.payload.companySlug,
      true,
    );
    await PlatformReleaseGateService.assertReady(
      company.id,
      "SUBSCRIPTION_BILLING",
    );
    const billingEventId = randomUUID();
    const payloadHash = createHash("sha256")
      .update(input.rawBody)
      .digest("hex");
    const inserted = await controlPool.query(
      `INSERT INTO platform_billing_events
        (id, company_id, provider, event_id, event_type, payload_hash, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PROCESSING')
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING id`,
      [
        billingEventId,
        company.id,
        provider,
        input.eventId,
        input.payload.eventType,
        payloadHash,
      ],
    );
    if (!inserted.rowCount) {
      throw new AppError("Billing event was already processed", 409);
    }

    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      const status = subscriptionStatus(input.payload.eventType);
      await client.query(
        `INSERT INTO platform_subscriptions
          (company_id, plan_code, status, trial_ends_at, current_period_start,
           current_period_end, employee_limit, feature_entitlements, updated_at)
         VALUES ($1, $2, $3, $4, COALESCE($5, NOW()), $6, $7, $8::jsonb, NOW())
         ON CONFLICT (company_id) DO UPDATE SET
           plan_code = COALESCE(EXCLUDED.plan_code, platform_subscriptions.plan_code),
           status = EXCLUDED.status,
           trial_ends_at = COALESCE(EXCLUDED.trial_ends_at, platform_subscriptions.trial_ends_at),
           current_period_start = COALESCE(EXCLUDED.current_period_start, platform_subscriptions.current_period_start),
           current_period_end = COALESCE(EXCLUDED.current_period_end, platform_subscriptions.current_period_end),
           employee_limit = COALESCE(EXCLUDED.employee_limit, platform_subscriptions.employee_limit),
           feature_entitlements = CASE
             WHEN EXCLUDED.feature_entitlements = '{}'::jsonb
             THEN platform_subscriptions.feature_entitlements
             ELSE EXCLUDED.feature_entitlements
           END,
           updated_at = NOW()`,
        [
          company.id,
          input.payload.planCode?.trim().toUpperCase() || "STANDARD",
          status,
          input.payload.trialEndsAt
            ? new Date(input.payload.trialEndsAt)
            : null,
          input.payload.currentPeriodStart
            ? new Date(input.payload.currentPeriodStart)
            : null,
          input.payload.currentPeriodEnd
            ? new Date(input.payload.currentPeriodEnd)
            : null,
          input.payload.employeeLimit ?? null,
          JSON.stringify(input.payload.featureEntitlements || {}),
        ],
      );
      if (input.payload.invoice) {
        const invoice = input.payload.invoice;
        await client.query(
          `INSERT INTO platform_invoices
            (id, company_id, provider, provider_invoice_id, invoice_number,
             currency_code, subtotal_minor, tax_minor, total_minor, status,
             issued_at, paid_at, metadata, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, NOW())
           ON CONFLICT (provider, provider_invoice_id) DO UPDATE SET
             invoice_number = EXCLUDED.invoice_number,
             currency_code = EXCLUDED.currency_code,
             subtotal_minor = EXCLUDED.subtotal_minor,
             tax_minor = EXCLUDED.tax_minor,
             total_minor = EXCLUDED.total_minor,
             status = EXCLUDED.status,
             issued_at = EXCLUDED.issued_at,
             paid_at = EXCLUDED.paid_at,
             metadata = EXCLUDED.metadata,
             updated_at = NOW()`,
          [
            randomUUID(),
            company.id,
            provider,
            invoice.providerInvoiceId,
            invoice.invoiceNumber || null,
            (invoice.currencyCode || "INR").toUpperCase(),
            invoice.subtotalMinor,
            invoice.taxMinor,
            invoice.totalMinor,
            invoice.status,
            invoice.issuedAt ? new Date(invoice.issuedAt) : null,
            invoice.paidAt ? new Date(invoice.paidAt) : null,
            JSON.stringify(invoice.metadata || {}),
          ],
        );
      }
      await client.query(
        `UPDATE platform_billing_events
         SET status = 'COMPLETED', processed_at = NOW() WHERE id = $1`,
        [billingEventId],
      );
      await client.query("COMMIT");
      await PlatformAuditService.log({
        companyId: company.id,
        action: "BILLING_WEBHOOK_PROCESSED",
        entityType: "BILLING_EVENT",
        entityId: input.eventId,
        description: `${input.payload.eventType} processed for ${company.name}`,
        metadata: { provider, status, payloadHash },
      });
      return { eventId: input.eventId, companySlug: company.slug, status };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      await controlPool.query(
        `UPDATE platform_billing_events
         SET status = 'FAILED', error_message = $2, processed_at = NOW()
         WHERE id = $1`,
        [
          billingEventId,
          error instanceof Error ? error.message.slice(0, 1000) : "Billing event failed",
        ],
      );
      throw error;
    } finally {
      client.release();
    }
  }
}
