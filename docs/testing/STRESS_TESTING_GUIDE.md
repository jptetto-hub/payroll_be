# Stress Testing Guide

Run load tests only against an isolated staging company populated with
representative weekly/monthly employees, attendance, payroll and report data.
Use a company Admin token; a vendor support session is not a load-test identity.

## Install and prepare

```bash
brew install k6
cd backend
npm run build
npm run seed:load
```

Obtain an Admin bearer token from the selected staging company and keep the
worker running. Begin with read-only tests:

```bash
BASE_URL=http://127.0.0.1:5003 \
ADMIN_TOKEN='company-admin-token' \
USER_TOKEN='employee-token' \
REPORT_FROM=2026-07-01 \
REPORT_TO=2026-07-31 \
STRESS_VUS=5 \
STRESS_DURATION=30s \
MAX_P95_MS=1000 \
npm run stress:read-apis
```

Focused payroll-list test:

```bash
BASE_URL=http://127.0.0.1:5003 \
ADMIN_TOKEN='company-admin-token' \
STRESS_VUS=10 \
STRESS_DURATION=30s \
npm run stress:payroll
```

## Scheduler contract and load

The scheduler start endpoint creates work. Test it only after taking a verified
recovery point and keep iterations very low:

```bash
COMPANY_SLUG=staging-company \
BASE_URL=http://127.0.0.1:5003 \
ADMIN_PHONE=9000000000 \
ADMIN_PASSWORD='secret' \
ADMIN_OTP=123456 \
RUN_SCHEDULER=true \
npm run test:scheduler
```

```bash
BASE_URL=http://127.0.0.1:5003 \
ADMIN_TOKEN='company-admin-token' \
STRESS_VUS=1 \
STRESS_ITERATIONS=1 \
npm run stress:scheduler-start
```

Do not repeatedly load-test payroll generation, recalculation, cancellation,
restore, cleanup, permission updates or company lifecycle endpoints.

## Pass criteria

- Error rate is below 1% and no response is a timeout or HTTP 500.
- Read API p95 is within the agreed target under expected concurrency.
- Database connection pools remain below capacity and replication lag stays
  within the operational objective.
- Queue depth returns to normal, failed jobs are explainable, and no tenant job
  is processed in a different company database.
- Payroll totals and row counts before and after read-only tests are unchanged.

Increase users in small stages and capture API, PostgreSQL, Redis, worker and
per-company health metrics for each run. Production capacity is approved from
measured evidence, not from a local-machine result.
