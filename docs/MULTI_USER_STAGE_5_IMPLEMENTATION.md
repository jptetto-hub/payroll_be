# Multi-User Upgrade Stage 5 Implementation

Stage 5 improves attendance multi-user safety while preserving existing Admin and Super Admin attendance workflows.

## What Changed

- Attendance create and bulk create now write:
  - `createdByUserId`
  - `updatedByUserId`
  - `approvedByUserId`
  - `approvedAt`
- Attendance update and bulk update now write `updatedByUserId`.
- Attendance update and bulk update increment `version`.
- If a client sends `version`, updates use optimistic conflict detection.
- Stale update conflicts return HTTP `409 Conflict` with:

```text
This attendance record was updated by another user. Please refresh and try again.
```

- Duplicate attendance race conflicts now return HTTP `409 Conflict`.
- Attendance list APIs now expose workflow, version, and actor fields.
- Workflow lock now blocks edit/delete/bulk update/bulk delete until reopened.

## New Attendance Workflow APIs

All endpoints preserve existing auth, role, module, and action-permission checks.

- `POST /api/attendance/:id/approve`
- `POST /api/attendance/:id/reject`
- `POST /api/attendance/:id/lock`
- `POST /api/attendance/:id/reopen`

Request body:

```json
{
  "version": 3,
  "reason": "Reviewed and approved"
}
```

`version` is optional for backward compatibility. When supplied, stale writes return `409`.

## Compatibility Notes

- Existing `Attendance.status` values are preserved: `PRESENT`, `ABSENT`, `HALF_DAY`.
- New workflow state is stored separately in `workflowStatus`.
- Existing payroll lock checks still run.
- Existing unique attendance constraint remains the source of truth for employee/date uniqueness.
- Existing Admin and Super Admin attendance routes remain available.
- Existing clients can continue updating attendance without sending `version`, though new clients should send it for conflict detection.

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

Stage 6 should improve payroll multi-user safety:

- Write generated/approved/paid/cancelled/reversed actor fields.
- Harden advance settlement with expected-balance checks.
- Add payroll approval/payment/reversal routes if required.
- Ensure ledger and payslip generation remain idempotent under concurrent jobs.

