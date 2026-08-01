# Local Development

This project uses local PostgreSQL and Redis. Supabase and Docker are not
required for the normal local workflow.

## Applications and ports

| Service | Folder | Default URL |
| --- | --- | --- |
| Payroll API | `backend` | `http://127.0.0.1:5003` |
| Payroll frontend | `frontend` | `http://127.0.0.1:5173` |
| Vendor Admin Portal | `admin-portal` | `http://127.0.0.1:5174` |
| PostgreSQL | Homebrew service | `127.0.0.1:5432` |
| Redis | Homebrew service | `127.0.0.1:6379` |

## First installation

Install and start the local services:

```bash
brew install postgresql@16 redis
brew services start postgresql@16
brew services start redis
```

Confirm they are reachable:

```bash
pg_isready -h 127.0.0.1 -p 5432
redis-cli ping
```

Install application dependencies:

```bash
cd backend
npm install

cd ../frontend
npm install

cd ../admin-portal
npm install
```

## Required backend configuration

Keep local secrets in `backend/.env.local`. At minimum, configure:

```dotenv
PORT=5003
CONTROL_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/payroll_control"
DATABASE_ADMIN_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres"
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres"
CORS_ORIGIN="http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
JWT_SECRET="replace-with-a-long-local-secret"
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
```

Keep `frontend/.env` set to `VITE_API_BASE_URL=/api` for local development.
Vite proxies `/api` to `http://127.0.0.1:5003`, keeping the browser and session
cookie on one host. Do not mix a `127.0.0.1` frontend URL with a `localhost`
API URL (or the reverse), because the browser may reject the tenant session
cookie.

`DATABASE_ADMIN_URL` must point to a PostgreSQL database such as `postgres`
whose user can create company databases. `DATABASE_URL` is a Prisma CLI
maintenance connection only. Runtime requests and jobs resolve the company
database from `payroll_control`; no default-company setting is used.

Use `npm run tenant:migrate:status` to inspect company migrations. A bare
`npx prisma migrate status` checks only the maintenance `DATABASE_URL`, not the
company selected in the payroll application.

## Start the application

Use separate terminals:

```bash
cd backend
npm run dev
```

```bash
cd backend
npm run dev:worker
```

```bash
cd frontend
npm run dev
```

```bash
cd admin-portal
npm run dev
```

The worker is optional for basic login and page development, but required for
queued payroll, payslip, scheduler, and automatic backup jobs.

## First-run platform setup

Open `http://127.0.0.1:5174`.

1. The backend automatically creates the control database schema.
2. If no platform user exists, the Admin Portal displays **Initialize Platform**.
3. Create the root platform Super Admin.
4. Sign in to the Admin Portal.
5. Create the first company and its first company Admin.
6. Open `http://127.0.0.1:5173`, select that company, and sign in.

The worker discovers active companies from the control database and schedules
jobs with an explicit tenant slug. A job without tenant context fails closed.
The seed command reconciles tenant reference data only; it never creates a
company, customer Admin, or vendor identity.

## Normal daily startup

After the first setup, start PostgreSQL, Redis, backend, worker, frontend, and
Admin Portal. The first-run setup screen does not return while a platform user
exists.

For reset, migration, inspection, backup, and restore commands, use the
[database command reference](../database/DATABASE_COMMANDS.md).
