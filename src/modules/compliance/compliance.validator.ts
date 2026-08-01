import { z } from "zod";

const id = z.string().uuid();
const money = z.number().finite().min(0).max(1_000_000_000);
export const statutoryRuleSchema = z.object({ body: z.object({
  ruleType: z.enum(["EPF", "ESI", "PT", "LWF", "TDS", "STATUTORY_BONUS"]),
  jurisdiction: z.string().trim().min(2).max(10).default("IN"), stateCode: z.string().trim().max(10).optional().nullable(),
  effectiveFrom: z.coerce.date(), effectiveTo: z.coerce.date().optional().nullable(),
  formula: z.object({ wageBase: z.enum(["GROSS", "STANDARD_SALARY"]).default("GROSS"), employeeRate: z.number().min(0).max(100).default(0), employerRate: z.number().min(0).max(100).default(0), wageCeiling: money.optional().nullable(), employeeFixedAmount: money.optional().nullable(), employerFixedAmount: money.optional().nullable(), rounding: z.enum(["NEAREST", "UP", "DOWN"]).default("NEAREST") }),
}) });
export const statutoryProfileSchema = z.object({ body: z.object({
  pan: z.string().trim().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional().nullable(), uan: z.string().trim().max(20).optional().nullable(), esiNumber: z.string().trim().max(30).optional().nullable(), ptStateCode: z.string().trim().max(10).optional().nullable(), taxRegime: z.string().trim().max(30).optional().nullable(), pfEnabled: z.boolean().default(false), esiEnabled: z.boolean().default(false), ptEnabled: z.boolean().default(false), lwfEnabled: z.boolean().default(false), tdsEnabled: z.boolean().default(false),
}) });
export const adjustmentSchema = z.object({ body: z.object({
  employeeId: id, type: z.enum(["ARREAR", "RETROACTIVE_PAY", "REIMBURSEMENT", "CLAIM", "BONUS", "VARIABLE_PAY", "RECOVERY"]), amount: z.number().positive().max(100_000_000), taxable: z.boolean().default(true), periodStart: z.coerce.date(), periodEnd: z.coerce.date(), description: z.string().trim().min(3).max(500), evidenceUrl: z.string().url().max(1000).optional().nullable(),
}) });
export const adjustmentReviewSchema = z.object({ body: z.object({ status: z.enum(["APPROVED", "REJECTED"]) }) });
export const settlementSchema = z.object({ body: z.object({ employeeId: id, lastWorkingDay: z.coerce.date(), payableDays: z.number().min(0).max(366), noticeRecovery: money.default(0), leaveEncashment: money.default(0), gratuity: money.default(0), otherEarnings: money.default(0), otherDeductions: money.default(0) }) });
export const bankBatchSchema = z.object({ body: z.object({ reference: z.string().trim().min(3).max(80), paymentDate: z.coerce.date(), bankFormat: z.string().trim().min(2).max(40), items: z.array(z.object({ payrollId: id, accountName: z.string().trim().min(2).max(120), accountNumber: z.string().trim().regex(/^\d{6,20}$/), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/) })).min(1).max(2000) }) });
export const ruleStatusSchema = z.object({ body: z.object({ status: z.enum(["REVIEWED", "ACTIVE", "RETIRED"]) }) });
export const complianceArtifactSchema = z.object({ body: z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  schemaVersion: z.string().trim().min(1).max(80),
}).refine((value) => value.to >= value.from, { message: "Compliance period end must follow its start" }) });
export const complianceArtifactReviewSchema = z.object({ body: z.object({ status: z.enum(["APPROVED", "REJECTED"]) }) });
export const complianceArtifactFiledSchema = z.object({ body: z.object({ filingReference: z.string().trim().min(3).max(200), filedAt: z.coerce.date().optional() }) });
