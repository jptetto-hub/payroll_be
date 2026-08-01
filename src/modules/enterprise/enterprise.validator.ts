import { z } from "zod";

const id = z.string().uuid();
const money = z.number().finite().min(0).max(1_000_000_000);
const financialYear = z.string().regex(/^20\d{2}-\d{2}$/, "Financial year must use YYYY-YY");
const httpUrl = z.string().url().max(1500).refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "https:" || (process.env.NODE_ENV !== "production" && protocol === "http:");
}, "A secure HTTPS URL is required");
const reservedIntegrationHeaders = new Set([
  "authorization",
  "content-length",
  "content-type",
  "host",
  "idempotency-key",
  "x-organization-id",
  "x-payroll-integration",
]);
const additionalIntegrationHeaders = z.record(z.string(), z.string().max(500)).superRefine((headers, ctx) => {
  for (const [name, value] of Object.entries(headers)) {
    const normalized = name.trim().toLowerCase();
    if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(name) || reservedIntegrationHeaders.has(normalized)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Header ${name} is reserved or invalid` });
    }
    if (/[\r\n]/.test(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Header ${name} contains an invalid line break` });
    }
  }
});

export const taxDeclarationSchema = z.object({
  body: z.object({
    employeeId: id.optional(),
    financialYear,
    taxRegime: z.enum(["OLD", "NEW"]),
  }),
});

export const taxItemSchema = z.object({
  body: z.object({
    category: z.string().trim().min(2).max(80),
    sectionCode: z.string().trim().max(30).optional().nullable(),
    description: z.string().trim().min(2).max(300),
    declaredAmount: money,
    employerProvided: z.boolean().default(false),
    note: z.string().trim().max(500).optional().nullable(),
  }),
});

export const investmentProofSchema = z.object({
  body: z.object({
    declarationItemId: id,
    documentUrl: httpUrl,
    fileName: z.string().trim().min(1).max(240),
    mimeType: z.enum(["application/pdf", "image/png", "image/jpeg", "image/webp"]),
    checksum: z.string().trim().regex(/^[a-f0-9]{64}$/i),
    amount: money,
  }),
});

export const taxReviewSchema = z.object({
  body: z.object({
    status: z.enum(["APPROVED", "REJECTED"]),
    reviewerNote: z.string().trim().max(1000).optional().nullable(),
    acceptedItems: z.array(z.object({ itemId: id, acceptedAmount: money })).max(250).default([]),
  }),
});

export const benefitPlanSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(30),
    name: z.string().trim().min(2).max(140),
    description: z.string().trim().max(500).optional().nullable(),
    effectiveFrom: z.coerce.date(),
    effectiveTo: z.coerce.date().optional().nullable(),
    annualLimit: money,
    components: z.array(z.object({
      code: z.string().trim().min(2).max(30),
      name: z.string().trim().min(2).max(140),
      description: z.string().trim().max(500).optional().nullable(),
      annualLimit: money,
      taxable: z.boolean().default(false),
      proofRequired: z.boolean().default(false),
      displayOrder: z.number().int().min(0).max(1000).default(0),
    })).min(1).max(100),
  }).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
    message: "Benefit plan end date must follow its start date",
  }),
});

export const benefitElectionSchema = z.object({
  body: z.object({
    employeeId: id.optional(),
    planId: id,
    componentId: id,
    financialYear,
    electedAmount: money,
  }),
});

export const benefitReviewSchema = z.object({
  body: z.object({
    status: z.enum(["APPROVED", "REJECTED"]),
    approvedAmount: money.optional(),
    reviewerNote: z.string().trim().max(1000).optional().nullable(),
  }),
});

export const contractorSchema = z.object({
  body: z.object({
    contractorCode: z.string().trim().min(2).max(30),
    name: z.string().trim().min(2).max(140),
    businessName: z.string().trim().max(180).optional().nullable(),
    email: z.string().email().max(180).optional().nullable(),
    phone: z.string().trim().min(7).max(30),
    pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional().nullable(),
    gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/).optional().nullable(),
    address: z.string().trim().max(800).optional().nullable(),
    serviceCategory: z.string().trim().max(120).optional().nullable(),
    bankAccountName: z.string().trim().max(140).optional().nullable(),
    bankAccountNumber: z.string().trim().regex(/^\d{6,20}$/).optional().nullable(),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional().nullable(),
    isActive: z.boolean().default(true),
  }),
});

export const contractorPaymentSchema = z.object({
  body: z.object({
    contractorId: id,
    periodStart: z.coerce.date(),
    periodEnd: z.coerce.date(),
    invoiceNumber: z.string().trim().max(80).optional().nullable(),
    grossAmount: money,
    tdsAmount: money.default(0),
    otherDeduction: money.default(0),
    description: z.string().trim().min(2).max(500),
    evidenceUrl: httpUrl.optional().nullable(),
  }).refine((value) => value.periodEnd >= value.periodStart, {
    message: "Contractor payment period end must follow its start",
  }).refine((value) => value.tdsAmount + value.otherDeduction <= value.grossAmount, {
    message: "Contractor deductions cannot exceed gross amount",
  }),
});

const workflowConditions = z.object({
  amountMin: money.optional(),
  amountMax: money.optional(),
  branchIds: z.array(id).max(100).optional(),
  departmentIds: z.array(id).max(100).optional(),
  locationIds: z.array(id).max(100).optional(),
  salaryTypes: z.array(z.enum(["WEEKLY", "MONTHLY"])).max(2).optional(),
  categories: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
  requesterRoles: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
}).default({});

export const approvalWorkflowSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(160),
    entityType: z.enum([
      "TAX_DECLARATION",
      "BENEFIT_ELECTION",
      "CONTRACTOR_PAYMENT",
      "PAY_ADJUSTMENT",
      "FULL_AND_FINAL",
      "BANK_PAYMENT_BATCH",
    ]),
    priority: z.number().int().min(1).max(10_000).default(100),
    conditions: workflowConditions,
    isActive: z.boolean().default(true),
    levels: z.array(z.object({
      levelNumber: z.number().int().min(1).max(20),
      name: z.string().trim().min(2).max(120),
      requiredPermission: z.string().trim().regex(/^[a-z][a-z0-9_.-]+$/).max(120),
      minimumApprovals: z.number().int().min(1).max(25).default(1),
      allowSelfApproval: z.boolean().default(false),
      slaHours: z.number().int().min(1).max(8760).optional().nullable(),
      escalationPermission: z.string().trim().regex(/^[a-z][a-z0-9_.-]+$/).max(120).optional().nullable(),
    })).min(1).max(20),
  }).refine((value) => new Set(value.levels.map((level) => level.levelNumber)).size === value.levels.length, {
    message: "Approval level numbers must be unique",
  }).refine((value) => value.levels.map((level) => level.levelNumber).sort((a, b) => a - b).every((number, index) => number === index + 1), {
    message: "Approval levels must be consecutive and start at 1",
  }),
});

export const approvalDecisionSchema = z.object({
  body: z.object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    comment: z.string().trim().max(1000).optional().nullable(),
  }),
});

export const approvalWorkflowStatusSchema = z.object({
  body: z.object({ isActive: z.boolean() }),
});

export const integrationSchema = z.object({
  body: z.object({
    provider: z.enum(["BANK_API", "ZOHO_BOOKS", "ZOHO_EXPENSE", "ZOHO_PEOPLE", "ZOHO_ANALYTICS", "WHATSAPP"]),
    displayName: z.string().trim().min(2).max(120),
    status: z.enum(["CONFIGURING", "ACTIVE", "PAUSED"]).default("CONFIGURING"),
    config: z.object({
      endpointUrl: httpUrl,
      organizationId: z.string().trim().max(160).optional(),
      accountId: z.string().trim().max(160).optional(),
      templateName: z.string().trim().max(160).optional(),
      resourceMappings: z.record(z.string(), z.string()).optional(),
      additionalHeaders: additionalIntegrationHeaders.optional(),
    }),
    secret: z.string().min(16).max(8192).optional(),
  }),
});

export const integrationRunSchema = z.object({
  body: z.object({
    resourceType: z.enum(["EMPLOYEES", "ATTENDANCE", "PAYROLL_JOURNALS", "EXPENSES", "ANALYTICS"]),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    pushToProvider: z.boolean().default(false),
  }).refine((value) => !value.from || !value.to || value.to >= value.from, {
    message: "Integration date range is invalid",
  }),
});

export const documentDeliverySchema = z.object({
  body: z.object({
    employeeId: id,
    documentType: z.enum(["PAYSLIP", "FORM16", "REPORT", "FULL_AND_FINAL"]),
    referenceId: z.string().trim().min(1).max(160),
    documentUrl: httpUrl,
    fileName: z.string().trim().min(1).max(240),
    caption: z.string().trim().max(1000).optional(),
    consentReference: z.string().trim().min(3).max(240),
  }),
});

export const paymentReviewSchema = z.object({
  body: z.object({
    status: z.enum(["APPROVED", "REJECTED"]),
    reviewerNote: z.string().trim().max(1000).optional().nullable(),
  }),
});
