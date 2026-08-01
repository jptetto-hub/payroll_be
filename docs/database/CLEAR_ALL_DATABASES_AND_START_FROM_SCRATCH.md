# Clear All Databases and Start From Scratch

This guide performs a complete local factory reset of the payroll platform.
It removes the central control database and every company database, then
recreates an empty platform ready for a new root vendor Super Admin and new
companies.

## What this reset deletes

- `payroll_control`;
- every database named `payroll_<company_slug>`;
- any old `payroll_default` database;
- all vendor Super Admin accounts and MFA state;
- all company records, subscriptions, assignments, release gates, and audits;
- all employees, company users, roles, settings, attendance, advances,
  payroll, payslips, ledgers, reports, and tenant audit logs;
- local payroll sessions, caches, and queued jobs when the Redis cleanup step
  is used.

This cannot be undone unless a backup exists.

The procedure does **not** delete source code, `node_modules`, `.env`,
`.env.local`, PostgreSQL itself, Redis itself, or Cloudflare R2 backup objects.

## 1. Confirm this is a local environment

Do not use this procedure on production or a shared PostgreSQL server.

Check the configured database host without sharing the password:

```bash
cd backend
node -e '
require("dotenv").config();
require("dotenv").config({ path: ".env.local", override: true });
const value = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
if (!value) throw new Error("DATABASE_ADMIN_URL is missing");
const url = new URL(value);
console.log({ host: url.hostname, port: url.port || "5432", database: url.pathname.slice(1), user: url.username });
'
```

Continue only when the host is `127.0.0.1` or `localhost` and the maintenance
database is normally `postgres`.

## 2. Stop every application process

Stop these terminals/processes before deleting databases:

- backend API (`npm run dev` or `npm run start`);
- backend worker (`npm run dev:worker` or `npm run worker`);
- payroll frontend;
- Admin Portal.

In development terminals, press `Ctrl+C`. Confirm ports are free if needed:

```bash
lsof -nP -iTCP:5003 -sTCP:LISTEN
lsof -nP -iTCP:5173 -sTCP:LISTEN
lsof -nP -iTCP:5174 -sTCP:LISTEN
```

PostgreSQL and Redis should remain running:

```bash
brew services start postgresql@16
brew services start redis
pg_isready -h 127.0.0.1 -p 5432
redis-cli ping
```

## 3. List every database before deletion

Use the PostgreSQL administrator from `DATABASE_ADMIN_URL`. These local
examples use user `postgres`, password `postgres`.

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d postgres \
  -c "SELECT datname FROM pg_database WHERE datname LIKE 'payroll\_%' ESCAPE '\\' ORDER BY datname;"
```

Expected targets look similar to:

```text
payroll_control
payroll_acme_hydro
payroll_example_company
```

Do not continue if the query contains a database that must be preserved.

If `payroll_control` exists, list its registered companies as a second check:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -c "SELECT slug, name, database_name, status FROM platform_companies ORDER BY name;"
```

If PostgreSQL reports `database "payroll_control" does not exist`, the control
database has already been removed or has not been initialized yet. This is not
a PostgreSQL service failure. Skip this optional company-list query. After the
remaining cleanup checks, continue to [Recreate an empty control database](#8-recreate-an-empty-control-database).

## 4. Back up anything that must be recoverable

Skip this step only when permanent deletion is intentional.

Back up the control database:

```bash
PGPASSWORD=postgres pg_dump \
  -h 127.0.0.1 -p 5432 -U postgres \
  --format=custom --file=payroll_control_before_reset.dump payroll_control
```

Back up each required company by its exact database name:

```bash
PGPASSWORD=postgres pg_dump \
  -h 127.0.0.1 -p 5432 -U postgres \
  --format=custom --file=payroll_example_before_reset.dump payroll_example_company
```

Store backup files outside the project repository and verify them before
deletion.

## 5. Delete the control and all company databases

The following command selects only non-template databases whose names begin
with `payroll_`, prints each target, and deletes it using PostgreSQL's force
disconnect option:

```bash
set -euo pipefail

PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d postgres -Atc \
  "SELECT datname FROM pg_database WHERE datname LIKE 'payroll\_%' ESCAPE '\\' AND datistemplate = false ORDER BY datname" |
while IFS= read -r payroll_db; do
  [ -n "$payroll_db" ] || continue
  echo "Deleting database: $payroll_db"
  PGPASSWORD=postgres dropdb --force --if-exists \
    -h 127.0.0.1 -p 5432 -U postgres "$payroll_db"
done
```

This includes `payroll_control`, all companies, and `payroll_default` if it
exists. It does not touch `postgres`, `template0`, `template1`, or databases
with unrelated names.

### If PostgreSQL says `role "jp" does not exist`

The command was attempted without an explicit database user. Always include:

```text
-U postgres
```

and, for the documented local password, prefix the command with:

```text
PGPASSWORD=postgres
```

If the user in `backend/.env.local` is not `postgres`, replace both values
with the administrator username/password from `DATABASE_ADMIN_URL`.

### If PostgreSQL reports active connections

Confirm API and worker are stopped, then rerun the command. `dropdb --force`
disconnects remaining local sessions, but applications must stay stopped so
they do not reconnect while reset is in progress.

## 6. Verify that every payroll database is gone

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d postgres \
  -c "SELECT datname FROM pg_database WHERE datname LIKE 'payroll\_%' ESCAPE '\\' ORDER BY datname;"
```

The query must return zero rows.

Do not proceed if a `payroll_...` database remains. Resolve and delete the
exact remaining target first.

## 7. Clear stale payroll Redis data

Do this while API and worker remain stopped.

If this local Redis database is dedicated only to this payroll application,
the simplest complete reset is:

```bash
redis-cli FLUSHDB
```

If Redis is shared with another local application, do **not** use `FLUSHDB`.
Delete only payroll-owned key prefixes:

```bash
for redis_pattern in \
  'tenant:*' \
  'auth:session:*' \
  'bull:payroll-scheduler:*' \
  'bull:payslip-generation:*' \
  'platform:control-backup:*' \
  'maintenance:system-restart-status'
do
  redis-cli --scan --pattern "$redis_pattern" |
  while IFS= read -r redis_key; do
    [ -n "$redis_key" ] || continue
    redis-cli DEL "$redis_key" >/dev/null
  done
done
```

This removes expired company sessions, cache values, and queued jobs that
refer to databases that no longer exist.

## 8. Recreate an empty control database

The backend can create the control database automatically, but running the
explicit command makes verification clearer:

```bash
cd backend
npm run control:schema:ensure
```

Run this command from the repository root as `cd backend && npm run
control:schema:ensure`, or run `npm run control:schema:ensure` when the current
directory is already `backend`. The command creates `payroll_control` when it
does not exist and then creates the control-plane tables.

Expected output:

```text
Control database schema is current
```

Verify that the platform is empty:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -c "SELECT COUNT(*) AS platform_users FROM platform_users; SELECT COUNT(*) AS companies FROM platform_companies;"
```

Both counts must be `0`.

## 9. Start the application again

Use four terminals.

Terminal 1:

```bash
cd backend
npm run dev
```

Terminal 2:

```bash
cd backend
npm run dev:worker
```

Terminal 3:

```bash
cd frontend
npm run dev
```

Terminal 4:

```bash
cd admin-portal
npm run dev
```

Verify health:

```bash
curl http://127.0.0.1:5003/api/health
curl http://127.0.0.1:5003/api/health/db
curl http://127.0.0.1:5003/api/health/redis
```

## 10. Initialize the new platform

1. Open `http://127.0.0.1:5174`.
2. The one-time **Initialize Platform** page should appear.
3. Create the new root vendor Super Admin.
4. Sign in and complete MFA.
5. Create the first company and its first Company Admin.
6. Open `http://127.0.0.1:5173` and sign in to that company.

Do not run `npm run platform:bootstrap`; it no longer exists. Do not use
`npm run prisma:seed` for platform initialization or first-user creation.

## 11. Final clean-start checks

- Admin Portal setup status shows one initialized platform owner after setup.
- Admin Portal lists only newly created companies.
- No default company appears automatically.
- No request attempts to connect to `payroll_default`.
- Each newly created company has its own `payroll_<slug>` database.
- Company users can access only their own company.
- Company Admin completes MFA and cannot see backup/vendor controls.
- Vendor enters a company only through an audited support session.
- Tenant migration and health status are Current/Healthy.

## Commands that do not perform a complete reset

`npm run db:clear` truncates business data in one explicitly selected tenant.
It does not remove the company database, control registry, vendor accounts,
subscriptions, or other companies.

Dropping only `payroll_control` leaves orphaned company databases. Dropping
only company databases leaves stale control records. For a real factory reset,
delete every `payroll_...` database using the complete procedure above.

Cloudflare R2 backups are intentionally preserved. If a new company reuses an
old slug, review its backup prefix before enabling automatic backup or restore.
Remote backup deletion must be a separate approved vendor operation.

## Related guides

- [Application startup and all-role guide](../getting-started/APPLICATION_STARTUP_AND_ALL_ROLE_GUIDE.md)
- [Database command reference](./DATABASE_COMMANDS.md)
- [Backup and restore](./BACKUP_RESTORE_PLAN.md)
- [Vendor company control](../saas/VENDOR_COMPANY_CONTROL.md)
