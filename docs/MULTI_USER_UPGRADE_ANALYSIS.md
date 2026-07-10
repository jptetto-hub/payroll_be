# Multi-User And Multi-Employee Upgrade Analysis

This is the verified checkpoint for the requested multi-user and multi-employee upgrade. It is based on the current backend and frontend files in this workspace, not on assumed modules from the request.

## Current Architecture Summary

The backend is an Express + TypeScript API with Prisma/PostgreSQL, Redis-backed sessions, JWT auth, Zod validation, BullMQ workers for payroll/payslip flows, audit logging, route/controller/service/repository module boundaries, read/write Prisma clients, cache helpers, scheduler and maintenance modules.

The frontend is a Vite React + TypeScript app using React Router, React Query, Material UI, Axios, route guards, lazy feature routes, an auth provider, a permissions provider, and feature-level API clients.

This application is already partially upgraded. It is not a simple single-user system. `AppUser`, `RoleDefinition`, `Permission`, role assignments, action permissions, user pages, role pages, actor fields, attendance workflow status, payroll actor/status fields, audit logs, scheduler, backups, queues, and self-service pages already exist.

## Verified Feature And Gap Table

| Existing feature/module | Actual file paths | Current implementation status | Gap against requirement | Proposed change |
| --- | --- | --- | --- | --- |
| Auth sessions and JWT | `backend/src/modules/auth/*`, `backend/src/middlewares/auth.middleware.ts`, `frontend/src/features/auth/*` | JWT + Redis sessions; token includes legacy employee identity and app-user compatibility fields. | Permissions are still mixed with legacy role checks. `req.user.id` remains legacy-sensitive. | Keep compatibility; standardize actor helpers around `appUserId` and `employeeId`; migrate route guards gradually. |
| App users | `backend/src/modules/users/*`, `frontend/src/features/users/*`, `backend/prisma/schema.prisma` | `AppUser` model and user routes/pages exist. | Needs fuller password reset, activation audit, employee linking UX validation, and tests. | Harden user management APIs and route permissions before broader role rollout. |
| Roles and action permissions | `backend/src/modules/roles/*`, `backend/src/modules/permissions/permission.service.ts`, `backend/src/middlewares/action-permission.middleware.ts`, `frontend/src/features/roles/*` | Action-permission service and role permission UI exist. Super Admin bypass exists. | Backend routes still also hardcode `allowRoles(Role.ADMIN, Role.SUPER_ADMIN)` in many places, blocking new business roles. | Replace hardcoded role gates with action permissions plus ownership helpers, module by module. |
| Legacy module permissions | `backend/src/modules/settings/role-permissions.ts`, `frontend/src/config/permissions.ts`, `frontend/src/features/settings/*` | Configurable module permissions still exist for `ADMIN` and `USER`. | Does not represent HR Manager, Attendance Manager, Payroll Manager, Accountant, Management Viewer. | Keep as compatibility layer; derive module access from action permissions for all new roles. |
| Protected frontend routes | `frontend/src/app/router.tsx`, `frontend/src/components/common/ProtectedRoute.tsx`, `frontend/src/components/common/RoleGuard.tsx` | Protected routes, `403` page, sidebar permission behavior exist. | Route guards still use legacy role arrays plus optional action permission. | Move route metadata to action-permission first checks and keep roles only as fallback. |
| Employees | `backend/src/modules/employees/*`, `frontend/src/features/employees/*` | Employee CRUD/list/options exist. | No verified bulk activate/deactivate/department/designation/status APIs or bulk UI. | Add employee selection contracts and bulk employee endpoints with standard batch response. |
| Attendance backend | `backend/src/modules/attendance/*`, `backend/prisma/schema.prisma` | Unique employee/date, bulk create, bulk update, bulk delete, single approve/reject/lock/reopen, workflow status, version, actor fields, payroll lock checks exist. | No bulk submit/approve/reject/lock/reopen/export endpoints using the standard batch response. Existing bulk create response is custom. Role gates block non-Admin attendance roles. | Add batch decision endpoints and normalize responses while preserving existing `/bulk` compatibility. |
| Attendance frontend | `frontend/src/features/attendance/ManageAttendancePage.tsx`, `AttendanceCalendarGrid.tsx`, `AttendanceApprovalsPage.tsx` | Strong single-employee calendar/range bulk-by-date workflow; attendance request bulk approval UI exists. | Requirement asks for multi-employee selection and grid where employees are rows. Current manage page is centered on one employee or all-list behavior, not selected employee sets. | Add `EmployeeMultiSelect`, multi-employee attendance grid, selected-count toolbar, and batch result dialog. |
| Salary history backend | `backend/src/modules/salary-history/*`, `backend/prisma/schema.prisma` | Salary history, actor fields, approval timestamp, same-date conflict checks, payroll lock references exist. | No bulk salary revision endpoint with per-employee results. Read APIs remain mostly one employee at a time. | Add multi-employee salary summary and bulk revision endpoint. |
| Salary history frontend | `frontend/src/features/salary-history/*` | Single employee salary history and revision UI exists. | No multi-employee salary table, old/new comparison grid, or row-level validation results. | Add multi-select salary view and bulk revision dialog. |
| Advances and deductions backend | `backend/src/modules/advances/*`, `backend/prisma/schema.prisma` | Advances and manual deduction model exist with payroll locking and settlement fields. | No confirmed bulk create/update/approve APIs with standard result summary. Approval workflow is not complete for all requested deduction flows. | Add batch advance/deduction create/update/approve endpoints and settlement-safe conflict checks. |
| Advances frontend | `frontend/src/features/advances/*` | Single employee/cycle advance management exists. | No multi-employee advance/deduction creation grid. | Add selected-employee amount grid, balance display, and result summary dialog. |
| Payroll backend | `backend/src/modules/payroll/*`, `backend/src/jobs/*`, `backend/src/services/*`, `backend/prisma/schema.prisma` | Single payroll generation, duplicate prevention by active key/version, locking, ledger creation, payslip queue, approve, mark paid, reverse, recalculate, cancel exist. Actor fields exist. | No bulk preview/generate/approve/mark-paid/reverse APIs with employee-level result summary. Route gates still require Admin/Super Admin. Need stronger idempotency checks for related ledger/settlement rows where possible. | Add batch payroll preview and batch operation endpoints that call safe service functions inside per-employee transactions or queue jobs. |
| Payroll frontend | `frontend/src/features/payroll/*` | Payroll page/table/detail drawer/generation result dialog exist. | No multi-employee payroll preview table or selected-employee eligible set workflow. | Add filter-driven employee selection, bulk preview table, exclusion controls, and progress/result UI. |
| Payslips backend | `backend/src/modules/payslips/*`, `backend/src/jobs/payslip.*` | Payslip generation/download/list and queue support exist. Unique constraints exist. | No verified bulk download ZIP endpoint or batch result contract. | Add bulk generate/download capability only where storage/PDF architecture supports it safely. |
| Payslips frontend | `frontend/src/features/payslips/*` | Payslip list/detail/download pages exist. | No multi-select payslip operations. | Add payroll/employee multi-select and bulk result dialog. |
| Ledger backend | `backend/src/modules/ledger/*`, `backend/prisma/schema.prisma` | Ledger entries, payroll references, and reporting support exist. | Multi-employee combined views and manual adjustment permission model need verification/hardening. | Add employeeIds filters, combined totals, export, and guarded manual adjustment endpoint if business rules allow. |
| Ledger frontend | `frontend/src/features/ledger/*` | Single employee/cycle ledger view exists. | No combined multi-employee ledger view with employee-wise totals. | Add multi-employee ledger grid and combined export. |
| Reports backend | `backend/src/modules/reports/*` | Reports support CSV/Excel exports and filters including actor IDs in repository/service code. | Frontend-facing multi-employee filters are not consistently exposed across all requested report types; PDF export is not verified. | Extend query schemas/API clients for `employeeIds`, department/status/actor filters, and permission-gated exports. |
| Reports frontend | `frontend/src/features/reports/*` | Attendance, salary, advance, all-in-one report pages exist with single employee/all style filters. | No reusable employee multi-select or all-filtered selection contract. | Add shared multi-select report filters and standard export controls. |
| Audit logs | `backend/src/modules/audit-logs/*`, `frontend/src/features/audit/*`, `backend/prisma/schema.prisma` | Audit module exists; `AuditLog` has app-user relation and rich request metadata. | Bulk operation audit payloads are inconsistent across modules. | Create common batch audit payload shape and use it for all new endpoints. |
| Scheduler/queues/backups | `backend/src/modules/scheduler/*`, `backend/src/jobs/*`, `backend/src/modules/maintenance/*`, `frontend/src/features/scheduler/*`, `frontend/src/features/backups/*` | Existing scheduler, worker heartbeat, payroll jobs, backup/maintenance pages exist. | Access still tied mostly to Super Admin/module permissions, not action-level scheduler/backup permissions. | Gate with `scheduler.manage` and `backup.manage` action permissions. |

## Existing Authentication And Authorization Flow

- Login remains compatible with existing employee-based credentials while resolving `AppUser` when available.
- `authMiddleware` reads the session token, validates Redis session state, and sets `req.user.id`, `req.user.employeeId`, `req.user.appUserId`, phone, email, and role.
- `PermissionService` resolves action permissions from assigned roles and user overrides. Super Admin receives all permission keys.
- `requireActionPermission` exists and is already used on several routes.
- `allowRoles` still appears on many routes and currently prevents the requested new role types from functioning even when they have action permissions.
- Frontend route guards use `RoleGuard` with legacy role arrays and sometimes an action permission.

## Existing Duplicate Prevention And Locking

- Attendance uses `@@unique([employeeId, date])` plus service pre-checks and payroll-lock checks.
- Attendance has `workflowStatus`, `version`, actor fields, approval/rejection fields, lock fields, and payroll lock references.
- Payroll uses active payroll keys, versioning, transaction logic, status fields, cancellation/reversal/recalculation fields, and unique constraints.
- Payslips are unique by payroll and employee/pay period/version.
- Manual deductions and carry-forward rows have payroll-period uniqueness/idempotency-oriented constraints.
- Salary history has effective-date checks and payroll lock references.

## Current Batch API Reality

Existing batch or bulk behavior:

- Attendance bulk create: `POST /api/attendance/bulk`
- Attendance bulk update: `PATCH /api/attendance/bulk/update`
- Attendance bulk delete: `DELETE /api/attendance/bulk/delete`
- Attendance request approve/reject-many behavior exists in attendance request service/repository and frontend approval page.
- Reports can export CSV/Excel for existing report endpoints.

Missing or incomplete against the requested standard:

- Standard `{ success, summary, results }` response is not used consistently.
- Attendance lacks bulk submit/approve/reject/lock/reopen/export endpoints.
- Payroll lacks bulk preview/generate/approve/mark-paid/payslip/export/cancel/reverse endpoints.
- Salary history lacks bulk revision and multi-employee current salary summary endpoints.
- Advances/deductions lack full batch create/update/approve endpoints.
- Employees lack bulk status/department/designation APIs.
- Ledger lacks confirmed multi-employee combined endpoint and bulk export endpoint.

## Database Migration Plan

The foundational migration has already happened in this codebase: `AppUser`, `RoleDefinition`, `Permission`, role/user permission assignments, attendance workflow/actor/version fields, salary actor fields, payroll actor fields, audit app-user fields, and performance indexes are already present.

Next additive migrations should be small and module-specific:

1. Add any missing actor fields discovered while implementing each batch module.
2. Add idempotency keys for generated ledger/settlement rows where existing uniqueness is insufficient.
3. Add optional batch-operation tracking table only if progress must survive refresh/retry outside existing BullMQ job records.
4. Add indexes for multi-employee filters such as `(department, status)`, `(employeeId, periodStart, periodEnd, status)`, and report actor filters where query plans require them.

Do not remove `Employee.password`, `Employee.role`, legacy auth fields, or historical audit relations in the next stage.

## API Compatibility Plan

- Preserve all existing endpoints and response shapes.
- Add new `/bulk/*` or `/batch/*` endpoints rather than changing current routes in-place.
- For existing attendance bulk endpoints, optionally add a normalized `summary/results` wrapper while retaining current fields for frontend compatibility.
- Keep `id` in JWT/session behavior compatible with employee-owned self-service pages until frontend ownership has fully moved to explicit `employeeId`.
- Map old module permissions to action permissions until route guards are fully migrated.

## Exact Backend Files Expected To Change Next

- `backend/src/middlewares/rbac.middleware.ts`
- `backend/src/middlewares/action-permission.middleware.ts`
- `backend/src/shared/utils/employee-scope.util.ts`
- `backend/src/modules/employees/*`
- `backend/src/modules/attendance/*`
- `backend/src/modules/salary-history/*`
- `backend/src/modules/advances/*`
- `backend/src/modules/payroll/*`
- `backend/src/modules/payslips/*`
- `backend/src/modules/ledger/*`
- `backend/src/modules/reports/*`
- `backend/src/modules/audit-logs/*`
- `backend/src/modules/settings/role-permissions.ts`
- `backend/prisma/schema.prisma` only for additive indexes/fields that implementation proves necessary
- new focused tests/scripts under `backend/tests/*` or `backend/scripts/*`

## Exact Frontend Files Expected To Change Next

- `frontend/src/config/permissions.ts`
- `frontend/src/config/queryKeys.ts`
- `frontend/src/config/routes.ts`
- `frontend/src/components/common/RoleGuard.tsx`
- `frontend/src/components/layout/Sidebar.tsx`
- `frontend/src/features/attendance/*`
- `frontend/src/features/employees/*`
- `frontend/src/features/salary-history/*`
- `frontend/src/features/advances/*`
- `frontend/src/features/payroll/*`
- `frontend/src/features/payslips/*`
- `frontend/src/features/ledger/*`
- `frontend/src/features/reports/*`
- new reusable components for employee selection, bulk toolbars, batch confirm/progress/result dialogs, and batch validation summaries

## Stage-By-Stage Implementation Plan

### Stage 1: Permission Gate Cleanup

Replace hardcoded Admin/Super Admin gates for non-sensitive flows with action permissions plus self-service ownership checks. Keep Super Admin compatibility and preserve existing module permissions.

### Stage 2: Shared Batch Contracts

Add shared backend batch result types and frontend dialog/summary components:

```json
{
  "success": true,
  "summary": {
    "totalSelected": 25,
    "processed": 20,
    "skipped": 3,
    "failed": 2
  },
  "results": []
}
```

### Stage 3: Employee Selection Foundation

Add `EmployeeMultiSelect`, select-all-filtered contracts, and employee search/filter APIs that support code, name, department, designation, and status.

### Stage 4: Attendance Multi-Employee Operations

Implement multi-employee attendance grid and backend endpoints for batch create/update/submit/approve/reject/lock/reopen/export with optimistic conflict handling and payroll-lock skips.

### Stage 5: Salary And Advance Batch Operations

Implement multi-employee salary summary, salary revision batch API/UI, and advance/deduction batch create/update/approve flows.

### Stage 6: Payroll/Payslip Batch Operations

Implement bulk payroll preview, generation, approval, mark-paid, payslip generation, export, and carefully restricted cancel/reverse flows. Use queues for large batches and return progress/results.

### Stage 7: Ledger And Reports

Implement combined multi-employee ledger views, employee-wise totals, drill-down metadata, bulk exports, and multi-employee report filters.

### Stage 8: Tests And Release Gate

Add tests for concurrent admins, legacy Super Admin/Admin access, permission-denied roles, employee self-service isolation, duplicate attendance/payroll prevention, partial batch failures, `403` UI, and `409` conflict refresh behavior.

## Immediate Next Recommended Implementation Slice

Start with attendance because it has the strongest existing foundation:

1. Add a shared batch result helper.
2. Add attendance batch decision endpoints for approve/reject/lock/reopen.
3. Normalize duplicate/stale errors to employee-level results.
4. Add `EmployeeMultiSelect` and `MultiEmployeeAttendanceGrid`.
5. Keep the current single-employee calendar when exactly one employee is selected.

This preserves current working behavior while delivering the first visible multi-employee workflow.

## Stage 1 Implementation Progress

Implemented backend batch-decision foundation for attendance:

- `POST /api/attendance/bulk/approve`
- `POST /api/attendance/bulk/reject`
- `POST /api/attendance/bulk/lock`
- `POST /api/attendance/bulk/reopen`

Each endpoint accepts:

```json
{
  "records": [
    {
      "attendanceId": "attendance-id",
      "version": 1
    }
  ],
  "reason": "Optional reason"
}
```

Each endpoint returns the standard batch shape:

```json
{
  "success": true,
  "message": "Bulk attendance approve processed",
  "summary": {
    "totalSelected": 1,
    "processed": 1,
    "skipped": 0,
    "failed": 0
  },
  "results": [
    {
      "attendanceId": "attendance-id",
      "employeeId": "employee-id",
      "employeeCode": "EMP001",
      "employeeName": "Employee Name",
      "status": "SUCCESS",
      "message": "Attendance approved successfully"
    }
  ]
}
```

Frontend API/types were added for the same batch decision contract. The visible multi-employee attendance grid is still pending.

## Stage 2 Implementation Progress

Implemented the employee-selection foundation for multi-employee attendance:

- Extended `/api/employees/options` to support `department`, `designation`, `status`, and search across employee code, name, phone, department, and designation.
- Added `department` and `designation` to employee option responses.
- Added attendance list support for `employeeIds` so selected employee attendance can be fetched in one request.
- Added reusable frontend `EmployeeMultiSelect`.
- Updated Manage Attendance to support selecting one or many employees.
- Preserved the existing single-employee calendar/table workflow when exactly one employee is selected.
- Added a multi-employee attendance view where employees are rows and dates are columns for ranges up to 31 days.
- Added a multi-employee summary view for longer date ranges.

Pending next:

- Bulk edit grid for selected employees.
- Bulk create/update save flow across selected employees.

## Stage 3 Implementation Progress

Implemented multi-employee attendance batch decision UI:

- Added selectable existing attendance records in the multi-employee attendance grid.
- Added row-level selection for all visible records belonging to one employee.
- Added Select Visible/Clear Visible support for all currently displayed records.
- Added permission-aware toolbar actions for:
  - Approve
  - Reject
  - Lock
  - Reopen
- Wired toolbar actions to:
  - `POST /api/attendance/bulk/approve`
  - `POST /api/attendance/bulk/reject`
  - `POST /api/attendance/bulk/lock`
  - `POST /api/attendance/bulk/reopen`
- Added confirmation dialogs for approve/lock.
- Added reason dialogs for reject/reopen.
- Refreshes attendance data after successful batch decisions.

Pending next:

- Multi-employee bulk edit grid with per-employee/date editable values.
- Bulk create/update save flow for selected employees and dates.
- Batch result detail dialog instead of snackbar-only summaries.

## Stage 4 Implementation Progress

Implemented first-pass multi-employee attendance bulk create/edit grid:

- Added per-employee/date status editing in the multi-employee attendance grid.
- Added common-value toolbar actions:
  - All Present
  - All Absent
  - All Half Day
- Added draft change counts with Present/Half Day/Absent breakdown.
- Added Save Changes for multi-employee drafts.
- New records use existing `POST /api/attendance/bulk`.
- Existing records use existing `PATCH /api/attendance/bulk/update` with optimistic `version`.
- Existing-record updates require an update reason before submit.
- Payroll-locked, future, and Sunday cells are disabled/skipped in the bulk status editor.
- Existing single-employee calendar/table flow remains unchanged.

Current limitation:

- Multi-employee bulk edit is status-only. OT/check-in/check-out/late-minute editing remains in the existing single-employee flow and needs a separate row-detail or expanded grid design before enabling safely.

Pending next:

- Multi-employee OT/check-in/check-out editing UX.
- Backend normalized batch result response for create/update, matching the decision endpoints.

## Stage 5 Implementation Progress

Implemented batch result detail UI:

- Added reusable frontend `BatchOperationResultDialog`.
- Multi-employee attendance approve/reject/lock/reopen now shows:
  - total selected
  - processed count
  - skipped count
  - failed count
  - per-record status/message rows from the backend batch response
- Bulk attendance create now shows a best-effort result dialog using existing response fields:
  - created records as success rows
  - conflict strings as skipped rows
- Bulk attendance update now shows a best-effort result dialog for updated records.

Current limitation:

- Create/update result dialogs are synthesized from current API responses. Backend create/update should still be normalized to the standard `{ success, summary, results }` batch response so failed/skipped rows can be shown with exact employee-level reasons.

Pending next:

- Multi-employee OT/check-in/check-out editing UX.

## Stage 6 Implementation Progress

Normalized attendance bulk create/update backend responses:

- `POST /api/attendance/bulk` now returns standard batch metadata:
  - top-level `summary`
  - top-level `results`
  - compatibility `data` with existing `createdCount`, `skippedCount`, `records`, `conflictMessage`, and `conflicts`
- `PATCH /api/attendance/bulk/update` now returns:
  - top-level `summary`
  - top-level `results`
  - compatibility `data` containing updated attendance records
- Bulk update stale-version conflicts now return per-record failed results instead of failing the whole batch after partial updates.
- Frontend bulk create/update result dialogs now consume real backend `summary/results` where available.

Pending next:

- Multi-employee OT/check-in/check-out editing UX.

## Stage 7 Implementation Progress

Hardened attendance bulk create/update partial-failure handling:

- Bulk create now returns per-record failed/skipped results for:
  - missing employees
  - inactive employees
  - unauthorized employee role access
  - future dates
  - dates before joining date
  - payroll-locked dates
  - invalid Sunday non-OT records
  - concurrent duplicate attendance creation
- Bulk update now returns per-record failed/skipped results for:
  - missing attendance records
  - unauthorized employee role access
  - workflow-locked records
  - future dates
  - dates before joining date
  - payroll-locked records
  - invalid Sunday non-OT updates
  - stale optimistic `version` conflicts
- Valid records still process in the same request when other records fail or are skipped.
- Request-level failure is retained for malformed payload problems such as duplicate IDs in the same update request.

Pending next:

- Multi-employee OT/check-in/check-out editing UX.

## Stage 8 Implementation Progress

Implemented multi-employee attendance OT/time editing UX:

- Added per-employee/date `Adjust` action in the multi-employee date grid.
- Added a multi-employee attendance adjustment dialog with:
  - one or more OT ranges
  - automatic OT hour preview
  - rest-day/Sunday OT support
  - work-hour overlap validation
  - overlapping OT range validation
  - payroll-locked and future-date protection
- Added `TIME DRAFT` chips and toolbar time-draft counts.
- Save Changes now submits the union of status drafts and time drafts.
- New multi-employee time drafts use `POST /api/attendance/bulk`.
- Existing multi-employee time drafts use `PATCH /api/attendance/bulk/update` with optimistic `version`.
- Existing-record time updates still require a correction reason before submit.
- Clear Drafts now clears both status and time drafts.
- Existing single-employee calendar/table attendance flow remains unchanged.

Attendance implementation checkpoint:

- Multi-employee selection, grid display, status edits, OT/time edits, approve/reject/lock/reopen, normalized batch results, and backend partial-failure handling are now implemented.

Pending next:

- Salary history multi-employee summary and bulk revision API/UI.
- Advance/deduction multi-employee batch create/update/approval flows.

## Stage 9 Implementation Progress

Implemented salary history multi-employee bulk revision foundation:

- Added backend current salary summary endpoint:
  - `GET /api/salary-history/bulk/current?employeeIds=...`
- Added backend bulk salary revision endpoint:
  - `POST /api/salary-history/bulk`
- Bulk salary revisions return the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-employee `results`
- Bulk revision processing reuses existing single-record salary-history rules for:
  - employee existence
  - active employee requirement
  - valid effective date
  - joining-date protection
  - payroll-lock protection
  - duplicate effective-date protection
- Duplicate employee/effective-date rows inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for bulk salary revisions.
- Added frontend salary-history API/types for current salary summary and bulk revision.
- Added a multi-employee salary revision panel to Salary History:
  - employee multi-select
  - shared effective date
  - current salary review table
  - per-employee new salary draft inputs
  - quick +5% and +10% draft helpers
  - shared batch result dialog
- Existing single-employee salary timeline, add, edit, delete, and resolve flows remain unchanged.

Pending next:

- Advance/deduction multi-employee batch create/update/approval flows.
- Payroll/payslip bulk preview and generation flows.

## Stage 10 Implementation Progress

Implemented multi-employee advance batch creation foundation:

- Added backend bulk advance creation endpoint:
  - `POST /api/advances/bulk`
- Bulk advance creation returns the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-employee `results`
- Bulk advance creation reuses the existing single-record advance rules for:
  - employee existence
  - active employee requirement
  - Admin access limited to USER employees
  - no future advance dates
  - joining-date protection
  - auto/manual deduction mode handling
  - deduction cycle validation
  - payroll-lock protection for deduction cycles
  - salary-history availability for the relevant cycle
  - advance ledger entry creation
- Duplicate employee/date/deduction-cycle rows inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for bulk advance creation.
- Added frontend advance API/types for bulk creation.
- Added a multi-employee advance entry panel to Advances:
  - employee multi-select
  - shared advance date
  - shared deduction cycle date for auto-deduction employees
  - per-employee advance amount draft inputs
  - per-employee optional notes
  - quick Rs. 1,000 and Rs. 5,000 draft helpers
  - shared batch result dialog
- Existing single-employee advance create/edit/delete, cycle view, manual deduction, and history flows remain unchanged.

Pending next:

- Multi-employee manual deduction batch create/update flows.
- Advance approve/reject batch endpoints and UI.
- Payroll/payslip bulk preview and generation flows.

## Stage 11 Implementation Progress

Implemented multi-employee manual deduction batch upsert:

- Added backend bulk manual deduction endpoint:
  - `PUT /api/advances/manual-deductions/bulk`
- Bulk manual deductions return the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-employee `results`
- Bulk manual deduction processing reuses the existing single-record manual deduction rules for:
  - employee existence
  - Admin access limited to USER employees
  - employee must be in manual advance deduction mode
  - valid employee payroll-period shape
  - joining-date protection
  - salary-history availability for the cycle
  - generated-payroll lock protection
  - pending advance balance cap
  - payable salary cap
- Duplicate employee/period rows inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for bulk manual deductions.
- Added frontend API/types for bulk manual deduction upsert.
- Added a multi-employee manual deduction panel to Advances:
  - employee multi-select
  - shared period start/end
  - manual-mode employee filtering
  - per-employee deduction amount draft inputs
  - per-employee optional notes
  - quick Rs. 1,000 and Rs. 5,000 draft helpers
  - shared batch result dialog
- Existing single-employee manual deduction card remains unchanged.

Pending next:

- Advance approve/reject batch endpoints and UI.
- Payroll/payslip bulk preview and generation flows.

## Stage 12 Implementation Progress

Implemented advance approve/reject batch decisions:

- Added backend batch advance decision endpoints:
  - `POST /api/advances/bulk/approve`
  - `POST /api/advances/bulk/reject`
- Batch advance decisions return the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-advance `results`
- Batch processing reuses the existing single-record advance decision rules for:
  - advance existence
  - Admin access limited to USER employees
  - reject reason requirement
  - payroll-lock rejection protection
  - approval/rejection actor timestamps
- Duplicate advance IDs inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for bulk approve/reject.
- Added frontend advance API/types for bulk decisions.
- Added selectable rows to the Advances table.
- Added selected-record toolbar actions:
  - Select Visible / Clear Visible
  - Approve
  - Reject
- Added approve confirmation and reject reason dialogs.
- Batch decision results use the shared batch result dialog.
- Advance approval status is now visible in the Advances table.

Pending next:

- Payroll/payslip bulk preview and generation flows.

## Stage 13 Implementation Progress

Implemented payroll bulk generation queue foundation:

- Added backend bulk payroll generation endpoint:
  - `POST /api/payroll/bulk/generate`
- Bulk payroll generation returns the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-employee `results`
- Bulk generation queues one existing single-payroll background job per valid employee/period row.
- Bulk generation preserves existing pre-checks for:
  - active queued single payroll run reuse/skip
  - existing active payroll duplicate skip
  - sensitive action rate limiting
  - `payroll.generate` permission
- Duplicate employee/period rows inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging using the existing `PAYROLL_GENERATE` audit action.
- Added frontend payroll API/types for bulk generation.
- Added a Payroll page bulk generation panel:
  - employee multi-select
  - shared period start/end
  - completed-period validation
  - joining-date validation from employee options
  - queue button
  - shared batch result dialog
- Successfully queued rows are registered in the existing payroll generation activity tracker.
- Existing single-employee payroll generation dialog remains unchanged.

Pending next:

- Payslip bulk retry/download flows where storage/PDF architecture supports it safely.

## Stage 14 Implementation Progress

Implemented payroll batch approve and mark-paid flows:

- Added backend payroll batch decision endpoints:
  - `POST /api/payroll/bulk/approve`
  - `POST /api/payroll/bulk/mark-paid`
- Batch payroll decisions return the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-payroll `results`
- Batch processing reuses the existing single-record payroll service rules for:
  - payroll existence
  - Admin/Super Admin authorization
  - only `GENERATED` payroll can be approved
  - only `GENERATED` or `APPROVED` payroll can be marked paid
  - approval/payment actor timestamps and cache invalidation
- Duplicate payroll IDs inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for payroll approval and payment operations.
- Added frontend payroll API/types for batch decisions.
- Added selectable rows to the Payroll table.
- Added selected-record toolbar actions:
  - Select Visible / Clear Visible
  - Approve
  - Mark Paid
- Added approval/payment confirmation dialogs.
- Batch decision results use the shared batch result dialog.
- Frontend payroll status typing/filtering now includes existing backend states such as `APPROVED`.

Pending next:

- Payslip bulk retry/download flows where storage/PDF architecture supports it safely.

## Stage 15 Implementation Progress

Implemented safe payslip bulk retry generation:

- Added backend bulk payslip retry endpoint:
  - `POST /api/payslips/bulk/retry`
- Bulk payslip retry returns the standard batch shape:
  - `summary.totalSelected`
  - `summary.processed`
  - `summary.skipped`
  - `summary.failed`
  - per-payslip `results`
- Batch retry reuses the existing payslip generation queue:
  - one BullMQ `generate-payslip` job per eligible failed payslip
  - queued payslips are marked `PENDING`
  - read/payroll/dashboard caches are invalidated
- Tightened retry safety:
  - retry is guarded by `payslip.generate`
  - single and bulk retry use sensitive action rate limiting
  - Admin access is restricted from non-USER employee payslips
  - only `FAILED` payslips can be retried
- Duplicate payslip IDs inside the same request are skipped without blocking the rest of the batch.
- Added batch audit logging for payslip retry operations.
- Added frontend payslip API/types for bulk retry.
- Added selectable rows to the Payslips table.
- Added selected-record toolbar actions:
  - Select Failed
  - Clear Visible
  - Retry
- Added retry confirmation dialog and shared batch result dialog.

Bulk download remains deferred:

- Current payslip download/print behavior is frontend-rendered from payslip detail data.
- There is no verified backend PDF file storage or ZIP assembly path in the current architecture.
- A safe bulk download stage should first add backend PDF persistence or a server-side renderer, then expose permission-gated ZIP download.

Pending next:

- Multi-employee report/export filters and ledger combined views.

## Stage 16 Implementation Progress

Implemented multi-employee ledger combined view foundation:

- Extended the backend ledger list endpoint to accept `employeeIds` in addition to the existing `employeeId` filter:
  - `GET /api/ledger?employeeIds=id1,id2`
- Multi-employee ledger filtering preserves existing access rules:
  - USER can only access their own ledger
  - ADMIN remains scoped to USER employees
  - SUPER_ADMIN can access selected employees across roles
- Existing single-employee `employeeId` behavior remains compatible.
- Combined ledger active statement summary now works for selected employee sets when `includeSummary=true`.
- Ledger entry listing, cursor pagination, type filtering, date filtering, and enrichment are reused for the multi-employee result set.
- Updated frontend ledger API types for `employeeIds`.
- Added multi-employee selector to the Ledger page default posting view.
- Kept Cycle Ledger as a single-employee workflow because payroll cycle choices depend on one employee salary type.
- Default posting ledger now requests combined active statement totals for the selected employee set.

Pending next:

- Multi-employee report filters and export support across salary, attendance, advance, and all-in-one reports.

## Stage 17 Implementation Progress

Implemented multi-employee report filters and exports for the main report flows:

- Extended backend report query normalization to accept `employeeIds` in addition to the existing `employeeId` filter.
- Multi-employee report filtering preserves existing access rules:
  - USER can only access their own report data
  - ADMIN remains scoped to USER employees
  - SUPER_ADMIN can access selected employees across roles
- Existing single-employee `employeeId` report behavior remains compatible.
- Multi-employee filtering now applies to the shared report service paths for:
  - salary reports
  - attendance reports
  - advance reports
  - all-in-one reports
- CSV and Excel export paths reuse the same normalized filter, so exports match the selected employee set.
- Updated frontend report API types for `employeeIds`.
- Updated the shared report filter card to support `EmployeeMultiSelect`.
- Added multi-employee selectors to:
  - Salary Reports
  - Attendance Reports
  - Advance Reports
  - All-In-One Reports
- Kept auxiliary raw summary widgets compatible by omitting literal `all`/multi-selection from single-employee-only summary endpoints until those raw SQL endpoints are extended.

## Stage 18 Implementation Progress

Extended raw report summary endpoints/widgets to accept multi-employee filters:

- Added `employeeIds` support to raw backend summary queries for:
  - payroll summary
  - employee payroll summary
  - ledger summary
  - attendance summary
  - advance outstanding summary
- Raw summary endpoints now apply Admin scoping to USER employees, matching the rest of the report access model.
- Existing single-employee `employeeId` behavior remains compatible.
- Literal `employeeId=all` is ignored safely by raw summary endpoints instead of being treated as an employee ID.
- Updated frontend summary API typing for advance outstanding to allow `employeeIds`.
- Salary summary cards now use the selected report employee set.
- Attendance summary cards now use the selected report employee set.
- Advance outstanding summary cards now use the selected report employee set.

Pending next:

- Continue remaining role-gate cleanup for action-permission-first access.

## Stage 19 Implementation Progress

Started action-permission-first role-gate cleanup with Reports:

- Removed hard `ADMIN` / `SUPER_ADMIN` route gates from backend report routes.
- Report backend routes now rely on:
  - authenticated session
  - legacy module compatibility permission through `REPORTS`
  - per-route action permissions:
    - `report.view`
    - `report.export`
- Existing report service scoping still protects employee data:
  - USER report data is self-scoped when granted report permissions
  - ADMIN remains scoped to USER employees
  - SUPER_ADMIN remains unrestricted
- Updated frontend `RoleGuard` so an explicit action permission can satisfy route access without also requiring a legacy role match.
- Updated sidebar visibility with the same action-permission-first rule.
- Added `report.view` action permission metadata to report navigation and report routes in the frontend.
- Existing routes without action permissions still use the legacy allowed-role behavior.

Pending next:

- Continue action-permission-first cleanup for ledger, payslips, payroll, advances, attendance, and salary modules.

## Stage 20 Implementation Progress

Continued action-permission-first cleanup with Ledger read access:

- Converted backend ledger read routes to rely on `ledger.view` instead of hard legacy role gates:
  - `GET /api/ledger`
  - `GET /api/ledger/:id`
  - `GET /api/ledger/employee/:employeeId`
  - `GET /api/ledger/payroll/:payrollId`
- Kept `GET /api/ledger/my` as the legacy USER self-service route.
- Kept manual ledger adjustment creation role-gated for now because write-path ownership and approval rules need separate hardening.
- Tightened backend ledger service access checks:
  - USER can access only their own employee ledger
  - USER can access only their own payroll ledger
  - ADMIN remains restricted from non-USER employee ledgers
- Existing list/detail scoping remains intact.
- Added `ledger.view` action permission metadata to frontend Ledger route and sidebar item.

Pending next:

- Continue action-permission-first cleanup for payslips, payroll, advances, attendance, and salary modules.

## Stage 21 Implementation Progress

Continued action-permission-first cleanup with Payslip read access:

- Converted backend payslip read routes to rely on `payslip.view` instead of hard legacy role gates:
  - `GET /api/payslips`
  - `GET /api/payslips/:id`
  - `GET /api/payslips/payroll/:payrollId`
  - `GET /api/payslips/employee/:employeeId`
- Kept `GET /api/payslips/my` as the legacy USER self-service route.
- Kept payslip retry/generation routes role-gated for now because write/queue operations need separate hardening.
- Tightened backend payslip service access checks:
  - USER can view only their own employee payslips
  - USER can view only their own payroll payslip
  - ADMIN remains restricted from non-USER employee payslips
- Existing list/detail scoping remains intact.
- Added `payslip.view` action permission metadata to frontend Payslips route and sidebar item.

Pending next:

- Continue action-permission-first cleanup for payroll, advances, attendance, and salary modules.

## Stage 22 Implementation Progress

Continued action-permission-first cleanup with Payroll read access:

- Converted backend payroll read routes to rely on `payroll.view` instead of hard legacy role gates:
  - `GET /api/payroll`
  - `GET /api/payroll/:id`
  - `GET /api/payroll/employee/:employeeId`
- Kept payroll generate, approve, mark-paid, recalculate, reverse, and cancel routes role-gated because they are write/state-changing flows.
- Tightened backend payroll service access checks:
  - USER can view only their own payroll records
  - USER can view only their own employee payroll list
  - ADMIN remains restricted from non-USER employee payroll data
- Updated payroll read cache keys to include the authenticated role and user where access differs by principal.
- Added `payroll.view` action permission metadata to frontend Payroll route and sidebar item.

Pending next:

- Continue action-permission-first cleanup for advances, attendance, and salary modules.

## Stage 23 Implementation Progress

Continued action-permission-first cleanup with Advance read access:

- Converted backend advance read routes to rely on `advance.view` instead of hard legacy role gates:
  - `GET /api/advances`
  - `GET /api/advances/:id`
  - `GET /api/advances/employee/:employeeId`
  - `GET /api/advances/employee/:employeeId/cycle`
  - `GET /api/advances/employee/:employeeId/manual-deduction`
- Kept `GET /api/advances/my` as the legacy USER self-service route.
- Kept advance create, edit, approval, rejection, delete, and manual-deduction write routes role-gated because they are money/state-changing flows.
- Tightened backend advance service access checks:
  - USER can view only their own advances
  - USER can view only their own cycle and manual-deduction advance data
  - ADMIN remains restricted from non-USER employee advance data
- Updated advance read cache keys to include authenticated role and user where access differs by principal.
- Added `advance.view` action permission metadata to frontend Advances route and sidebar item.

Pending next:

- Continue action-permission-first cleanup for attendance and salary modules.

## Stage 24 Implementation Progress

Continued action-permission-first cleanup with Attendance read access:

- Converted backend attendance management read routes to rely on `attendance.view_all` instead of hard legacy role gates:
  - `GET /api/attendance`
  - `GET /api/attendance/employee/:employeeId`
  - `GET /api/attendance/employee/:employeeId/range`
- Kept attendance create, bulk create, edit, approve, reject, lock, reopen, and delete routes role-gated because they are write/workflow-changing flows.
- Tightened backend attendance service scoping:
  - USER remains limited to their own attendance when calling shared read services
  - ADMIN list queries are restricted to USER employees
  - multi-employee attendance filters are combined with backend employee role scoping
- Updated attendance read cache keys for employee/range reads to include authenticated role and user.
- Added `attendance.view_all` action permission metadata to the frontend Manage Attendance route and sidebar item without changing the legacy self-service attendance route.

Pending next:

- Continue action-permission-first cleanup for salary modules.

## Stage 25 Implementation Progress

Continued action-permission-first cleanup with Salary read and preview access:

- Converted backend salary-history read routes to rely on `salary.view` instead of hard legacy role gates:
  - `GET /api/salary-history/bulk/current`
  - `GET /api/salary-history/employee/:employeeId`
  - `GET /api/salary-history/employee/:employeeId/current`
  - `GET /api/salary-history/employee/:employeeId/resolve`
- Converted salary calculation preview to rely on `salary.view`:
  - `POST /api/salary-calculation/preview`
- Kept salary-history create, bulk create, edit, and delete routes role-gated/action-gated because they are money/state-changing flows.
- Tightened backend salary access checks:
  - USER can view or preview only their own salary data
  - ADMIN can view or preview salary data only for USER employees
  - bulk current salary summary filters out employees outside the authenticated user's scope
- Updated salary-history read cache keys to include authenticated role and user where access differs by principal.
- Added `salary.view` action permission metadata to frontend Salary History and Salary Calculation routes and sidebar items.

Pending next:

- Review remaining hard role gates outside read-only surfaces, especially write/action flows that may need deeper ownership and approval hardening before being opened to custom roles.

## Stage 26 Implementation Progress

Continued action-permission-first cleanup with Settings and Scheduler system surfaces:

- Converted backend settings routes from hard legacy role gates to action permissions:
  - `GET /api/settings` uses `settings.manage`
  - `PATCH /api/settings` uses `settings.manage`
  - `PATCH /api/settings/timezone` uses `settings.manage`
  - `GET /api/settings/work-hours` uses `settings.manage`
  - `POST /api/settings/work-hours` uses `settings.manage`
  - `PATCH /api/settings/work-hours/:id` uses `settings.manage`
  - `DELETE /api/settings/work-hours/:id` uses `settings.manage`
  - `GET /api/settings/permissions` uses `permission.manage`
  - `PUT /api/settings/permissions` uses `permission.manage`
- Left authenticated self-permission endpoints open to any logged-in user:
  - `GET /api/settings/permissions/me`
  - `GET /api/settings/action-permissions/me`
- Converted backend scheduler routes from hard legacy role gates to `scheduler.manage`:
  - `GET /api/scheduler/manual-advance-reminders`
  - `POST /api/scheduler/run`
  - `POST /api/scheduler/run-payroll`
  - `GET /api/scheduler/runs`
  - `GET /api/scheduler/runs/:id`
  - `GET /api/scheduler/runs/:id/items`
- Added `settings.manage` and `scheduler.manage` action permission metadata to frontend routes and sidebar items.

Pending next:

- Audit remaining hard role gates for write/action flows and decide which can be safely converted after service-level ownership checks are explicit.

## Stage 27 Implementation Progress

Started write/action route cleanup with Advance write flows:

- Removed legacy `ADMIN` / `SUPER_ADMIN` route gates from advance write routes that already have action permissions:
  - `POST /api/advances`
  - `POST /api/advances/bulk`
  - `POST /api/advances/deduction-preview`
  - `PUT /api/advances/manual-deductions`
  - `PUT /api/advances/manual-deductions/bulk`
  - `DELETE /api/advances/manual-deductions/:id`
  - `PATCH /api/advances/:id`
  - `POST /api/advances/:id/approve`
  - `POST /api/advances/:id/reject`
  - `POST /api/advances/bulk/approve`
  - `POST /api/advances/bulk/reject`
  - `DELETE /api/advances/:id`
- Added the missing `advance.create` action permission to the deduction preview route.
- Kept `GET /api/advances/my` as the legacy USER self-service route.
- Hardened advance write services to receive the full authenticated user instead of only the legacy role.
- Added explicit write access checks:
  - USER can manage only their own advances when granted an advance action permission
  - ADMIN remains restricted to USER employees
  - advance delete remains service-protected as SUPER_ADMIN-only even though the route now uses `advance.delete`
- Existing payroll locks, settlement checks, manual deduction limits, salary capacity checks, and approval/rejection validations remain in place.

Pending next:

- Continue write/action cleanup for attendance, payroll, payslip, salary, employee, and system-operation routes where service-level safety is explicit.

## Stage 28 Implementation Progress

Continued write/action route cleanup with Attendance write and workflow flows:

- Removed legacy `ADMIN` / `SUPER_ADMIN` route gates from attendance write/workflow routes that already have action permissions:
  - `POST /api/attendance`
  - `POST /api/attendance/bulk`
  - `PATCH /api/attendance/bulk/update`
  - `POST /api/attendance/bulk/approve`
  - `POST /api/attendance/bulk/reject`
  - `POST /api/attendance/bulk/lock`
  - `POST /api/attendance/bulk/reopen`
  - `DELETE /api/attendance/bulk/delete`
  - `PATCH /api/attendance/:id`
  - `POST /api/attendance/:id/approve`
  - `POST /api/attendance/:id/reject`
  - `POST /api/attendance/:id/lock`
  - `POST /api/attendance/:id/reopen`
  - `DELETE /api/attendance/:id`
- Hardened attendance write services to receive the full authenticated user instead of only the legacy role.
- Added explicit write access checks:
  - USER can manage only their own attendance when granted attendance action permissions
  - ADMIN remains restricted to USER employees
  - attendance reopen and delete remain service-protected as SUPER_ADMIN-only
- Existing payroll lock checks, workflow lock checks, future-date checks, joining-date checks, duplicate checks, and optimistic-version checks remain in place.

Pending next:

- Continue write/action cleanup for payroll, payslip, salary, employee, and system-operation routes where service-level safety is explicit.

## Stage 29 Implementation Progress

Continued write/action route cleanup with Payroll write and status flows:

- Removed legacy `ADMIN` / `SUPER_ADMIN` route gates from payroll write/status routes that already have action permissions:
  - `POST /api/payroll/generate`
  - `POST /api/payroll/bulk/generate`
  - `POST /api/payroll/bulk/approve`
  - `POST /api/payroll/bulk/mark-paid`
  - `POST /api/payroll/:id/approve`
  - `POST /api/payroll/:id/mark-paid`
  - `POST /api/payroll/:id/recalculate`
  - `POST /api/payroll/:id/reverse`
  - `DELETE /api/payroll/:id`
- Hardened payroll write services to receive the full authenticated user instead of only the legacy role.
- Added explicit payroll write access checks:
  - USER can manage only their own payroll when granted payroll action permissions
  - ADMIN remains restricted to USER employee payrolls
  - recalculate, reverse, and cancel remain service-protected as SUPER_ADMIN-only
- Added pre-queue generation access validation for single and bulk payroll generation so queued background jobs cannot be created for employees outside the caller's scope.
- Updated single payroll generation worker and automatic scheduler calls to pass an auth-user shaped object into `PayrollService.generate`.
- Existing duplicate payroll checks, active payroll key checks, payroll period validation, payroll locks, advance settlement guards, carry-forward guards, and ledger posting logic remain in place.

Pending next:

- Continue write/action cleanup for payslip, salary, employee, and other sensitive routes where service-level safety is explicit.

## Stage 30 Implementation Progress

Continued write/action route cleanup with Payslip retry flows:

- Removed legacy `ADMIN` / `SUPER_ADMIN` route gates from payslip retry routes:
  - `POST /api/payslips/:id/retry`
  - `POST /api/payslips/bulk/retry`
- Kept `GET /api/payslips/my` as the legacy USER self-service route.
- Hardened payslip retry service to receive the full authenticated user instead of only the legacy role.
- Added explicit retry access checks:
  - USER can retry only their own failed payslips when granted `payslip.generate`
  - ADMIN remains restricted to USER employee payslips
- Existing FAILED-status-only retry validation and queueing behavior remain in place.

Pending next:

- Continue write/action cleanup for salary, employee, and other sensitive routes where service-level safety is explicit.

## Stage 31 Implementation Progress

Continued write/action route cleanup with Salary History write flows:

- Removed legacy role gates from salary write routes that already have action permissions:
  - `POST /api/salary-history`
  - `POST /api/salary-history/bulk`
  - `PATCH /api/salary-history/:id`
  - `DELETE /api/salary-history/:id`
- Hardened salary history write services to receive the full authenticated user instead of only the legacy role.
- Added explicit salary write access checks:
  - USER can manage only their own salary history when granted salary action permissions
  - ADMIN remains restricted to USER employee salary histories
  - SUPER_ADMIN remains unrestricted
- Existing inactive-employee checks, joining-date checks, duplicate effective-date checks, payroll lock checks, delete reason checks, and only-record delete protection remain in place.

Pending next:

- Continue write/action cleanup for employee routes and other sensitive routes where service-level safety is explicit.

## Stage 32 Implementation Progress

Continued route cleanup with Employee read/write flows:

- Removed legacy role gates and legacy feature gates from employee routes that now use action permissions:
  - `POST /api/employees`
  - `GET /api/employees`
  - `GET /api/employees/options`
  - `GET /api/employees/:id`
  - `PATCH /api/employees/:id`
  - `PATCH /api/employees/:id/status`
  - `PATCH /api/employees/:id/role`
- Replaced employee module feature gating with action-permission-first checks:
  - `employee.view`
  - `employee.create`
  - `employee.edit`
  - `employee.deactivate`
  - `role.manage`
- Hardened employee list/options/detail reads with explicit visibility scope:
  - USER can view only self
  - ADMIN can view only USER employees
  - SUPER_ADMIN can view all employees
- Hardened employee writes with explicit service checks:
  - USER can update only self when granted employee edit/status permissions
  - ADMIN can update only USER employees
  - only SUPER_ADMIN can create elevated employee roles
  - employee role changes remain service-protected as SUPER_ADMIN-only even though the route is action-permission gated
- Added scoped employee list/options cache keys so narrower callers cannot reuse broader cached employee results.
- Added app-user audit context to employee create/update/status/role audit logs.

Pending next:

- Continue cleanup for attendance-request workflow routes, ledger leftover routes, and sensitive admin/system routes such as users, roles, audit logs, dashboard, maintenance, and health.

## Stage 33 Implementation Progress

Continued route cleanup with Attendance Request self-service and workflow routes:

- Removed legacy role gates from attendance request routes:
  - `POST /api/attendance-requests`
  - `GET /api/attendance-requests/my`
  - `GET /api/attendance-requests/pending`
  - `PATCH /api/attendance-requests/decision`
  - `PATCH /api/attendance-requests/:id/approve`
  - `PATCH /api/attendance-requests/:id/reject`
  - `DELETE /api/attendance-requests/:id`
- Added action-permission-first route checks:
  - own request create/list/delete use `attendance.view_own`
  - pending queue uses `attendance.view_all`
  - approve uses `attendance.approve`
  - reject uses `attendance.reject`
- Added dynamic permission selection for the bulk decision endpoint so `APPROVE` requires `attendance.approve` and `REJECT` requires `attendance.reject`.
- Hardened decision services with employee-scope checks:
  - USER can process only own request records if explicitly granted workflow permissions
  - ADMIN remains restricted to USER employees
  - SUPER_ADMIN remains unrestricted
- Relaxed self-service create/delete from hard legacy USER role to employee ownership plus `attendance.view_own`, allowing custom employee-linked roles to use their own request flow.
- Existing active employee checks, duplicate pending checks, future-date checks, joining-date checks, payroll-lock checks, pending-only decision/delete checks, and ADD/EDIT attendance consistency checks remain in place.
- Added app-user audit context to attendance request create/approve/reject/delete audit logs.

Pending next:

- Continue cleanup for the leftover ledger route gate and sensitive admin/system routes such as audit logs, dashboard, users, roles, maintenance, and health.

## Stage 34 Implementation Progress

Continued route cleanup with remaining Ledger routes:

- Removed legacy role gates from ledger routes:
  - `POST /api/ledger/adjustments`
  - `GET /api/ledger/my`
- Kept ledger action permissions as the primary route gates:
  - manual adjustments use `ledger.adjust`
  - self-service and general reads use `ledger.view`
- Hardened manual adjustment service authorization to receive the full authenticated user:
  - USER can adjust only their own ledger if explicitly granted `ledger.adjust`
  - ADMIN remains restricted to USER employees
  - SUPER_ADMIN remains unrestricted
- Scoped ledger self-service cache keys by caller role and employee id.
- Scoped employee-ledger cache keys by caller role and user id to avoid sharing cached ledger data across different authorization scopes.
- Existing adjustment validation remains in place: valid employee, valid date, debit-or-credit-only amount, running balance update, non-system adjustment marker, actor fields, approval timestamp, and read-cache invalidation.

Pending next:

- Continue cleanup for audit logs, dashboard, users, roles, maintenance, and health/system routes.

## Stage 35 Implementation Progress

Continued route cleanup with Audit Log routes:

- Removed legacy `ADMIN` / `SUPER_ADMIN` role gates from audit log routes:
  - `GET /api/audit-logs`
  - `GET /api/audit-logs/export`
  - `GET /api/audit-logs/archive`
  - `GET /api/audit-logs/user/:userId`
  - `GET /api/audit-logs/:id`
- Kept `audit.view` as the primary route gate for list, archive, detail, user-specific history, and CSV export.
- Preserved existing audit visibility behavior: callers with `audit.view` can inspect the full audit trail using the existing filters.
- Added app-user and employee audit context when audit logs are exported.
- Existing audit filtering remains in place for user, app user, employee, module, action, status, search, and date range.

Pending next:

- Continue cleanup for dashboard, users, roles, maintenance, and health/system routes.

## Stage 36 Implementation Progress

Continued route cleanup with Dashboard routes:

- Removed legacy role gates from dashboard routes:
  - `POST /api/dashboard/summary/refresh`
  - `GET /api/dashboard/summary`
- Standardized all dashboard endpoints on shared authentication plus `dashboard.view`:
  - `GET /api/dashboard`
  - `GET /api/dashboard/summary`
  - `GET /api/dashboard/recent-payroll`
  - `GET /api/dashboard/recent-activities`
  - `GET /api/dashboard/analytics`
  - `POST /api/dashboard/summary/refresh`
- Kept global summary refresh service-protected as SUPER_ADMIN-only because the permission model currently has `dashboard.view` but no separate `dashboard.refresh` permission.
- Preserved existing dashboard scope behavior:
  - USER receives self-scoped dashboard data
  - ADMIN is restricted to USER employee data
  - SUPER_ADMIN can access global dashboard summaries
- Existing caller-aware dashboard cache keys and response cache headers remain in place.

Pending next:

- Continue cleanup for users, roles, maintenance, and health/system routes.

## Stage 37 Implementation Progress

Continued route cleanup with Application User routes:

- Removed the global legacy `SUPER_ADMIN` role middleware from all `/api/users` routes.
- Kept granular action permissions as the route-level authorization contract:
  - reads use `user.view`
  - creation uses `user.create`
  - profile updates use `user.edit`
  - status changes use `user.deactivate`
  - password resets use `user.reset_password`
  - role assignments use `role.manage`
  - direct permission assignments use `permission.manage`
- Moved the application-user administration boundary into the service layer and applied it consistently to list, detail, create, update, status, password, role, and permission operations.
- Application-user administration remains `SUPER_ADMIN`-only even if another account is accidentally granted one of these sensitive permissions.
- Preserved self-deactivation protection, SUPER_ADMIN downgrade protection, role/permission existence validation, password hashing, permission-cache invalidation, rate limiting, and audit logging.

Pending next:

- Continue cleanup for roles, maintenance, and health/system routes.

## Stage 38 Implementation Progress

Continued route cleanup with Role and Permission Catalog routes:

- Removed the global legacy `SUPER_ADMIN` role middleware from all `/api/roles` routes.
- Kept granular action permissions as the route-level authorization contract:
  - role list, detail, create, and update use `role.manage`
  - permission catalog reads and role-permission updates use `permission.manage`
- Moved the sensitive role and permission administration boundary into the service layer and applied it consistently to every public operation.
- Role and permission administration remains `SUPER_ADMIN`-only even if another account is accidentally granted one of these sensitive permissions.
- Preserved system-role deactivation protection, full-permission enforcement for the `SUPER_ADMIN` role, role/permission existence validation, permission-cache invalidation, rate limiting, and audit logging.

Pending next:

- Continue cleanup for maintenance and health/system routes.

## Stage 39 Implementation Progress

Continued route cleanup with Maintenance and Backup routes:

- Removed the global legacy `SUPER_ADMIN` role middleware from all `/api/maintenance` routes.
- Added `backup.manage` as the consistent action-permission gate for:
  - restart status, restart, and restart-notification dismissal
  - backup list, operation status, creation, restore, and cleanup
  - database clearing
  - retention cleanup
  - next-month partition preparation
- Added a shared maintenance-service authorization assertion and applied it before every maintenance operation.
- Maintenance operations remain `SUPER_ADMIN`-only even if another account is accidentally granted `backup.manage`.
- Preserved sensitive-action rate limiting and the existing confirmation checks inside restart, restore, backup cleanup, and database-clear services.

Pending next:

- Continue cleanup for health/system routes and perform a final legacy route-gate audit.

## Stage 40 Implementation Progress

Continued route cleanup with Health and System Monitoring routes:

- Replaced legacy `SUPER_ADMIN` route middleware on:
  - `GET /api/health/queues`
  - `GET /api/health/workers`
- Added `backup.manage` as the action-permission gate for detailed queue and worker health because it is the existing operational-administration permission.
- Added a health-service authorization assertion so detailed operational health remains `SUPER_ADMIN`-only even if another account is accidentally granted `backup.manage`.
- Kept `GET /api/health/system` public as the lightweight infrastructure health probe.
- Updated the frontend System Health route guard to require `backup.manage` in addition to its existing role boundary.

Pending next:

- Perform the final legacy route-gate audit and resolve or document the remaining intentional role-only routes.

## Stage 41 Implementation Progress

Completed production self-service route-gate cleanup:

- Removed the remaining legacy `USER` role middleware from:
  - `GET /api/advances/my`
  - `GET /api/payslips/my`
- Added action-permission gates:
  - own advances use `advance.view`
  - own payslips use `payslip.view`
- Corrected both controllers to query with the normalized authenticated `employeeId` instead of the token subject `id`.
- Self-service data remains ownership-scoped because neither endpoint accepts an employee id from request parameters or request bodies.
- Custom employee-linked application roles can now use these self-service endpoints when granted the corresponding view permission.

Pending next:

- Review and resolve the remaining development-only RBAC test routes, then close the final route-gate audit.

## Stage 42 Implementation Progress

Completed the final legacy route-gate audit:

- Removed the synthetic `/api/test/admin-test` and `/api/test/super-admin-test` endpoints.
- Removed their unconditional application mount, so diagnostic authorization endpoints are no longer exposed in any runtime environment.
- Updated the Auth/RBAC, smoke, and security verification scripts to test action permissions against real protected endpoints instead of synthetic legacy-role endpoints.
- Confirmed no production route file imports or invokes `allowRoles`.
- Production endpoint authorization now uses authentication, feature permissions where applicable, action permissions, ownership/scope checks, and explicit service-level privilege boundaries for sensitive operations.

Pending next:

- No implementation stages remain in the multi-user route authorization upgrade. A final regression/security test pass and deployment review can now be performed.
