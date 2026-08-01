/* eslint-disable no-console */

const { spawn } = require("child_process");

const baseSteps = [
  ["SaaS architecture boundaries", ["run", "test:saas-architecture"]],
  ["Public service health", ["run", "test:smoke"]],
  ["Tenant authentication and RBAC", ["run", "test:auth-rbac"]],
];

const mutatingSteps = [
  ["Employee and salary history", ["run", "test:employee-salary"]],
  ["Attendance and salary", ["run", "test:attendance-salary"]],
  ["Advance and payroll", ["run", "test:advance-payroll"]],
  ["Attendance requests", ["run", "test:attendance-request"]],
  ["Payslip, ledger and reports", ["run", "test:payslip-ledger-reports"]],
  ["Settings and overtime", ["run", "test:settings-overtime"]],
];

function run(label, args) {
  return new Promise((resolve) => {
    console.log(`\n--- ${label} ---`);
    const child = spawn("npm", args, {
      stdio: "inherit",
      shell: process.platform === "win32",
      env: {
        ...process.env,
        USER_PHONE: process.env.USER_PHONE || process.env.EMPLOYEE_PHONE,
        USER_PASSWORD: process.env.USER_PASSWORD || process.env.EMPLOYEE_PASSWORD,
      },
    });
    child.on("close", (code) => resolve(code || 0));
  });
}

async function main() {
  if (!process.env.COMPANY_SLUG) {
    throw new Error("COMPANY_SLUG is required for tenant-safe API tests");
  }
  if (!process.env.ADMIN_PHONE && !process.env.EMPLOYEE_PHONE) {
    throw new Error("Provide ADMIN_* or EMPLOYEE_* credentials");
  }

  const steps = process.env.RUN_MUTATING_FLOW_TESTS === "true"
    ? [...baseSteps, ...mutatingSteps]
    : baseSteps;

  for (const [label, args] of steps) {
    const code = await run(label, args);
    if (code !== 0) {
      console.error(`\nRelease check stopped: ${label} failed.`);
      process.exit(code);
    }
  }
  console.log("\nAll selected checks passed.");
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
