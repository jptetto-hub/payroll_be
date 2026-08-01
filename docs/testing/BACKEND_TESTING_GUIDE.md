# Backend Testing Guide

## Static and build checks

These do not modify company data:

```bash
npm run build
npm run test:saas-architecture
npx prisma validate
```

Build the other applications separately:

```bash
cd ../frontend && npm run build
cd ../admin-portal && npm run build
```

## Non-destructive API checks

Start the API and provide an existing company Admin and employee account. An
Admin with MFA enabled must include the current OTP.

```bash
COMPANY_SLUG=acme \
BASE_URL=http://127.0.0.1:5003 \
ADMIN_PHONE=9000000000 \
ADMIN_PASSWORD='secret' \
ADMIN_OTP=123456 \
EMPLOYEE_PHONE=9111111111 \
EMPLOYEE_PASSWORD='secret' \
npm run test:all-safe
```

The safe runner verifies public health, tenant selection, login, own-data
access, Admin access, backup denial for company Admin, and architecture
boundaries. It does not generate payroll or edit employee records.

Set `SECOND_COMPANY_SLUG` to verify that credentials from the first company are
rejected by a different company database.

## Mutating business-flow checks

Legacy flow scripts create or update clearly marked staging data. Run them only
against a disposable staging company and only after reviewing their fixture IDs:

```bash
RUN_MUTATING_FLOW_TESTS=true npm run test:all-safe
```

Never run payroll-generation, restore, cleanup or stress scripts against a
production company without an approved change window and a verified recovery
point.
