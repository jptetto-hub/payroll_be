# Backend Documentation

Use this page as the documentation entry point. Each document has one clear
purpose; historical implementation notes and duplicate runbooks have been
removed.

## Start here

| Document | Use it for |
| --- | --- |
| [Application startup and all-role guide](./getting-started/APPLICATION_STARTUP_AND_ALL_ROLE_GUIDE.md) | Start the complete platform, initialize the first company, assign every role, and run payroll operations. |
| [Local development](./getting-started/LOCAL_DEVELOPMENT.md) | Install, configure, and run PostgreSQL, Redis, API, worker, payroll frontend, and Admin Portal locally. |
| [Database commands](./database/DATABASE_COMMANDS.md) | Inspect, reset, migrate, back up, restore, and troubleshoot local company databases. |
| [SaaS product foundation](./saas/SAAS_PRODUCT_FOUNDATION.md) | Understand control-plane and company-database boundaries. |
| [Vendor company control](./saas/VENDOR_COMPANY_CONTROL.md) | Initialize the platform, create companies, assign owners, and control validity. |
| [Implementation status](./saas/IMPLEMENTATION_STATUS.md) | See implemented controls and external/legal release gates. |
| [Requested scope traceability](./saas/REQUESTED_SCOPE_TRACEABILITY.md) | Map every agreed keep, improve, remove and architecture decision to implementation status. |

## Database and recovery

| Document | Use it for |
| --- | --- |
| [Database commands](./database/DATABASE_COMMANDS.md) | Safe local PostgreSQL and Prisma command reference. |
| [Clear all databases and start over](./database/CLEAR_ALL_DATABASES_AND_START_FROM_SCRATCH.md) | Permanently reset local control/company databases, clear stale payroll Redis data, and initialize a fresh platform. |
| [Backup and restore](./database/BACKUP_RESTORE_PLAN.md) | Local and Cloudflare R2 backup, restore, retention, and disaster recovery. |
| [PostgreSQL HA and PITR](../../deploy/postgresql/README.md) | Configure cluster replication, WAL archiving and recovery drills. |

## SaaS and organization

| Document | Use it for |
| --- | --- |
| [SaaS product foundation](./saas/SAAS_PRODUCT_FOUNDATION.md) | Product boundaries and tenant isolation. |
| [Tenant provisioning](./saas/TENANT_PROVISIONING_RUNBOOK.md) | Create and validate a new company tenant. |
| [Vendor company control](./saas/VENDOR_COMPANY_CONTROL.md) | Platform Super Admin and company lifecycle workflow. |
| [Role hierarchy](./saas/ROLE_HIERARCHY_AND_PERMISSION_MATRIX.md) | Default roles, responsibilities, and permissions. |
| [Salary and feature policy](./saas/SALARY_STRUCTURE_AND_FEATURE_POLICY.md) | Salary structures, advance toggle, and attendance modes. |
| [Enterprise work allocation](./saas/ENTERPRISE_WORK_ALLOCATION_MODEL.md) | Split HR, attendance, payroll, and finance work at scale. |

## Operations

| Document | Use it for |
| --- | --- |
| [Production deployment](./operations/PRODUCTION_DEPLOYMENT_CHECKLIST.md) | Production environment, build, migration, startup, and release checks. |
| [Observability](./operations/OBSERVABILITY.md) | Logs, health endpoints, Sentry, worker heartbeat, and alerts. |
| [Timezone policy](./operations/TIMEZONE_POLICY.md) | Timestamp, business-date, and scheduler timezone rules. |
| [Production integrations](./integrations/PRODUCTION_INTEGRATIONS.md) | Biometric and billing contracts plus bank, Books/Expense/People/Analytics, WhatsApp, statutory and provider release responsibilities. |

## Testing, performance, and security

| Document | Use it for |
| --- | --- |
| [Backend testing](./testing/BACKEND_TESTING_GUIDE.md) | Quick safe-test commands. |
| [Production release gate](./testing/PRODUCTION_TESTING_RELEASE_GATE.md) | Full pre-release test sequence and decision criteria. |
| [Stress testing](./testing/STRESS_TESTING_GUIDE.md) | k6 load tests, thresholds, and safe tuning. |
| [Partitioning strategy](./performance/PARTITIONING_STRATEGY.md) | Future high-volume PostgreSQL partitioning. |
| [Security hardening](./security/SECURITY_HARDENING.md) | Required production security controls. |

## Other application documentation

- [Admin Portal README](../../admin-portal/README.md)
- [Platform ownership model](../../admin-portal/docs/PLATFORM_OWNERSHIP_MODEL.md)
- [Frontend README](../../frontend/README.md)
- [Oracle deployment runbook](../../deploy/oracle-always-free/README.md)

## Source-of-truth rule

When instructions conflict, use this order:

1. Current source code and `package.json` scripts.
2. `docs/database/DATABASE_COMMANDS.md` for database operations.
3. `docs/operations/PRODUCTION_DEPLOYMENT_CHECKLIST.md` for production.
4. Other topic-specific documents in this index.
