# Local Database Command Reference

This is the authoritative command guide for the local multi-company database
setup. Local examples assume PostgreSQL user `postgres`, password `postgres`,
host `127.0.0.1`, and port `5432`. Replace those values when your installation
differs.

## Database responsibilities

| Database | Contains | Created by |
| --- | --- | --- |
| `payroll_control` | Platform Super Admins, company registry, database mappings, ownership assignments, validity, and activation state | Backend on first Admin Portal access |
| `payroll_<company_slug>` | One company's employees, attendance, advances, payroll, payslips, settings, roles, and audit records | Admin Portal company provisioning |
| `postgres` | PostgreSQL maintenance database; no payroll business data | PostgreSQL installation |

The browser never receives company database URLs. The backend resolves the
selected company through `payroll_control` and connects server-side.

## Command purpose

| Command | Purpose | When to use |
| --- | --- | --- |
| `npm run prisma:generate` | Regenerate Prisma Client from the schema. | After changing the Prisma schema or installing dependencies. |
| `npx prisma validate` | Validate Prisma schema and datasource configuration. | Before migrations and builds. |
| `npm run prisma:migrate` | Create/apply a development migration. | Development only, against one explicitly selected tenant database. |
| `npx prisma migrate deploy` | Apply committed migrations without creating new ones. | Provisioning and production deployment for each tenant database. |
| `npm run prisma:studio` | Open Prisma's database browser. | Local inspection of the database selected by `DATABASE_URL`. |
| `npm run prisma:seed` | Reconcile tenant roles, permissions and settings without creating any user. | Development or controlled tenant repair only; never normal onboarding. |
| `npm run control:schema:ensure` | Create or evolve central control-plane tables safely. | Before tenant migrations during deployment. |
| `npm run tenant:migrate:status` | Check Prisma migration status for every company registered in `payroll_control`. | Read-only tenant migration verification. |
| `npm run tenant:migrate:all` | Apply committed migrations to every registered company and update schema tracking. | Deployment after the control database is available. |
| `npm run db:backup` | Create a verified local custom-format dump. | One explicitly selected company database. |
| `npm run db:restore` | Restore a local custom-format dump. | Approved recovery of one explicitly selected company database. |
| `npm run db:backup:r2` | Upload a tenant-prefixed Cloudflare R2 backup. | One company per invocation with exact URL and slug. |
| `npm run db:backup:control:r2` | Back up the platform control database separately. | Scheduled vendor operation. |
| `npm run db:verify:r2` | Restore an encrypted R2 object into a temporary database and validate it. | Automatic after backup and before relying on a restore point. |
| `npm run db:verify:control:r2` | Restore the latest encrypted control backup into a temporary database and validate it. | Automatic after a scheduled control backup and during recovery drills. |
| `npm run db:restore:r2` | Restore a tenant-prefixed R2 backup. | Approved recovery when object prefix and target company agree. |
| `npm run db:clear` | Truncate business tables without dropping the schema. | Exceptional maintenance for the exact tenant explicitly selected by `DATABASE_URL`; prefer the authenticated tenant maintenance screen. |

Backend tests are documented separately in
[Backend testing](../testing/BACKEND_TESTING_GUIDE.md) and the
[Production release gate](../testing/PRODUCTION_TESTING_RELEASE_GATE.md).

## Service checks

```bash
pg_isready -h 127.0.0.1 -p 5432
redis-cli ping
```

If PostgreSQL is stopped:

```bash
brew services start postgresql@16
```

If Redis is stopped:

```bash
brew services start redis
```

## Connect with psql

Connect to the PostgreSQL maintenance database:

```bash
PGPASSWORD=postgres psql -h 127.0.0.1 -p 5432 -U postgres -d postgres
```

Connect to the platform control database:

```bash
PGPASSWORD=postgres psql -h 127.0.0.1 -p 5432 -U postgres -d payroll_control
```

Exit `psql` with `\q`.

## List databases and companies

List payroll databases:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d postgres \
  -c "SELECT datname FROM pg_database WHERE datname LIKE 'payroll\_%' ESCAPE '\\' ORDER BY datname;"
```

List the company registry:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -c "SELECT slug, name, database_name, status, validity_plan, valid_until FROM platform_companies ORDER BY name;"
```

List platform Super Admins without password hashes:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -c "SELECT id, name, email, phone, is_root, status, created_at FROM platform_users ORDER BY created_at;"
```

## Complete local reset

This permanently deletes the control database and every company database.
All platform users, company registrations, employees, attendance, payroll,
settings, and audit history are lost unless backed up.

1. Stop the API and worker.
2. Run the read-only list command above and verify every target.
3. Back up any database that must be recoverable.
4. Run:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d postgres -Atc \
  "SELECT datname FROM pg_database WHERE datname LIKE 'payroll\_%' ESCAPE '\\' AND datistemplate = false ORDER BY datname" |
while IFS= read -r payroll_db; do
  [ -n "$payroll_db" ] || continue
  PGPASSWORD=postgres dropdb --force --if-exists \
    -h 127.0.0.1 -p 5432 -U postgres "$payroll_db"
done
```

After the reset:

```bash
cd backend
npm run dev
```

```bash
cd admin-portal
npm run dev
```

Open `http://127.0.0.1:5174`, create the first root Super Admin, and then
create companies. No CLI bootstrap or tenant identity seed is required.

## Reset only the platform control plane

Dropping only `payroll_control` removes platform users and company registry
records but leaves company databases on disk. Those orphaned databases will
not appear in either application until they are deliberately re-registered or
removed.

```bash
PGPASSWORD=postgres dropdb --force --if-exists \
  -h 127.0.0.1 -p 5432 -U postgres payroll_control
```

Use this only when preserving the company databases is intentional.

## Delete one company locally

First retrieve and verify the exact database name:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -c "SELECT id, slug, name, database_name, status FROM platform_companies ORDER BY name;"
```

Stop the API and worker, back up the company, and replace the example values:

```bash
PGPASSWORD=postgres dropdb --force --if-exists \
  -h 127.0.0.1 -p 5432 -U postgres payroll_example_company
```

Only after the database deletion succeeds, remove its registry record:

```bash
PGPASSWORD=postgres psql \
  -h 127.0.0.1 -p 5432 -U postgres -d payroll_control \
  -v ON_ERROR_STOP=1 \
  -c "DELETE FROM platform_companies WHERE slug = 'example-company';"
```

The ownership assignment rows are removed automatically by the foreign-key
cascade. This deletion is not recoverable without a backup.

## Prisma commands

Generate and validate the Prisma client:

```bash
cd backend
npm run prisma:generate
npx prisma validate
```

Admin Portal company provisioning automatically runs `prisma migrate deploy`
against the new company database.

Check every registered company without copying database credentials:

```bash
cd backend
npm run tenant:migrate:status
```

To check only one registered company:

```bash
COMPANY_SLUG="example-company" npm run tenant:migrate:status
```

Do not use bare `npx prisma migrate status` for the multi-company platform.
It reads the maintenance `DATABASE_URL` and does not know which company was
selected in the application. The tenant-aware command resolves each exact
database from `payroll_control`.

For all existing companies during deployment:

```bash
cd backend
npm run control:schema:ensure
npm run tenant:migrate:all
```

To deploy pending migrations to one existing company, supply its exact URL:

```bash
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
READ_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
PRISMA_CONFIG_USE_ENV_ONLY=true \
npx prisma migrate deploy
```

Use `npm run prisma:migrate` only while creating a new development migration
against a selected development company database. Never use it as the
production deployment command.

`npm run prisma:seed` reconciles tenant roles, permissions and settings. It
does not create a company Admin or vendor identity. It is not part of normal
company onboarding because provisioning creates the first company Admin.

## Local backup of one company

The backup scripts prefer `DATABASE_ADMIN_URL`. Override it with the exact
company URL so the maintenance `postgres` database is never backed up by
mistake:

```bash
cd backend
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
npm run db:backup
```

The verified dump and SHA-256 file are written below `backend/backups/`.

## Local restore of one company

Stop the API and worker, confirm the target database, then run:

```bash
cd backend
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
CONFIRM_DB_RESTORE=RESTORE_DATABASE \
npm run db:restore -- backups/payroll_backup_YYYYMMDD_HHMMSS.dump
```

The restore command creates a pre-restore safety backup unless
`SKIP_PRE_RESTORE_BACKUP=true` is explicitly provided.

## Cloudflare R2 backup and restore

Every R2 command must receive both the exact company database URL and company
slug:

```bash
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
R2_TENANT_SLUG=example-company \
R2_BACKUP_ENCRYPTION_KEY="<secret-manager-value>" \
npm run db:backup:r2
```

Restore only from an object inside the same company prefix:

```bash
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_example_company" \
R2_TENANT_SLUG=example-company \
CONFIRM_DB_RESTORE=RESTORE_DATABASE \
npm run db:restore:r2 -- companies/example-company/daily/payroll_YYYY-MM-DD_HH-mm-ss.sql.gz.enc
```

See [Backup and restore](./BACKUP_RESTORE_PLAN.md) for retention, production
approval, encryption, and disaster-recovery policy.

## Common errors

### `role "jp" does not exist`

The PostgreSQL command used the macOS username because `-U postgres` was
missing. Always include `-h 127.0.0.1 -U postgres`, or use a complete database
URL.

### Database is being accessed by other users

Stop the API and worker. `dropdb --force` terminates remaining connections.

### `database "payroll_control" does not exist`

Start the backend and open the Admin Portal. The backend creates the control
database and schema when the PostgreSQL user has `CREATEDB` permission.

### A removed company still appears

Query `platform_companies` in `payroll_control`. The payroll app has no default
company fallback; any visible company is still registered in the control
database or cached by an old running backend process. Restart the updated API
after correcting the control record.
