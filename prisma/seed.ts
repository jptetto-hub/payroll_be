import { prisma } from "../src/config/prisma";

const systemRoles = [
  ["ADMIN", "Admin", "Existing administrator role with operational access."],
  ["HR_MANAGER", "HR Manager", "Employee profile and attendance workflow access."],
  ["ATTENDANCE_MANAGER", "Attendance Manager", "Attendance operations access."],
  ["PAYROLL_MANAGER", "Payroll Manager", "Payroll and salary operations access."],
  ["ACCOUNTANT", "Accountant", "Finance, ledger, and payroll payment access."],
  ["MANAGEMENT_VIEWER", "Management Viewer", "Read-only management reporting access."],
  ["EMPLOYEE_USER", "Employee User", "Employee self-service access."],
] as const;

const actionPermissions = [
  ["dashboard.view", "dashboard", "view"],
  ["employee.view", "employee", "view"],
  ["employee.create", "employee", "create"],
  ["employee.edit", "employee", "edit"],
  ["employee.deactivate", "employee", "deactivate"],
  ["employee.delete", "employee", "delete"],
  ["attendance.view_all", "attendance", "view_all"],
  ["attendance.view_own", "attendance", "view_own"],
  ["attendance.create", "attendance", "create"],
  ["attendance.edit", "attendance", "edit"],
  ["attendance.delete", "attendance", "delete"],
  ["attendance.approve", "attendance", "approve"],
  ["attendance.reject", "attendance", "reject"],
  ["attendance.lock", "attendance", "lock"],
  ["attendance.reopen", "attendance", "reopen"],
  ["salary.view", "salary", "view"],
  ["salary.create", "salary", "create"],
  ["salary.edit", "salary", "edit"],
  ["salary.delete", "salary", "delete"],
  ["advance.view", "advance", "view"],
  ["advance.view_all", "advance", "view_all"],
  ["advance.create", "advance", "create"],
  ["advance.edit", "advance", "edit"],
  ["advance.approve", "advance", "approve"],
  ["advance.delete", "advance", "delete"],
  ["payroll.view", "payroll", "view"],
  ["payroll.generate", "payroll", "generate"],
  ["payroll.approve", "payroll", "approve"],
  ["payroll.mark_paid", "payroll", "mark_paid"],
  ["payroll.cancel", "payroll", "cancel"],
  ["payroll.reverse", "payroll", "reverse"],
  ["payroll.recalculate", "payroll", "recalculate"],
  ["payslip.view", "payslip", "view"],
  ["payslip.view_all", "payslip", "view_all"],
  ["payslip.download", "payslip", "download"],
  ["payslip.generate", "payslip", "generate"],
  ["ledger.view", "ledger", "view"],
  ["ledger.view_all", "ledger", "view_all"],
  ["ledger.adjust", "ledger", "adjust"],
  ["ledger.export", "ledger", "export"],
  ["report.view", "report", "view"],
  ["report.export", "report", "export"],
  ["audit.view", "audit", "view"],
  ["user.view", "user", "view"],
  ["user.create", "user", "create"],
  ["user.edit", "user", "edit"],
  ["user.deactivate", "user", "deactivate"],
  ["user.reset_password", "user", "reset_password"],
  ["role.manage", "role", "manage"],
  ["role.view", "role", "view"],
  ["role.assign", "role", "assign"],
  ["permission.manage", "permission", "manage"],
  ["settings.manage", "settings", "manage"],
  ["backup.manage", "backup", "manage"],
  ["scheduler.manage", "scheduler", "manage"],
  ["company.view", "company", "view"],
  ["company.manage", "company", "manage"],
  ["salary_structure.view", "salary_structure", "view"],
  ["salary_structure.manage", "salary_structure", "manage"],
  ["organization.scope.manage", "organization", "scope_manage"],
  ["shift.manage", "shift", "manage"],
  ["leave.view", "leave", "view"],
  ["leave.request", "leave", "request"],
  ["leave.manage", "leave", "manage"],
  ["attendance.request", "attendance", "request"],
  ["attendance.punch.import", "attendance", "punch_import"],
  ["compliance.manage", "compliance", "manage"],
  ["pay_adjustment.manage", "pay_adjustment", "manage"],
  ["bank_payment.manage", "bank_payment", "manage"],
  ["enterprise.view", "enterprise", "view"],
  ["tax_declaration.view_own", "tax_declaration", "view_own"],
  ["tax_declaration.submit", "tax_declaration", "submit"],
  ["tax_declaration.manage", "tax_declaration", "manage"],
  ["benefit.view", "benefit", "view"],
  ["benefit.elect", "benefit", "elect"],
  ["benefit.manage", "benefit", "manage"],
  ["contractor.manage", "contractor", "manage"],
  ["contractor_payment.manage", "contractor_payment", "manage"],
  ["approval.view_own", "approval", "view_own"],
  ["approval.review", "approval", "review"],
  ["approval.manage", "approval", "manage"],
  ["integration.manage", "integration", "manage"],
  ["integration.run", "integration", "run"],
  ["document_delivery.manage", "document_delivery", "manage"],
  ["compliance.artifact.manage", "compliance", "artifact_manage"],
  ["attendance.punch.reconcile", "attendance", "punch_reconcile"],
] as const;

const rolePermissionKeys: Record<string, string[]> = {
  ADMIN: actionPermissions
    .map(([key]) => key)
    .filter((key) => key !== "backup.manage" && key !== "company.manage"),
  EMPLOYEE_USER: [
    "dashboard.view",
    "attendance.view_own",
    "advance.view",
    "payslip.view",
    "payslip.download",
    "ledger.view",
    "leave.view",
    "leave.request",
    "attendance.request",
    "enterprise.view",
    "tax_declaration.view_own",
    "tax_declaration.submit",
    "benefit.view",
    "benefit.elect",
    "approval.view_own",
  ],
  HR_MANAGER: [
    "dashboard.view",
    "employee.view",
    "employee.create",
    "employee.edit",
    "employee.deactivate",
    "attendance.view_all",
    "attendance.create",
    "attendance.edit",
    "attendance.approve",
    "attendance.reject",
    "company.view",
    "salary_structure.view",
    "organization.scope.manage",
    "shift.manage",
    "leave.view",
    "leave.manage",
    "enterprise.view",
    "tax_declaration.manage",
    "benefit.manage",
    "approval.review",
    "document_delivery.manage",
  ],
  ATTENDANCE_MANAGER: [
    "dashboard.view",
    "attendance.view_all",
    "attendance.create",
    "attendance.edit",
    "attendance.approve",
    "attendance.reject",
    "shift.manage",
    "leave.view",
    "attendance.punch.import",
    "attendance.punch.reconcile",
    "approval.review",
  ],
  PAYROLL_MANAGER: [
    "dashboard.view",
    "salary.view",
    "salary.create",
    "salary.edit",
    "advance.view",
    "advance.view_all",
    "advance.approve",
    "payroll.view",
    "payroll.generate",
    "payroll.approve",
    "payroll.mark_paid",
    "payroll.recalculate",
    "payslip.view",
    "payslip.view_all",
    "payslip.download",
    "payslip.generate",
    "ledger.view",
    "ledger.view_all",
    "report.view",
    "report.export",
    "company.view",
    "salary_structure.view",
    "leave.view",
    "pay_adjustment.manage",
    "compliance.manage",
    "enterprise.view",
    "tax_declaration.manage",
    "benefit.manage",
    "contractor.manage",
    "contractor_payment.manage",
    "approval.review",
    "integration.run",
    "document_delivery.manage",
    "compliance.artifact.manage",
  ],
  ACCOUNTANT: [
    "dashboard.view",
    "advance.view",
    "advance.view_all",
    "advance.approve",
    "payroll.view",
    "payroll.mark_paid",
    "payslip.view",
    "payslip.view_all",
    "payslip.download",
    "ledger.view",
    "ledger.view_all",
    "ledger.adjust",
    "ledger.export",
    "report.view",
    "report.export",
    "company.view",
    "salary_structure.view",
    "compliance.manage",
    "pay_adjustment.manage",
    "bank_payment.manage",
    "enterprise.view",
    "tax_declaration.manage",
    "benefit.manage",
    "contractor.manage",
    "contractor_payment.manage",
    "approval.review",
    "integration.manage",
    "integration.run",
    "document_delivery.manage",
    "compliance.artifact.manage",
  ],
  MANAGEMENT_VIEWER: [
    "dashboard.view",
    "attendance.view_all",
    "payroll.view",
    "ledger.view",
    "ledger.view_all",
    "report.view",
    "company.view",
    "salary_structure.view",
    "enterprise.view",
  ],
};

async function main() {
  await prisma.systemSetting.upsert({
    where: { id: "default-settings" },
    update: {},
    create: {
      id: "default-settings",
      weekStartsOn: "MONDAY",
      autoPayrollEnabled: true,
    },
  });

  for (const [code, name, description] of systemRoles) {
    await prisma.roleDefinition.upsert({
      where: { code },
      update: {
        name,
        description,
        isSystem: true,
        isActive: true,
      },
      create: {
        code,
        name,
        description,
        isSystem: true,
        isActive: true,
      },
    });
  }

  for (const [key, module, action] of actionPermissions) {
    await prisma.permission.upsert({
      where: { key },
      update: {
        module,
        action,
        isSystem: true,
      },
      create: {
        key,
        module,
        action,
        description: `${action.replace(/_/g, " ")} ${module}`,
        isSystem: true,
      },
    });
  }

  const allPermissions = await prisma.permission.findMany({
    select: { id: true, key: true },
  });
  const permissionsByKey = new Map(
    allPermissions.map((permission) => [permission.key, permission.id]),
  );
  const roleDefinitions = await prisma.roleDefinition.findMany({
    select: { id: true, code: true },
  });

  for (const roleDefinition of roleDefinitions) {
    const keys = rolePermissionKeys[roleDefinition.code] ?? [];

    for (const key of keys) {
      const permissionId = permissionsByKey.get(key);

      if (!permissionId) continue;

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: roleDefinition.id,
            permissionId,
          },
        },
        update: {},
        create: {
          roleId: roleDefinition.id,
          permissionId,
        },
      });
    }
  }

  console.log("Tenant roles, permissions, and settings seeded. No user identity was created.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
