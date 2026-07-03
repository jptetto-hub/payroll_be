# Multi-User Upgrade Stage 7 Implementation

Stage 7 improves salary, advance, manual deduction, and ledger traceability while preserving the existing salary, advance, payroll deduction, and ledger calculation behavior.

## Salary History

- Salary history create now writes:
  - `createdByUserId`
  - `updatedByUserId`
  - `approvedByUserId`
  - `approvedAt`
- Salary history update now writes `updatedByUserId`.
- Salary history write routes now enforce action permissions:
  - `salary.create`
  - `salary.edit`
  - `salary.delete`

Existing salary effective-date validation and payroll lock checks are preserved.

## Advances

- Advance create now writes:
  - `createdByUserId`
  - `updatedByUserId`
  - `approvedByUserId`
  - `approvedAt`
  - `approvalStatus`
- Advance update now writes `updatedByUserId`.
- Manual advance deduction upsert now writes:
  - `createdByUserId`
  - `updatedByUserId`
  - `approvedByUserId`
  - `approvedAt`
  - `approvalStatus`
- Advance list responses now include approval and actor fields.

## New Advance Workflow APIs

- `POST /api/advances/:id/approve`
- `POST /api/advances/:id/reject`

Reject request body:

```json
{
  "reason": "Duplicate advance request"
}
```

Rejected payroll-locked advances are blocked.

## Ledger

Added manual ledger adjustment support:

- `POST /api/ledger/adjustments`

Required permission:

- `ledger.adjust`

Request example:

```json
{
  "employeeId": "employee-uuid",
  "debit": 0,
  "credit": 500,
  "date": "2026-07-03",
  "reason": "Manual correction approved by accounts"
}
```

Manual ledger adjustments write:

- `createdByUserId`
- `approvedByUserId`
- `approvedAt`
- `adjustmentReason`
- `isSystemGenerated = false`

Payroll-generated ledger entries remain handled by existing payroll ledger helpers.

## Compatibility Notes

- Existing salary history behavior is preserved.
- Existing advance deduction cycle validation is preserved.
- Existing manual deduction logic is preserved.
- Existing employee self-service advance reads are preserved.
- Existing ledger read APIs are preserved.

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

Stage 8 should add frontend role and permission UI:

- Extend frontend role constants.
- Add action-permission API support.
- Add User Management pages.
- Add Roles and Permissions pages.
- Hide/disable restricted actions using backend-provided permissions.

