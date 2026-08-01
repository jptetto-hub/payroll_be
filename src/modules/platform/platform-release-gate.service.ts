import { AttendanceMode } from "@prisma/client";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { prisma } from "../../config/prisma";
import { runWithTenant } from "../../config/tenant-context";
import { AppError } from "../../shared/utils/app-error";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformCompanyService } from "./platform-company.service";

export const PLATFORM_RELEASE_CAPABILITIES = [
  {
    key: "STATUTORY_FILING",
    label: "Indian statutory filing",
    requirement:
      "Qualified payroll/tax review and accepted government-utility test evidence",
  },
  {
    key: "BIOMETRIC_ATTENDANCE",
    label: "Biometric attendance",
    requirement:
      "Active signed device credential plus duplicate, replay, and reconciliation acceptance tests",
  },
  {
    key: "BANK_INTEGRATION",
    label: "Bank integration",
    requirement:
      "Bank-approved file/API format and maker-checker acceptance evidence",
  },
  {
    key: "BUSINESS_INTEGRATIONS",
    label: "Accounting, HR, expense and analytics integrations",
    requirement:
      "Provider sandbox acceptance, tenant mapping review, idempotency and reconciliation evidence",
  },
  {
    key: "WHATSAPP_DELIVERY",
    label: "WhatsApp document delivery",
    requirement:
      "Approved WhatsApp business account, approved document template, consent and delivery-webhook evidence",
  },
  {
    key: "SUBSCRIPTION_BILLING",
    label: "Subscription billing",
    requirement:
      "Configured signed provider webhook, invoice/tax review, and reconciliation test",
  },
  {
    key: "DISASTER_RECOVERY",
    label: "Live failover and PITR",
    requirement:
      "Timed standby failover and point-in-time recovery drill with recorded RPO/RTO",
  },
] as const;

export type PlatformReleaseCapability =
  (typeof PLATFORM_RELEASE_CAPABILITIES)[number]["key"];
export type PlatformReleaseGateStatus =
  | "BLOCKED"
  | "CONFIGURING"
  | "REVIEW_REQUIRED"
  | "READY";

const capabilityKeys = new Set<string>(
  PLATFORM_RELEASE_CAPABILITIES.map((item) => item.key),
);
const acceptanceRequirements: Partial<Record<PlatformReleaseCapability, string[]>> = {
  STATUTORY_FILING: ["QUALIFIED_REVIEW", "GOVERNMENT_UTILITY_ACCEPTANCE"],
  BIOMETRIC_ATTENDANCE: ["SIGNATURE_VALIDATION", "REPLAY_REJECTION", "PUNCH_RECONCILIATION"],
  BANK_INTEGRATION: ["PROVIDER_FORMAT_ACCEPTANCE", "IDEMPOTENCY", "PAYMENT_RECONCILIATION"],
  BUSINESS_INTEGRATIONS: ["SANDBOX_SYNC", "IDEMPOTENCY", "DATA_RECONCILIATION"],
  WHATSAPP_DELIVERY: ["TEMPLATE_APPROVAL", "CONSENT_FLOW", "DELIVERY_WEBHOOK"],
  SUBSCRIPTION_BILLING: ["SIGNED_WEBHOOK", "INVOICE_TAX_REVIEW", "BILLING_RECONCILIATION"],
};

const publicGate = (row: any) => {
  const definition = PLATFORM_RELEASE_CAPABILITIES.find(
    (item) => item.key === row.capability,
  );
  return {
    capability: row.capability as PlatformReleaseCapability,
    label: definition?.label || row.capability,
    requirement: definition?.requirement || "External release evidence is required",
    status: row.status as PlatformReleaseGateStatus,
    evidenceReference: row.evidence_reference || null,
    notes: row.notes || null,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    updatedAt: row.updated_at,
  };
};

export class PlatformReleaseGateService {
  static async ensureForCompany(companyId: string) {
    await ensureControlSchema();
    for (const capability of PLATFORM_RELEASE_CAPABILITIES) {
      await controlPool.query(
        `INSERT INTO platform_release_gates (company_id, capability)
         VALUES ($1, $2)
         ON CONFLICT (company_id, capability) DO NOTHING`,
        [companyId, capability.key],
      );
    }
  }

  static async list(companyId: string) {
    await this.ensureForCompany(companyId);
    const result = await controlPool.query(
      `SELECT * FROM platform_release_gates
       WHERE company_id = $1 ORDER BY capability ASC`,
      [companyId],
    );
    return result.rows.map(publicGate);
  }

  static async isReady(
    companyId: string,
    capability: PlatformReleaseCapability,
  ) {
    await this.ensureForCompany(companyId);
    const result = await controlPool.query(
      `SELECT status FROM platform_release_gates
       WHERE company_id = $1 AND capability = $2`,
      [companyId, capability],
    );
    return result.rows[0]?.status === "READY";
  }

  static async assertReady(
    companyId: string,
    capability: PlatformReleaseCapability,
  ) {
    if (!(await this.isReady(companyId, capability))) {
      const definition = PLATFORM_RELEASE_CAPABILITIES.find(
        (item) => item.key === capability,
      );
      throw new AppError(
        `${definition?.label || capability} is blocked until its vendor release gate is marked Ready`,
        409,
      );
    }
  }

  static async update(
    companySlug: string,
    capability: string,
    input: {
      status: PlatformReleaseGateStatus;
      evidenceReference?: string | null;
      notes?: string | null;
    },
    actorId: string,
  ) {
    if (!capabilityKeys.has(capability)) {
      throw new AppError("Unsupported release capability", 400);
    }
    if (input.status === "READY" && !input.evidenceReference?.trim()) {
      throw new AppError(
        "Evidence reference is required before a release gate can be marked Ready",
        400,
      );
    }
    const company = await PlatformCompanyService.getBySlug(companySlug, true);
    await PlatformCompanyService.assertPlatformAdminCanManage(
      actorId,
      company.id,
    );
    await this.ensureForCompany(company.id);

    if (
      capability === "BIOMETRIC_ATTENDANCE" &&
      input.status === "READY"
    ) {
      const credential = await controlPool.query(
        `SELECT 1 FROM platform_integration_credentials
         WHERE company_id = $1 AND kind = 'BIOMETRIC' AND status = 'ACTIVE'`,
        [company.id],
      );
      if (!credential.rowCount) {
        throw new AppError(
          "Rotate an active biometric signing secret before marking the integration Ready",
          409,
        );
      }
    }

    if (capability === "DISASTER_RECOVERY" && input.status === "READY") {
      const drills = await controlPool.query(
        `SELECT COUNT(DISTINCT drill_type)::int AS passed_types
         FROM platform_recovery_drills
         WHERE company_id = $1
           AND status = 'PASSED'
           AND drill_type IN ('STANDBY_FAILOVER', 'PITR')
           AND completed_at >= NOW() - INTERVAL '180 days'`,
        [company.id],
      );
      if (Number(drills.rows[0]?.passed_types || 0) < 2) {
        throw new AppError(
          "A passed standby-failover drill and PITR drill from the last 180 days are required",
          409,
        );
      }
    }

    const requiredAcceptanceTests = acceptanceRequirements[capability as PlatformReleaseCapability];
    if (input.status === "READY" && requiredAcceptanceTests?.length) {
      const passed = await controlPool.query(
        `SELECT DISTINCT test_type
         FROM platform_acceptance_tests
         WHERE company_id = $1
           AND capability = $2
           AND status = 'PASSED'
           AND completed_at >= NOW() - INTERVAL '180 days'
           AND test_type = ANY($3::text[])`,
        [company.id, capability, requiredAcceptanceTests],
      );
      const passedTypes = new Set(passed.rows.map((row) => row.test_type));
      const missing = requiredAcceptanceTests.filter((test) => !passedTypes.has(test));
      if (missing.length) {
        throw new AppError(
          `Record recent passed acceptance evidence for: ${missing.join(", ")}`,
          409,
        );
      }
    }

    if (
      capability === "SUBSCRIPTION_BILLING" &&
      input.status === "READY" &&
      (!process.env.BILLING_WEBHOOK_SECRET ||
        process.env.BILLING_WEBHOOK_SECRET.length < 32)
    ) {
      throw new AppError(
        "Configure BILLING_WEBHOOK_SECRET with at least 32 characters before enabling signed billing",
        409,
      );
    }

    if (capability === "STATUTORY_FILING" && input.status === "READY") {
      const activeRules = await runWithTenant(company, () =>
        prisma.statutoryRuleVersion.count({ where: { status: "ACTIVE" } }),
      );
      if (!activeRules) {
        throw new AppError(
          "At least one reviewed statutory rule version must be active before filing is enabled",
          409,
        );
      }
    }

    if (
      ["BANK_INTEGRATION", "BUSINESS_INTEGRATIONS", "WHATSAPP_DELIVERY"].includes(capability) &&
      input.status === "READY"
    ) {
      const providers =
        capability === "BANK_INTEGRATION"
          ? ["BANK_API"]
          : capability === "WHATSAPP_DELIVERY"
            ? ["WHATSAPP"]
            : ["ZOHO_BOOKS", "ZOHO_EXPENSE", "ZOHO_PEOPLE", "ZOHO_ANALYTICS"];
      const configured = await runWithTenant(company, () =>
        prisma.tenantIntegration.count({
          where: {
            provider: { in: providers as any },
            secretEncrypted: { not: null },
          },
        }),
      );
      if (!configured) {
        throw new AppError(
          "Configure the tenant provider endpoint and write-only credential before marking this release gate Ready",
          409,
        );
      }
    }

    await controlPool.query(
      `UPDATE platform_release_gates
       SET status = $3,
           evidence_reference = $4,
           notes = $5,
           reviewed_by = $6,
           reviewed_at = CASE WHEN $3 = 'READY' THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE company_id = $1 AND capability = $2`,
      [
        company.id,
        capability,
        input.status,
        input.evidenceReference?.trim() || null,
        input.notes?.trim() || null,
        actorId,
      ],
    );

    if (capability === "BIOMETRIC_ATTENDANCE") {
      const enabled = input.status === "READY";
      await runWithTenant(company, () =>
        prisma.systemSetting.upsert({
          where: { id: "default-settings" },
          update: {
            biometricIntegrationEnabled: enabled,
            attendanceMode: enabled
              ? AttendanceMode.BIOMETRIC
              : AttendanceMode.MANUAL,
          },
          create: {
            id: "default-settings",
            biometricIntegrationEnabled: enabled,
            attendanceMode: enabled
              ? AttendanceMode.BIOMETRIC
              : AttendanceMode.MANUAL,
          },
        }),
      );
    }

    if (capability === "STATUTORY_FILING") {
      await runWithTenant(company, () =>
        prisma.systemSetting.upsert({
          where: { id: "default-settings" },
          update: { statutoryComplianceEnabled: input.status === "READY" },
          create: {
            id: "default-settings",
            statutoryComplianceEnabled: input.status === "READY",
          },
        }),
      );
    }

    await PlatformAuditService.log({
      actorPlatformUserId: actorId,
      companyId: company.id,
      action: "RELEASE_GATE_UPDATED",
      entityType: "RELEASE_GATE",
      entityId: capability,
      description: `${capability} changed to ${input.status} for ${company.name}`,
      metadata: {
        status: input.status,
        evidenceReference: input.evidenceReference?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });
    return this.list(company.id);
  }
}
