/* eslint-disable no-console */

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:5003";
const COMPANY_SLUG = process.env.COMPANY_SLUG;
const SECOND_COMPANY_SLUG = process.env.SECOND_COMPANY_SLUG;
const checks = [];

function check(pass, label, detail = "") {
  checks.push({ pass, label, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${label}${detail ? ` - ${detail}` : ""}`);
}

async function request(method, path, { token, body } = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

async function login(label, phone, password, otp, companySlug = COMPANY_SLUG) {
  if (!phone || !password) return null;
  const response = await request("POST", "/api/auth/login", {
    body: { companySlug, phone, password, ...(otp ? { otp } : {}) },
  });
  const token = response.data?.data?.token;
  check(response.status === 200 && Boolean(token), `${label} company login`, `status ${response.status}`);
  return token || null;
}

async function expect(token, method, path, statuses, label) {
  if (!token) return;
  const response = await request(method, path, { token });
  check(statuses.includes(response.status), label, `status ${response.status}`);
}

async function main() {
  if (!COMPANY_SLUG) throw new Error("COMPANY_SLUG is required");

  const missingCompany = await request("POST", "/api/auth/login", {
    body: { phone: "9000000000", password: "invalid-password" },
  });
  check(missingCompany.status === 400, "login requires explicit company selection", `status ${missingCompany.status}`);

  const adminToken = await login(
    "Company Admin",
    process.env.ADMIN_PHONE,
    process.env.ADMIN_PASSWORD,
    process.env.ADMIN_OTP,
  );
  const employeeToken = await login(
    "Employee",
    process.env.EMPLOYEE_PHONE,
    process.env.EMPLOYEE_PASSWORD,
    process.env.EMPLOYEE_OTP,
  );

  await expect(adminToken, "GET", "/api/employees?limit=1", [200], "Company Admin can manage tenant employees");
  await expect(adminToken, "GET", "/api/settings", [200], "Company Admin can manage tenant settings");
  await expect(adminToken, "GET", "/api/health/queues", [200], "Company Admin can view tenant operations health");
  await expect(adminToken, "GET", "/api/maintenance/backups", [403], "Company Admin cannot access vendor backups");
  await expect(adminToken, "GET", "/api/platform-control/companies", [401, 403], "Company Admin cannot access the control plane");

  await expect(employeeToken, "GET", "/api/auth/me", [200], "Employee can view own profile");
  await expect(employeeToken, "GET", "/api/attendance/my/range?from=2026-07-01&to=2026-07-31&page=1&limit=100", [200], "Employee can view only own attendance range");
  await expect(employeeToken, "GET", "/api/settings/work-hours?page=1&limit=100", [200], "Employee can load attendance work-hour rules");
  await expect(employeeToken, "GET", "/api/payslips/my", [200], "Employee can view own payslips");
  await expect(employeeToken, "GET", "/api/employees?limit=1", [403], "Employee cannot list company employees");
  await expect(employeeToken, "GET", "/api/audit-logs", [403], "Employee cannot view audit logs");

  if (SECOND_COMPANY_SLUG && process.env.ADMIN_PHONE && process.env.ADMIN_PASSWORD) {
    const crossTenant = await request("POST", "/api/auth/login", {
      body: {
        companySlug: SECOND_COMPANY_SLUG,
        phone: process.env.ADMIN_PHONE,
        password: process.env.ADMIN_PASSWORD,
        ...(process.env.ADMIN_OTP ? { otp: process.env.ADMIN_OTP } : {}),
      },
    });
    check([401, 403].includes(crossTenant.status), "Company A credentials are rejected by Company B", `status ${crossTenant.status}`);
  }

  if (!adminToken && !employeeToken) {
    throw new Error("Provide at least one valid company Admin or employee credential");
  }

  const failures = checks.filter((item) => !item.pass);
  console.log(`\n${checks.length - failures.length}/${checks.length} checks passed`);
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
