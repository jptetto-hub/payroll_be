# Application Startup and All-Role Operating Guide

This is the practical handbook for starting the payroll platform, creating the
first company, assigning users, and operating the application with every
supported role.

## 1. Understand the three applications

| Application | URL | Who uses it |
| --- | --- | --- |
| Payroll API | `http://127.0.0.1:5003` | Frontends, workers, and integrations |
| Payroll application | `http://127.0.0.1:5173` | Company Admins, managers, accountants, viewers, and employees |
| Vendor Admin Portal | `http://127.0.0.1:5174` | Vendor Super Admins only |

PostgreSQL stores the central platform registry plus a separate database for
each company. Redis supports sessions, caching, queues, and workers.

```text
Vendor Admin Portal -> payroll_control
Payroll application -> selected company -> payroll_<company_slug>
Worker              -> active companies discovered from payroll_control
```

Company users cannot list or switch companies. Vendor Super Admins switch
company context only by opening an audited support session from the Admin
Portal.

## 2. First installation

Install PostgreSQL 16 and Redis once:

```bash
brew install postgresql@16 redis
brew services start postgresql@16
brew services start redis
```

Verify both services:

```bash
pg_isready -h 127.0.0.1 -p 5432
redis-cli ping
```

Expected output is `accepting connections` and `PONG`.

Install dependencies once:

```bash
cd backend
npm install

cd ../frontend
npm install

cd ../admin-portal
npm install
```

Configure `backend/.env.local`. The minimum local values are:

```dotenv
PORT=5003
CONTROL_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_control"
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres"
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres"
CORS_ORIGIN="http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
JWT_SECRET="replace-with-a-long-random-local-secret"
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
```

For local payroll UI sessions, set `frontend/.env` to
`VITE_API_BASE_URL=/api`. The Vite proxy keeps the API and browser on the same
host whether the app is opened with `127.0.0.1` or `localhost`; do not mix
those hostnames across the frontend and API because session cookies are
site-bound.

`DATABASE_URL` is a Prisma maintenance connection. Normal company requests do
not use it as a default tenant. They resolve the exact database through
`payroll_control`.

## 3. Start the complete application

Open four terminals from the project directory.

Terminal 1 — API:

```bash
cd backend
npm run dev
```

Terminal 2 — worker:

```bash
cd backend
npm run dev:worker
```

Terminal 3 — company payroll application:

```bash
cd frontend
npm run dev
```

Terminal 4 — vendor Admin Portal:

```bash
cd admin-portal
npm run dev
```

The worker is required for queued payroll, payslip, scheduler, notification,
leave-accrual, health-monitoring, and automatic-backup operations.

Check the running API:

```bash
curl http://127.0.0.1:5003/api/health
curl http://127.0.0.1:5003/api/health/db
curl http://127.0.0.1:5003/api/health/redis
```

## 4. First-time platform and company setup

Do this only when the control database has no platform account.

1. Open `http://127.0.0.1:5174`.
2. Select **Initialize Platform**.
3. Create the root vendor Super Admin.
4. Sign in and complete MFA enrollment.
5. Open **Companies** and create the first company.
6. Enter its identity, title, logo, timezone, validity, features, and first
   Company Admin details.
7. Company provisioning creates `payroll_<slug>`, applies all tenant
   migrations, and creates the first Company Admin.
8. Open `http://127.0.0.1:5173`, select the company, and sign in as that
   Company Admin.
9. Complete Company Admin MFA enrollment.

Do not run `npm run platform:bootstrap`; it has been removed. Do not run
`npm run prisma:seed` to create the first account. First platform and company
accounts are created through the Admin Portal.

For an existing installation after a code update, run:

```bash
cd backend
npm run build
npm run test:saas-architecture
npm run control:schema:ensure
npm run tenant:migrate:all
npm run tenant:migrate:status
```

## 5. Role hierarchy

```text
Vendor owner
└── SUPER_ADMIN — vendor only
    └── ADMIN — company administrator
        ├── HR_MANAGER
        │   └── ATTENDANCE_MANAGER
        ├── PAYROLL_MANAGER
        │   └── ACCOUNTANT
        ├── MANAGEMENT_VIEWER
        └── EMPLOYEE_USER
```

The hierarchy describes responsibility and escalation. Actual access comes
from permission keys plus company, branch, department, location, or self
scope. An ALLOW permission cannot bypass tenant isolation, employee scope,
approval rules, payroll locks, or the vendor boundary.

## 6. Role-by-role guide

### Vendor SUPER_ADMIN

**Where to log in:** Vendor Admin Portal on port `5174`.

**Purpose:** Own the SaaS platform and company infrastructure. This is not a
customer employee role.

**Main work:**

- create, activate, deactivate, and renew companies;
- manage vendor Super Admin accounts and company ownership assignments;
- control company identity, branding, logo, database binding, and validity;
- manage subscriptions and employee limits;
- configure and verify standby infrastructure;
- manage backup, restore, release gates, integration secrets, and recovery
  evidence;
- monitor tenant migrations, database health, workers, backups, replication,
  and expiry alerts;
- enter a tenant only through a reasoned, time-limited support session.

**Must not:** Create a shadow employee account, share vendor credentials with
a customer, or enter a company without an approved support reason/ticket.

### Company ADMIN

**Where to log in:** Payroll application on port `5173`.

**Purpose:** Control day-to-day operations for one company.

**Main work:**

- configure operational settings, departments, designations, branches,
  locations, holidays, shifts, salary structures, and payroll cycles;
- enable and configure IT declarations, flexible benefits, contractor payroll,
  conditional approvals and provider connectors only when the company uses
  them;
- create employees and company login accounts;
- assign company roles, scopes, role permissions, and direct user exceptions;
- oversee attendance, advances, payroll, payslips, ledger, reports, approvals,
  scheduler, audit logs, and tenant health;
- verify the organization timezone before attendance or payroll entry.

**Cannot:** View/manage vendor Super Admins, backups, restores, company
activation/validity, database URLs, or vendor integration secrets.

**Recommended:** Keep one primary and one standby Company Admin. Use manager
roles and scopes for normal work instead of using Admin for every task.

### HR_MANAGER

**Where to log in:** Payroll application.

**Purpose:** Own employee lifecycle and HR master-data accuracy.

**Main work:**

- create and update employee information within assigned scope;
- maintain department, designation, location, joining, exit, and employment
  status information;
- verify salary-structure assignment readiness;
- supervise leave, attendance workflow, missing employee data, and onboarding
  exceptions;
- review scoped employee tax declarations, investment proofs and benefit
  elections when those responsibilities are assigned;
- coordinate final-working-day information for settlement.

**Does not normally:** Generate payroll, mark salary paid, adjust ledger,
manage permissions, or access backups.

### ATTENDANCE_MANAGER

**Where to log in:** Payroll application.

**Purpose:** Make attendance complete and approved before payroll cutoff.

**Main work:**

- enter or bulk-enter attendance for assigned employees;
- enter split overtime periods and verify organization-timezone calculations;
- review employee attendance ADD/EDIT and regularization requests;
- approve/reject corrections and clear missing-day exceptions;
- check late hours, shifts, holidays, leaves, LOP, comp-off, and biometric
  mismatch queues when biometric mode is enabled;
- preview/apply biometric punch reconciliation only after the vendor release
  gate and physical-device acceptance tests are complete;
- stop editing when attendance is payroll-locked.

**Does not normally:** See salary values, advances, payroll totals, payslips,
or finance reports.

### PAYROLL_MANAGER

**Where to log in:** Payroll application.

**Purpose:** Prepare, calculate, generate, approve, and correct payroll.

**Main work:**

- maintain salary history and review salary-structure calculations;
- verify attendance and advance readiness for the selected cycle;
- run salary preview before generation;
- resolve changed advance balance, missing salary, missing attendance, and
  statutory-rule errors;
- generate payroll in controlled batches;
- approve, cancel, recalculate, or regenerate payroll through the supported
  workflow;
- generate payslips and payroll reports;
- process approved adjustments, arrears, bonus, variable pay, recovery,
  off-cycle payroll, and full-and-final settlements.
- maintain statutory profiles, reviewed rule versions, benefit plans,
  contractor payments and filing artifacts where assigned;
- configure conditional approval workflows for high-value or scoped payroll
  operations.

**Does not normally:** Manage users/vendor accounts, backups, infrastructure,
or mark bank payment complete.

### ACCOUNTANT

**Where to log in:** Payroll application.

**Purpose:** Control payroll payment, advance settlement, and financial
reconciliation.

**Main work:**

- review approved payroll awaiting payment;
- review advances, manual deductions, annual deductions, and balances;
- mark approved payroll paid using the authorized process;
- review/download payslips where permitted;
- review and adjust ledger entries with evidence and approval;
- produce bank payment batches and finance exports;
- submit an approved bank batch through an activated provider connector and
  reconcile the recorded provider result;
- operate approved Books/Expense/Analytics sync and WhatsApp document delivery
  where assigned;
- reconcile payroll totals, deductions, bank files, and ledger balances.

**Does not normally:** Edit employee HR records, attendance, salary rules,
roles, permissions, or backups.

### MANAGEMENT_VIEWER

**Where to log in:** Payroll application.

**Purpose:** Read-only management review.

**Main work:**

- view authorized dashboards and attendance summaries;
- view payroll, ledger, and management reports within assigned scope;
- monitor totals, trends, readiness, and exceptions;
- escalate incorrect data to the responsible operational role.

**Cannot by default:** Create, edit, approve, pay, export, change settings, or
manage users.

### EMPLOYEE_USER

**Where to log in:** Payroll application.

**Purpose:** Employee self-service for its own records.

**Main work:**

- view own dashboard and profile;
- view own attendance;
- request attendance additions/corrections for the allowed current week;
- request leave/regularization where enabled;
- view own advances when Advances is enabled;
- view and download own payslips;
- view own ledger entries;
- create and submit own IT declarations and investment proof;
- elect from published flexible-benefit plans and track own approval requests.

Attendance requests are limited by company week rules, cannot bypass approval,
cannot edit another employee, and cannot change payroll-locked records.
The attendance page uses the authenticated self-only endpoint and requires
`attendance.view_own`, never `attendance.view_all`.

## 7. Default access summary

| Area | Vendor Super Admin | Company Admin | HR | Attendance | Payroll | Accountant | Viewer | Employee |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Company lifecycle/infrastructure | Manage | No | No | No | No | No | No | No |
| Company operations/settings | Support | Manage | Limited | No | No | No | View | No |
| Employees | Support | Manage | Manage | No | No | No | No | Own profile |
| Attendance | Support | Manage | Approve | Manage/approve | No | No | View | Own/request |
| Salary and payroll | Support | Manage | No | No | Manage/approve | View/pay | View | No |
| Advances and ledger | Support | Manage | No | No | Review | Manage | View | Own |
| Payslips | Support | Manage | No | No | Manage | View | No | Own |
| Tax declarations / benefits | Support | Manage | Review | No | Manage/review | Review | View | Own/submit |
| Contractor payments / filings | Support | Manage | Limited | No | Manage | Manage | View | No |
| Conditional approvals | Support | Configure/review | Scoped review | Scoped review | Configure/review | Scoped review | View | Own request |
| Provider integrations / WhatsApp | Support | Configure | No | No | Run | Run/deliver | No | No |
| Biometric reconciliation | Support | Manage | Review | Preview/apply | No | No | View | Own attendance |
| Users/roles/permissions | Vendor control | Tenant control | No | No | No | No | No | No |
| Backup/restore/release gates | Manage | No | No | No | No | No | No | No |

This table is an operating summary. The action-permission records in each
company database remain the technical source of truth.

## 8. Create a company user and assign a role

The Company Admin performs this workflow:

1. Create or verify the employee record.
2. Open **Users** and create a login linked to that employee.
3. Assign one supported tenant role. Never assign `SUPER_ADMIN`.
4. If the user must access only part of the company, assign branch,
   department, location, or self scope.
5. Add a direct permission only for an approved exception. Prefer changing a
   role bundle when the same access is required by a team.
6. Use explicit DENY for a high-risk action that must be removed from one
   user.
7. Ask the user to sign in and verify only the expected modules/data appear.
8. Record and periodically review permission changes in Audit Logs.

Permission evaluation order is feature toggle, tenant identity, protected-role
rules, direct DENY, direct ALLOW, role permissions, employee scope, then
workflow/date/payroll locks.

## 9. First payroll setup checklist

Complete this sequence before generating the first salary:

1. Vendor Super Admin creates and activates the company.
2. Company Admin verifies timezone, payroll week/month rules, features,
   branches, locations, departments, holidays, and shifts.
3. Company Admin creates salary structures if the company uses them.
4. HR creates employees with joining date, salary type, department/location,
   and salary-structure assignment where required.
5. Company Admin creates user accounts and assigns roles/scopes.
6. Payroll Manager records effective salary history.
7. Payroll/HR collects tax declarations, investment proof and benefit
   elections when enabled; a qualified reviewer approves statutory rules.
8. Attendance Manager completes and approves attendance, OT, late hours,
   leave, LOP, and regularization.
9. Accountant/Payroll Manager verifies advances and manual deductions.
10. Payroll Manager runs **Salary Calculation** preview.
11. Resolve every preview warning, especially changed advance balance,
    missing attendance, missing salary, and statutory readiness.
12. Generate payroll.
13. A separate authorized person approves payroll where staffing permits.
14. Accountant creates the bank batch/marks paid and reconciles the ledger.
15. Payroll Manager generates payslips and reviewed compliance artifacts.
16. Management reviews reports; vendor monitoring verifies backups and health.

If an advance balance changes after preview, refresh the preview and generate
again. Never work around this protection because it prevents stale deductions.

## 10. Recommended operating cycle

### Daily

- HR maintains joiners, exits, and employee changes.
- Attendance Managers clear missing attendance, OT, late, leave, and punch
  exceptions.
- Accountants record approved advances and deductions before payroll cutoff.
- Company Admin reviews failed jobs and tenant health.

### Payroll cutoff

1. HR confirms employee master data.
2. Attendance Manager clears attendance exceptions.
3. Payroll Manager runs preview and resolves readiness failures.
4. Payroll Manager generates and submits payroll for approval.
5. Accountant processes payment and ledger reconciliation.
6. Payslips and reports are generated from the final approved order/data.

### Monthly vendor operations

- review company validity/subscription expiry;
- review migration, worker, backup, and replication health;
- verify encrypted company and control-database backups;
- review vendor sessions and immutable audit logs;
- keep optional external capabilities blocked until their release evidence is
  complete.

## 11. Troubleshooting startup

### PostgreSQL is not responding

```bash
brew services restart postgresql@16
pg_isready -h 127.0.0.1 -p 5432
tail -n 100 /opt/homebrew/var/log/postgresql@16.log
```

### Redis is not responding

```bash
brew services restart redis
redis-cli ping
```

### A column does not exist

Apply the schemas/migrations, then restart API and worker:

```bash
cd backend
npm run control:schema:ensure
npm run tenant:migrate:all
```

### Company cannot log in

Check in the Admin Portal:

- company status is Active;
- validity has not expired;
- subscription is Trial or Active and not expired;
- tenant migration status is Current;
- the user belongs to that company's database;
- the correct company was selected at login.

### `payroll_default` appears

The current application must not use a default tenant. Confirm the latest code
is running and restart API/worker. Runtime company access must resolve through
`payroll_control`.

### Admin Portal CORS error

Include both `http://localhost:5174` and `http://127.0.0.1:5174` in local
`CORS_ORIGIN`, then restart the backend.

## 12. Production startup

Use the production deployment checklist and secret manager. The essential
order is:

```bash
cd backend
npm ci
npm run build
npm run test:saas-architecture
npm run control:schema:ensure
npm run tenant:migrate:all
npm run start
```

Start the worker as a separate production process:

```bash
cd backend
npm run worker
```

Build and serve `frontend` and `admin-portal` behind HTTPS. Do not expose
database URLs, R2 credentials, encryption keys, vendor secrets, or environment
files to either browser application.

## Related detailed guides

- [Local development](./LOCAL_DEVELOPMENT.md)
- [Database commands](../database/DATABASE_COMMANDS.md)
- [Clear all databases and start from scratch](../database/CLEAR_ALL_DATABASES_AND_START_FROM_SCRATCH.md)
- [Role and permission matrix](../saas/ROLE_HIERARCHY_AND_PERMISSION_MATRIX.md)
- [Vendor company control](../saas/VENDOR_COMPANY_CONTROL.md)
- [Production deployment](../operations/PRODUCTION_DEPLOYMENT_CHECKLIST.md)
- [Production integrations](../integrations/PRODUCTION_INTEGRATIONS.md)
