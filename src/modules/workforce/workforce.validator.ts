import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const id = z.string().uuid();

export const branchSchema = z.object({
  body: z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120), address: z.string().trim().max(500).optional(), stateCode: z.string().trim().max(10).optional() }),
});
export const locationSchema = z.object({
  body: z.object({ branchId: id, code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120), address: z.string().trim().max(500).optional(), timezone: z.string().trim().min(3).max(80) }),
});
export const shiftSchema = z.object({
  body: z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120), startTime: time, endTime: time, breakMinutes: z.number().int().min(0).max(480).default(0), graceMinutes: z.number().int().min(0).max(180).default(0), crossesMidnight: z.boolean().default(false), weeklyOffDays: z.array(z.number().int().min(0).max(6)).default([0]) }),
});
export const shiftAssignmentSchema = z.object({
  body: z.object({ employeeIds: z.array(id).min(1).max(500), shiftId: id, effectiveFrom: z.coerce.date(), effectiveTo: z.coerce.date().optional() }),
});
export const holidaySchema = z.object({
  body: z.object({ locationId: id.optional().nullable(), name: z.string().trim().min(2).max(120), date: z.coerce.date(), optional: z.boolean().default(false) }),
});
export const leaveTypeSchema = z.object({
  body: z.object({ code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(120), paid: z.boolean().default(true), annualEntitlement: z.number().min(0).max(366), accrualFrequency: z.enum(["MONTHLY", "QUARTERLY", "ANNUAL", "NONE"]).default("MONTHLY"), carryForwardEnabled: z.boolean().default(false), maxCarryForward: z.number().min(0).max(366).optional().nullable(), lopWhenExhausted: z.boolean().default(true), compOff: z.boolean().default(false) }),
});
export const leaveRequestSchema = z.object({
  body: z.object({ employeeId: id.optional(), leaveTypeId: id, fromDate: z.coerce.date(), toDate: z.coerce.date(), days: z.number().positive().max(366), reason: z.string().trim().max(500).optional() }),
});
export const reviewSchema = z.object({
  body: z.object({ status: z.enum(["APPROVED", "REJECTED"]), note: z.string().trim().max(500).optional() }),
});
export const leaveAccrualSchema = z.object({
  body: z.object({ asOf: z.coerce.date().optional() }),
});
export const leaveBalanceAdjustmentSchema = z.object({
  body: z.object({
    employeeId: id,
    leaveTypeId: id,
    year: z.number().int().min(2000).max(2200),
    days: z.number().min(-366).max(366).refine((value) => value !== 0),
    reason: z.string().trim().min(3).max(500),
  }),
});
export const regularizationSchema = z.object({
  body: z.object({ attendanceDate: z.coerce.date(), requestedCheckIn: z.coerce.date().optional(), requestedCheckOut: z.coerce.date().optional(), reason: z.string().trim().min(3).max(500) }).refine((value) => value.requestedCheckIn || value.requestedCheckOut, { message: "Provide a check-in or check-out time" }),
});
export const punchImportSchema = z.object({
  body: z.object({ punches: z.array(z.object({ employeeId: id, externalEventId: z.string().trim().max(160).optional(), deviceId: z.string().trim().max(120).optional(), punchedAt: z.coerce.date(), direction: z.enum(["IN", "OUT", "UNKNOWN"]), source: z.enum(["BIOMETRIC", "API", "IMPORT", "MANUAL"]), rawPayload: z.record(z.string(), z.unknown()).optional() })).min(1).max(5000) }),
});
export const punchReconciliationSchema = z.object({
  body: z.object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    employeeIds: z.array(id).min(1).max(1000).optional(),
    dryRun: z.boolean().default(false),
  }).refine((value) => value.to >= value.from, { message: "Reconciliation end must follow its start" })
    .refine((value) => value.to.getTime() - value.from.getTime() <= 31 * 24 * 60 * 60 * 1000, { message: "Reconcile at most 31 days at a time" }),
});
export const scopeAssignmentSchema = z.object({
  body: z.object({ scopes: z.array(z.object({ scopeType: z.enum(["COMPANY", "BRANCH", "DEPARTMENT", "LOCATION", "SELF"]), scopeId: z.string().trim().min(1).max(100) })).max(200) }),
});
