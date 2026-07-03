# Multi-User Upgrade Stage 6 Implementation

Stage 6 improves payroll multi-user safety while preserving the existing payroll generation, cancellation, recalculation, queue, ledger, payslip, and locking flows.

## What Changed

- Payroll generation now writes:
  - `generatedByUserId`
  - `generatedAt`
- Single payroll background jobs now carry `appUserId` into payroll generation audit context.
- Payroll cancellation now writes:
  - `cancelledByUserId`
  - existing `cancelledById`
  - `cancelledAt`
  - `cancelReason`
- Payroll recalculation now writes:
  - `recalculatedByUserId`
  - existing `recalculatedBy`
  - `generatedByUserId`
  - `generatedAt`
- Payroll list responses now include generated, approved, paid, cancelled, and reversed actor/timestamp fields.
- Advance settlement during payroll generation now uses expected-balance checks. If another job/user changes the advance balance while payroll is being generated, generation fails with HTTP `409 Conflict` instead of silently applying stale settlement data.

## New Payroll Workflow APIs

All endpoints preserve existing auth, role, module, and action-permission checks.

- `POST /api/payroll/:id/approve`
- `POST /api/payroll/:id/mark-paid`
- `POST /api/payroll/:id/reverse`

Approve:

- Allowed for `ADMIN` and `SUPER_ADMIN`.
- Requires `payroll.approve`.
- Transitions `GENERATED -> APPROVED`.
- Writes `approvedByUserId` and `approvedAt`.

Mark paid:

- Allowed for `ADMIN` and `SUPER_ADMIN`.
- Requires `payroll.mark_paid`.
- Transitions `GENERATED|APPROVED -> PAID`.
- Writes `paidByUserId` and `paidAt`.

Reverse:

- Allowed for `SUPER_ADMIN`.
- Requires `payroll.reverse`.
- Transitions `APPROVED|PAID -> REVERSED`.
- Clears `activePayrollKey`.
- Writes `reversedByUserId`, `reversedAt`, and `reverseReason`.
- Creates a payroll posting reversal ledger entry in the same transaction so ledger totals reflect the reversal.

Reverse request body:

```json
{
  "reason": "Payment returned by bank"
}
```

## Compatibility Notes

- Existing payroll generation remains queued through BullMQ.
- Existing active payroll key/version safeguards remain unchanged.
- Existing cancellation and recalculation flows remain available.
- Existing ledger posting and reversal helpers are reused.
- Existing Admin/Super Admin payroll access is preserved and now supplemented with action permissions.
- Scheduler/cron-generated payrolls can still run without a human actor.

## Verification

Commands run:

```bash
npx prisma validate
npm run build
```

Result:

- Prisma schema validation passed.
- Backend build passed.

## Next Stage

Stage 7 should improve salary, advance, and ledger traceability:

- Write salary history actor fields.
- Write advance/manual deduction actor fields.
- Add advance approval transitions if desired.
- Add guarded manual ledger adjustment APIs.
- Harden ledger idempotency for payroll-generated entries.

