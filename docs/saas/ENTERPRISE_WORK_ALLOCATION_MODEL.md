# Enterprise Work Allocation Model

## Goal

For a company with 10,000 employees, scale by stable roles, bounded work queues, and server-enforced data scope. Do not give one administrator an unfiltered spreadsheet-like workflow for every operation.

## Recommended organizational dimensions

Add these scope dimensions to the authorization policy as the next enterprise phase:

- legal entity;
- business unit;
- department;
- site/location;
- shift;
- payroll group;
- salary cycle;
- cost center;
- manager hierarchy.

A role assignment should optionally include a scope record. Example: `ATTENDANCE_MANAGER` for Site A and Shift 2. Every repository query, export, aggregate, and employee option endpoint must receive the same server-resolved scope. UI filters are not security controls.

## Work queues

### HR queue

New joiners, employee data changes, inactive employees, missing department/designation, missing required salary structure, and access-link exceptions.

### Attendance queue

Missing days, pending self-service corrections, OT anomalies, late-deduction anomalies, unlocked records near payroll cutoff, and biometric mismatches in the future.

### Payroll queue

Cycle readiness, preview validation failures, changed advance balances, employees missing salary, employees missing a required structure, calculation differences, approval, and regeneration.

### Finance queue

Approved payroll awaiting payment, advance approvals, manual deductions, ledger adjustments, payment reconciliation, and export batches.

Each queue needs cursor pagination, server-side filters, saved scopes, batch limits, idempotent actions, progress jobs, partial-failure results, and downloadable exception lists.

## Suggested operational cycle

1. HR completes employee/master-data readiness.
2. Attendance Managers clear attendance exceptions by site/shift.
3. Payroll Managers freeze the cycle and run preview checks.
4. Advance changes are resolved before generation.
5. Payroll is generated in bounded batches and independently approved.
6. Accountants mark approved batches paid and reconcile ledger totals.
7. Management Viewers review read-only dashboards/reports.
8. Vendor monitoring verifies jobs, backups, and platform health without browsing tenant payroll data.

## Technical scaling controls

- Use cursor pagination for large, changing tables.
- Keep interactive pages between 25 and 100 rows; cap bulk selections and process large jobs asynchronously.
- Partition high-growth audit/attendance/payroll event tables according to the documented partitioning strategy.
- Index tenant-local filter combinations such as status/date/employee/payroll cycle.
- Generate PDF/Excel exports in workers with object storage delivery and expiry.
- Use idempotency keys for payroll generation, imports, biometric punches, payments, and batch writes.
- Separate API, worker, scheduler, PostgreSQL, Redis, and object-storage monitoring.
- Test at realistic data volume before onboarding a 10,000-employee tenant.

## Control metrics

Track per tenant: active employees, pending attendance exceptions, payroll-ready percentage, preview failures, generation duration, worker backlog, report/export duration, backup age/size, restore verification age, database storage, query latency, and permission/role changes.

