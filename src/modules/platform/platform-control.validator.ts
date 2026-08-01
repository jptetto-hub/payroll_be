import { z } from "zod";
import { COMPANY_VALIDITY_PLANS } from "./platform-company.service";

const strongPassword = z
  .string()
  .min(12)
  .max(200)
  .regex(/[a-z]/, "Password requires a lowercase letter")
  .regex(/[A-Z]/, "Password requires an uppercase letter")
  .regex(/\d/, "Password requires a number")
  .regex(/[^A-Za-z0-9]/, "Password requires a symbol");

export const platformLoginSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(3).max(160),
    password: z.string().min(1).max(200),
    otp: z.string().trim().regex(/^\d{6}$/).optional(),
  }),
});

export const platformForgotPasswordSchema = z.object({
  body: z.object({ identifier: z.string().trim().min(3).max(160) }),
});

export const platformResetPasswordSchema = z.object({
  body: z.object({
    token: z.string().trim().min(40).max(200),
    password: strongPassword,
  }),
});

export const platformSetupSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().email().max(160).nullable().optional(),
    phone: z.string().trim().regex(/^[6-9]\d{9}$/),
    password: strongPassword,
  }),
});

export const createPlatformAdminSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().email().max(160).nullable().optional(),
    phone: z.string().trim().regex(/^[6-9]\d{9}$/),
    password: strongPassword,
    companyIds: z.array(z.string().min(1)).max(500).optional(),
  }),
});

export const platformAdminStatusSchema = z.object({
  body: z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }),
});

export const platformCompanySchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(120),
    appTitle: z.string().trim().min(2).max(120).nullable().optional(),
    slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
    companyCode: z.string().trim().min(2).max(20),
    companyLegalName: z.string().trim().max(160).nullable().optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currencyCode: z.string().trim().length(3).optional(),
    companyTagline: z.string().trim().max(180).nullable().optional(),
    registrationNumber: z.string().trim().max(120).nullable().optional(),
    taxIdentificationNumber: z.string().trim().max(120).nullable().optional(),
    payrollContactEmail: z.string().email().max(160).nullable().optional(),
    payrollContactPhone: z.string().trim().max(30).nullable().optional(),
    addressLine1: z.string().trim().max(160).nullable().optional(),
    addressLine2: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    state: z.string().trim().max(80).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    companyLogoUrl: z.string().url().max(500).nullable().optional(),
    organizationTimezone: z.string().trim().min(3).max(80).optional(),
    advancesEnabled: z.boolean().optional(),
    attendanceMode: z.literal("MANUAL").optional(),
    salaryStructureMode: z.enum(["DISABLED", "OPTIONAL", "REQUIRED"]).optional(),
    adminName: z.string().trim().min(2).max(80),
    adminPhone: z.string().trim().regex(/^[6-9]\d{9}$/),
    adminEmail: z.string().email().max(160),
    adminPassword: strongPassword,
    validityPlan: z.enum(COMPANY_VALIDITY_PLANS).default("LIFETIME"),
  }),
});

export const platformCompanyStatusSchema = z.object({
  body: z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }),
});

export const platformCompanyValiditySchema = z.object({
  body: z.object({ validityPlan: z.enum(COMPANY_VALIDITY_PLANS) }),
});

export const platformCompanyAssignmentsSchema = z.object({
  body: z.object({ platformAdminIds: z.array(z.string().min(1)).max(500) }),
});

export const platformCompanyProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    appTitle: z.string().trim().min(2).max(120).nullable().optional(),
    companyCode: z.string().trim().min(2).max(20).optional(),
    companyLegalName: z.string().trim().max(160).nullable().optional(),
    country: z.string().trim().min(2).max(80).optional(),
    currencyCode: z.string().trim().length(3).optional(),
    companyTagline: z.string().trim().max(180).nullable().optional(),
    registrationNumber: z.string().trim().max(120).nullable().optional(),
    taxIdentificationNumber: z.string().trim().max(120).nullable().optional(),
    payrollContactEmail: z.string().email().max(160).nullable().optional(),
    payrollContactPhone: z.string().trim().max(30).nullable().optional(),
    addressLine1: z.string().trim().max(160).nullable().optional(),
    addressLine2: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    state: z.string().trim().max(80).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    companyLogoUrl: z.string().url().max(500).nullable().optional(),
    organizationTimezone: z.string().trim().min(3).max(80).optional(),
    advancesEnabled: z.boolean().optional(),
    salaryStructureMode: z.enum(["DISABLED", "OPTIONAL", "REQUIRED"]).optional(),
  }).refine((value) => Object.keys(value).length > 0, {
    message: "At least one company profile field is required",
  }),
});

export const platformMfaCodeSchema = z.object({
  body: z.object({ code: z.string().trim().regex(/^\d{6}$/) }),
});

export const platformSupportSessionSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(10).max(500),
    ticketReference: z.string().trim().max(120).nullable().optional(),
    durationMinutes: z.number().int().min(5).max(60).default(30),
  }),
});

export const platformSubscriptionSchema = z.object({
  body: z.object({
    planCode: z.string().trim().min(2).max(40),
    status: z.enum(["TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED"]),
    employeeLimit: z.number().int().positive().max(1_000_000).nullable().optional(),
    currentPeriodEnd: z.string().datetime().nullable().optional(),
    trialEndsAt: z.string().datetime().nullable().optional(),
    featureEntitlements: z.record(z.string(), z.boolean()).optional(),
  }),
});

export const platformReleaseGateSchema = z.object({
  body: z.object({
    status: z.enum(["BLOCKED", "CONFIGURING", "REVIEW_REQUIRED", "READY"]),
    evidenceReference: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  }),
});

export const platformBiometricCredentialSchema = z.object({
  body: z.object({
    displayName: z.string().trim().min(3).max(120),
  }),
});

const billingInvoiceSchema = z.object({
  providerInvoiceId: z.string().trim().min(3).max(160),
  invoiceNumber: z.string().trim().max(120).nullable().optional(),
  currencyCode: z.string().trim().length(3).optional(),
  subtotalMinor: z.number().int().nonnegative(),
  taxMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  status: z.string().trim().min(2).max(40),
  issuedAt: z.string().datetime().nullable().optional(),
  paidAt: z.string().datetime().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).refine(
  (invoice) => invoice.totalMinor === invoice.subtotalMinor + invoice.taxMinor,
  { message: "Invoice total must equal subtotal plus tax" },
);

export const platformBillingWebhookSchema = z.object({
  body: z.object({
    eventType: z.enum([
      "TRIAL_STARTED",
      "SUBSCRIPTION_ACTIVATED",
      "PAYMENT_SUCCEEDED",
      "PAYMENT_FAILED",
      "SUBSCRIPTION_SUSPENDED",
      "SUBSCRIPTION_CANCELLED",
    ]),
    companySlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
    planCode: z.string().trim().min(2).max(40).optional(),
    employeeLimit: z.number().int().positive().max(1_000_000).nullable().optional(),
    currentPeriodStart: z.string().datetime().nullable().optional(),
    currentPeriodEnd: z.string().datetime().nullable().optional(),
    trialEndsAt: z.string().datetime().nullable().optional(),
    featureEntitlements: z.record(z.string(), z.boolean()).optional(),
    invoice: billingInvoiceSchema.optional(),
  }),
});

export const platformInfrastructureSchema = z.object({
  body: z.object({
    readDatabaseUrl: z
      .string()
      .trim()
      .max(2000)
      .refine((value) => {
        try {
          return ["postgres:", "postgresql:"].includes(new URL(value).protocol);
        } catch {
          return false;
        }
      }, "readDatabaseUrl must be a PostgreSQL URL")
      .nullable(),
  }),
});

export const platformRecoveryDrillSchema = z.object({
  body: z.object({
    drillType: z.enum(["STANDBY_FAILOVER", "PITR", "LOGICAL_RESTORE"]),
    status: z.enum(["PASSED", "FAILED"]),
    startedAt: z.string().datetime(),
    completedAt: z.string().datetime(),
    recoveryPointAt: z.string().datetime().nullable().optional(),
    rpoSeconds: z.number().int().nonnegative().max(31_536_000).nullable().optional(),
    rtoSeconds: z.number().int().positive().max(31_536_000),
    evidenceReference: z.string().trim().min(3).max(500),
    notes: z.string().trim().max(2000).nullable().optional(),
  }),
});

export const platformAcceptanceTestSchema = z.object({
  body: z.object({
    capability: z.enum([
      "STATUTORY_FILING",
      "BIOMETRIC_ATTENDANCE",
      "BANK_INTEGRATION",
      "BUSINESS_INTEGRATIONS",
      "WHATSAPP_DELIVERY",
      "SUBSCRIPTION_BILLING",
      "DISASTER_RECOVERY",
    ]),
    testType: z.enum([
      "QUALIFIED_REVIEW",
      "GOVERNMENT_UTILITY_ACCEPTANCE",
      "SIGNATURE_VALIDATION",
      "REPLAY_REJECTION",
      "PUNCH_RECONCILIATION",
      "PROVIDER_FORMAT_ACCEPTANCE",
      "IDEMPOTENCY",
      "PAYMENT_RECONCILIATION",
      "SANDBOX_SYNC",
      "DATA_RECONCILIATION",
      "TEMPLATE_APPROVAL",
      "CONSENT_FLOW",
      "DELIVERY_WEBHOOK",
      "SIGNED_WEBHOOK",
      "INVOICE_TAX_REVIEW",
      "BILLING_RECONCILIATION",
      "STANDBY_FAILOVER",
      "PITR",
    ]),
    status: z.enum(["PASSED", "FAILED"]),
    completedAt: z.string().datetime(),
    evidenceReference: z.string().trim().min(3).max(500),
    notes: z.string().trim().max(2000).nullable().optional(),
  }),
});
