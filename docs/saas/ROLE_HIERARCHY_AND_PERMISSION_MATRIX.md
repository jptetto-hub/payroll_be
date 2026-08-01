# Role Hierarchy and Default Permission Matrix

## Security model

Roles are permission bundles, not unconditional inheritance. Every API action checks a permission key, and sensitive services also enforce employee scope and protected-role rules. User-specific permissions are exceptions; defaults should be changed at the role level only after security review.

Every customer login account is linked to one employee record. This keeps authentication, payroll ownership, audit actors, and own-data scope on the same identity. The service prevents creating a second login for the same employee.

Precedence is:

1. product feature toggle (for example, Advances disabled);
2. authenticated tenant identity;
3. vendor-protected role rules;
4. explicit user DENY;
5. explicit user ALLOW;
6. assigned role permission;
7. employee data scope;
8. workflow/date/payroll lock.

An ALLOW never bypasses tenant isolation, own-data scope, an active payroll lock, or the vendor-only `SUPER_ADMIN` boundary.

## Administrative hierarchy

```text
Vendor owner
└── SUPER_ADMIN (never issued to a customer)
    └── Company ADMIN
        ├── HR_MANAGER
        │   └── ATTENDANCE_MANAGER
        ├── PAYROLL_MANAGER
        │   └── ACCOUNTANT
        ├── MANAGEMENT_VIEWER
        └── EMPLOYEE_USER
```

This tree describes responsibility and escalation, not automatic permission inheritance.

## Role responsibilities

### SUPER_ADMIN

Vendor-controlled break-glass/product-owner role. It provisions tenants, manages permission definitions and exceptional overrides, operates backups/restores and infrastructure, reviews cross-system health, and supports a tenant only under an audited support process. It is hidden from tenant administrators and cannot be created or assigned by them.

### ADMIN

The company administrator. It has full day-to-day tenant access: product settings, departments, designations, salary structures, attendance, advances, payroll, payslips, ledger, reports, scheduler, tenant health, employees, tenant users, role permissions, and direct permission exceptions. Company identity, title, logo, immutable slug, database binding, R2 backups, restores, activation, and the vendor `SUPER_ADMIN` identity remain vendor-controlled.

### HR_MANAGER

Owns employee lifecycle, department/designation data, attendance workflow supervision, and employee master-data quality. It has no default payroll generation, payment, ledger adjustment, backup, permission, or system access.

### ATTENDANCE_MANAGER

Owns attendance entry, correction review, approval/rejection, and attendance completeness. It cannot see salaries, advances, payroll values, payslips, or finance reports by default.

### PAYROLL_MANAGER

Owns salary revisions, payroll preview/generation/approval/recalculation, payslip generation, advance deductions used by payroll, and payroll reports. It does not own user administration, role definitions, backups, or infrastructure.

### ACCOUNTANT

Owns advance settlement review, payroll payment marking, payslip/ledger review, ledger adjustments, and finance exports. It does not edit employee HR records, attendance, salary definitions, permission definitions, or backups.

### MANAGEMENT_VIEWER

Read-only management visibility for dashboards, attendance summaries, payroll, ledger, and reports. It receives no create, edit, approve, pay, export, settings, or user-management actions unless the vendor explicitly approves an exception.

### EMPLOYEE_USER

The standard employee self-service role for new accounts. It can view its own dashboard, attendance, advance information when enabled, payslips, and ledger. It submits attendance ADD/EDIT requests for the current organization week; it does not directly edit approved attendance. Requests are limited to Monday through Saturday of the current week, cannot be future-dated, and require approval.

Own attendance is loaded through the authenticated self endpoint. The server
derives the employee ID from the login session, so `attendance.view_own` is
sufficient and `attendance.view_all` must never be added to this role. It can
also create/view its own tax declarations and investment proofs, elect from
published benefit plans and view its own approval requests.

## Default module matrix

Legend: `M` manage, `A` approve/process, `V` view, `O` own data only, `—` disabled by default, `Vendor` vendor-only.

| Module | Super Admin | Admin | HR Manager | Attendance Manager | Payroll Manager | Accountant | Management Viewer | Employee User |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Dashboard | V | V | V | V | V | V | V | O |
| Company profile / identity | M | V | V | — | V | V | V | — |
| Employees | Vendor | M | M | — | — | — | — | O profile |
| Tenant users | Vendor | M | — | — | — | — | — | — |
| Roles and role assignments | M | M | — | — | — | — | — | — |
| Tenant permission assignment / direct overrides | M | M | — | — | — | — | — | — |
| Attendance | Vendor | M/A | M/A | M/A | — | — | V | O + request |
| Salary history | Vendor | M | — | — | M | — | — | — |
| Salary structures | Vendor | M | V | — | V | V | V | — |
| Advances (when enabled) | Vendor | M/A | — | — | V/A | V/A | — | O |
| Payroll | Vendor | M/A | — | — | M/A | V/pay | V | — |
| Payslips | Vendor | M/V | — | — | M/V | V/download | — | O/download |
| Ledger | Vendor | M/export | — | — | V | M/export | V | O |
| Reports | Vendor | M/export | — | — | V/export | V/export | V | — |
| Audit logs | Vendor | V | — | — | — | — | — | — |
| Company settings (excluding identity/backup) | M | M | — | — | — | — | — | — |
| Scheduler | M | M | — | — | — | — | — | — |
| Tenant system health | Vendor | V | — | — | — | — | — | — |
| Backup / restore | Vendor | — | — | — | — | — | — | — |
| Tax declaration / proofs | Support | M/review | M/review | — | V/review | — | — | O/submit |
| Flexible benefits | Support | M/review | M/review | — | M/review | V | V | O/elect |
| Contractors / payments | Support | M/A | V | — | M/A | M/A | V | — |
| Conditional approval workflows | Support | M/A | A scoped | A scoped | M/A | A scoped | V | O requests |
| Compliance artifacts / filings | Support | M/A | — | — | M/A | M/A | V | — |
| Bank provider submission | Support | M/A | — | — | M/A | M/A | — | — |
| Business integrations / WhatsApp | Support | M | — | — | Run | Run/deliver | — | — |
| Biometric reconciliation | Support | M | Review | M/apply | — | — | V | O attendance |

The database migrations are the source of truth for exact action keys. The matrix is the human operational contract.

## Separation-of-duties rules

- No customer role can create, assign, downgrade, deactivate, or inspect the vendor `SUPER_ADMIN` identity.
- Company `ADMIN` can create users, manage tenant roles, assign tenant
  permissions, and maintain direct permission overrides. It can never grant or
  expose `SUPER_ADMIN`, `backup.manage`, or `company.manage`.
- Attendance approval and payroll generation should be performed by different people for high-risk companies.
- Payroll approval and marking paid should be separated between `PAYROLL_MANAGER` and `ACCOUNTANT` where staffing permits.
- A user must not approve its own attendance correction, salary revision, advance, or ledger adjustment.
- Payroll-locked attendance and advance transactions remain immutable until the payroll is cancelled/reversed using the approved workflow.
- Export permissions are distinct from view permissions because exports can move bulk personal data outside the product.

## Recommended staffing for 10,000 employees

Do not create a unique role for each team. Keep the system roles stable and divide responsibility with branch, location, and department scope assignments. A practical starting allocation is:

- 1 company Admin and 1 standby Admin;
- 4–8 HR Managers split by business unit;
- 10–25 Attendance Managers split by site/shift/department;
- 3–6 Payroll Managers split by payroll cycle or legal entity;
- 3–6 Accountants split by payment batch/legal entity;
- 3–10 Management Viewers;
- remaining employees as `EMPLOYEE_USER`.

Scope is enforced by the API for direct IDs, multi-select queries, reports,
attendance, advances, salary preview, payroll and payslips. Scope changes clear
tenant read caches. Retest these boundaries whenever a new employee-facing
module is introduced; a UI filter is never an authorization boundary.
