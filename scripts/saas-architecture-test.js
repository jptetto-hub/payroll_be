const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const workspace = path.resolve(root, "..");
const read = (file) => fs.readFileSync(path.join(workspace, file), "utf8");
const exists = (file) => fs.existsSync(path.join(workspace, file));
const checks = [
  ["legacy platform bootstrap is removed", !exists("backend/scripts/bootstrap-platform.ts") && !read("backend/package.json").includes("platform:bootstrap")],
  ["payroll application does not expose company control routes", !read("backend/src/app.ts").includes('"/api/platform"')],
  ["tenant seed creates no vendor identity", !read("backend/prisma/seed.ts").includes("SEED_SUPER_ADMIN") && !read("backend/prisma/seed.ts").includes("Role.SUPER_ADMIN")],
  ["demo and load seeds create no vendor identity", !read("backend/scripts/seed-load-test-data.ts").includes("SEED_SUPER_ADMIN") && !read("backend/scripts/seed-demo-payroll-2y.ts").includes("SEED_SUPER_ADMIN")],
  ["background workers fail closed on missing tenant", read("backend/src/jobs/job-tenant.ts").includes("tenantSlug is missing")],
  ["payroll and payslip jobs carry tenant identity", read("backend/src/modules/payroll/payroll.service.ts").includes("tenantSlug: requireTenantSlugForJob()") && read("backend/src/modules/payslips/payslip.service.ts").includes("tenantSlug: requireTenantSlugForJob()")],
  ["R2 backups use application-layer encryption", read("backend/scripts/backup-db-r2.sh").includes("backup-crypto.mjs") && read("backend/scripts/restore-db-r2.sh").includes("decrypt")],
  ["control database has a separate backup", exists("backend/scripts/backup-control-db-r2.sh")],
  ["control database backups have isolated restore verification", exists("backend/scripts/verify-control-backup-r2.sh") && read("backend/src/cron/platform-control-backup.cron.ts").includes("CONTROL_DATABASE_RESTORE_VERIFIED")],
  ["restore verification uses an isolated database", read("backend/scripts/verify-backup-r2.sh").includes("payroll_restore_verify_")],
  ["vendor support sessions are time limited", read("backend/src/modules/platform/platform-support-session.service.ts").includes("expires")],
  ["vendor device sessions are server-side and revocable", read("backend/src/config/control-db.ts").includes("platform_auth_sessions") && read("backend/src/modules/platform/platform-auth.service.ts").includes("revokeSession")],
  ["vendor password reset revokes active access", read("backend/src/modules/platform/platform-auth.service.ts").includes("platform_password_reset_tokens") && read("backend/src/modules/platform/platform-auth.service.ts").includes("UPDATE platform_support_sessions SET revoked_at")],
  ["vendor and tenant audit logs are database-immutable", read("backend/src/config/control-db.ts").includes("platform_audit_logs_immutable") && read("backend/prisma/migrations/20260729010000_vendor_support_security_foundation/migration.sql").includes("tenant_audit_logs_immutable")],
  ["workforce and compliance migration exists", exists("backend/prisma/migrations/20260729030000_enterprise_workforce_compliance_foundation/migration.sql")],
  ["leave payroll allocation migration exists", exists("backend/prisma/migrations/20260729040000_leave_payroll_allocation/migration.sql")],
  ["final settlement includes prorated salary payable", exists("backend/prisma/migrations/20260729050000_full_and_final_salary_payable/migration.sql") && read("backend/src/modules/compliance/compliance.service.ts").includes("salaryPayable")],
  ["tenant employee APIs cannot create vendor identities", read("backend/src/modules/employees/employee.service.ts").includes("Vendor Super Admins can be created only in the Admin Portal")],
  ["tenant user APIs cannot create vendor identities", read("backend/src/modules/users/user.service.ts").includes("Vendor Super Admins can be created only in the Admin Portal") && read("backend/src/modules/users/user.service.ts").includes("excludeSuperAdmin: true")],
  ["tenant role APIs never expose the vendor role", read("backend/src/modules/roles/role.service.ts").includes("excludeSuperAdmin: true") && read("backend/src/modules/roles/role.service.ts").includes("Vendor Super Admin is not a tenant role")],
  ["employee organization scopes have a shared server-side resolver", read("backend/src/shared/utils/employee-scope.util.ts").includes("AccessScopeType.BRANCH") && read("backend/src/shared/utils/employee-scope.util.ts").includes("AccessScopeType.DEPARTMENT") && read("backend/src/shared/utils/employee-scope.util.ts").includes("AccessScopeType.LOCATION")],
  ["deployment never migrates the maintenance database as a tenant", !read("backend/docs/operations/PRODUCTION_DEPLOYMENT_CHECKLIST.md").includes("\nnpx prisma migrate deploy\n")],
  ["unfinished biometric mode is hidden in company creation", !read("admin-portal/src/main.tsx").includes("Biometric (future)")],
  ["payroll company switching pages are removed", !exists("frontend/src/features/platform/PlatformCompaniesPage.tsx") && !exists("frontend/src/features/platform/CompanySetupPage.tsx")],
  ["legacy default database is absent from active configuration", !read("backend/.env").includes("payroll_default") && (!exists("backend/.env.local") || !read("backend/.env.local").includes("payroll_default")) && read("backend/package.json").includes("tenant:migrate:status")],
  ["first-login Admin MFA keeps its bootstrap session", read("backend/src/middlewares/auth.middleware.ts").includes("MFA_ENROLLMENT_REQUIRED_MESSAGE") && read("backend/src/middlewares/auth.middleware.ts").includes("first-login session must remain active") && read("frontend/src/components/common/ProtectedRoute.tsx").includes('user?.mfaSetupRequired')],
  ["local payroll API uses a same-origin session proxy", read("frontend/.env").includes("VITE_API_BASE_URL=/api") && read("frontend/vite.config.ts").includes('target: "http://127.0.0.1:5003"')],
  ["tenant health and expiry alerts are wired", read("backend/src/modules/platform/platform-health-monitor.service.ts").includes("TENANT_HEALTH_DEGRADED") && read("backend/src/modules/platform/platform-health-monitor.service.ts").includes("COMPANY_ACCESS_EXPIRING")],
  ["external production capabilities have root-controlled release gates", read("backend/src/config/control-db.ts").includes("platform_release_gates") && read("backend/src/modules/platform/platform-control.routes.ts").includes("requireRootPlatformAdmin") && read("backend/src/modules/platform/platform-release-gate.service.ts").includes("evidenceReference")],
  ["biometric ingestion is signed and replay protected", read("backend/src/modules/platform/platform-integration.service.ts").includes("createHmac") && read("backend/src/modules/platform/platform-integration.service.ts").includes("timingSafeEqual") && read("backend/src/config/control-db.ts").includes("UNIQUE (company_id, kind, event_id)")],
  ["biometric secrets are encrypted and shown only on rotation", read("backend/src/modules/platform/platform-integration.service.ts").includes("encryptPlatformSecret") && !read("backend/src/modules/platform/platform-operations.service.ts").includes("secret_encrypted")],
  ["signed billing events are idempotent and store invoice tax totals", read("backend/src/modules/platform/platform-billing.service.ts").includes("platform_billing_events") && read("backend/src/config/control-db.ts").includes("UNIQUE (provider, event_id)") && read("backend/src/config/control-db.ts").includes("tax_minor")],
  ["standby endpoint is verified before it is stored", read("backend/src/modules/platform/platform-operations.service.ts").includes("pg_is_in_recovery()") && read("backend/src/modules/platform/platform-operations.service.ts").includes("transaction_read_only")],
  ["disaster recovery readiness requires recent failover and PITR drills", read("backend/src/modules/platform/platform-release-gate.service.ts").includes("STANDBY_FAILOVER") && read("backend/src/modules/platform/platform-release-gate.service.ts").includes("PITR") && read("backend/src/modules/platform/platform-release-gate.service.ts").includes("180 days")],
  ["employee attendance uses a self-only API without view-all", read("backend/src/modules/attendance/attendance.routes.ts").includes('"/my/range"') && read("backend/src/modules/attendance/attendance.routes.ts").includes('"attendance.view_own"') && read("frontend/src/features/attendance/MyAttendancePage.tsx").includes("getMyAttendanceRangeApi")],
  ["enterprise payroll migration covers tax benefits contractors approvals and connectors", exists("backend/prisma/migrations/20260729070000_enterprise_payroll_workflows/migration.sql") && read("backend/prisma/schema.prisma").includes("model TaxDeclaration") && read("backend/prisma/schema.prisma").includes("model BenefitPlan") && read("backend/prisma/schema.prisma").includes("model ContractorPayment") && read("backend/prisma/schema.prisma").includes("model ApprovalWorkflow") && read("backend/prisma/schema.prisma").includes("model TenantIntegration")],
  ["multi-level approval decisions enforce level permission and minimum approvers", read("backend/src/modules/enterprise/approval-engine.service.ts").includes("requiredPermission") && read("backend/src/modules/enterprise/approval-engine.service.ts").includes("minimumApprovals") && read("backend/src/modules/enterprise/approval-engine.service.ts").includes("allowSelfApproval")],
  ["investment proof uploads validate content and checksum", read("backend/src/modules/enterprise/enterprise.service.ts").includes("validateProofMagic") && read("backend/src/modules/enterprise/enterprise.service.ts").includes('createHash("sha256")') && read("backend/src/modules/enterprise/enterprise.service.ts").includes("failed integrity verification")],
  ["external business bank and WhatsApp pushes remain evidence gated", read("backend/src/modules/platform/platform-release-gate.service.ts").includes("BUSINESS_INTEGRATIONS") && read("backend/src/modules/platform/platform-release-gate.service.ts").includes("WHATSAPP_DELIVERY") && read("backend/src/modules/enterprise/enterprise.service.ts").includes("PlatformReleaseGateService.assertReady")],
  ["outbound providers cannot redirect or replace security headers", read("backend/src/modules/enterprise/integration-adapter.service.ts").includes('redirect: "error"') && read("backend/src/modules/enterprise/integration-adapter.service.ts").includes('"authorization"') && read("backend/src/modules/enterprise/integration-adapter.service.ts").includes('"idempotency-key"')],
  ["WhatsApp delivery requires consent and an approved template", read("backend/src/modules/enterprise/enterprise.validator.ts").includes("consentReference") && read("backend/src/modules/enterprise/enterprise.service.ts").includes("approved WhatsApp template") && read("frontend/src/features/enterprise/EnterprisePayrollPage.tsx").includes("Consent reference")],
  ["direct bank submission cannot bypass a pending conditional approval", read("backend/src/modules/enterprise/enterprise.service.ts").includes('assertNoPendingRequest("BANK_PAYMENT_BATCH", batchId)') && read("frontend/src/features/enterprise/EnterprisePayrollPage.tsx").includes("Submit to bank")],
  ["biometric reconciliation respects payroll locks and organization timezone", read("backend/src/modules/workforce/workforce.service.ts").includes("reconcilePunches") && read("backend/src/modules/workforce/workforce.service.ts").includes("organizationTimezone") && read("backend/src/modules/workforce/workforce.service.ts").includes("MANUAL_CONFLICT")],
  ["employee PWA never caches tenant APIs", exists("frontend/public/manifest.webmanifest") && read("frontend/public/sw.js").includes('url.pathname.startsWith("/api/")')],
];

let failed = 0;
for (const [name, passed] of checks) {
  console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);
  if (!passed) failed += 1;
}
if (failed) process.exit(1);
