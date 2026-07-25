import { Role, SalaryType, EmployeeStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../src/config/prisma";

const systemRoles = [
  ["SUPER_ADMIN", "Super Admin", "Full system access."],
  ["ADMIN", "Admin", "Existing administrator role with operational access."],
  ["USER", "User", "Legacy employee self-service role."],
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
  ["permission.manage", "permission", "manage"],
  ["settings.manage", "settings", "manage"],
  ["backup.manage", "backup", "manage"],
  ["scheduler.manage", "scheduler", "manage"],
] as const;

const rolePermissionKeys: Record<string, string[]> = {
  ADMIN: [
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
    "attendance.lock",
    "salary.view",
    "salary.create",
    "advance.view",
    "advance.view_all",
    "advance.create",
    "advance.edit",
    "advance.approve",
    "payroll.view",
    "payroll.generate",
    "payslip.view",
    "payslip.view_all",
    "payslip.download",
    "payslip.generate",
    "ledger.view",
    "ledger.view_all",
    "ledger.export",
    "report.view",
    "report.export",
    "audit.view",
    "settings.manage",
  ],
  USER: [
    "dashboard.view",
    "attendance.view_own",
    "advance.view",
    "payslip.view",
    "payslip.download",
    "ledger.view",
  ],
  EMPLOYEE_USER: [
    "dashboard.view",
    "attendance.view_own",
    "advance.view",
    "payslip.view",
    "payslip.download",
    "ledger.view",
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
  ],
  ATTENDANCE_MANAGER: [
    "dashboard.view",
    "attendance.view_all",
    "attendance.create",
    "attendance.edit",
    "attendance.approve",
    "attendance.reject",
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
  ],
  MANAGEMENT_VIEWER: [
    "dashboard.view",
    "attendance.view_all",
    "payroll.view",
    "ledger.view",
    "ledger.view_all",
    "report.view",
  ],
};

async function main() {
  const password = await bcrypt.hash("Admin@123", 10);

  const superAdmin = await prisma.employee.upsert({
    where: { phone: "9597224123" },
    update: {},
    create: {
      employeeCode: "EMP001",
      name: "Jayaprakash Srinivasan",
      email: "jp13288@gmail.com",
      phone: "9597224123",
      password,
      designation: "CEO",
      department: "Management",
      joiningDate: new Date(),
      salaryType: SalaryType.MONTHLY,
      status: EmployeeStatus.ACTIVE,
      role: Role.SUPER_ADMIN,
    },
  });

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
    const keys =
      roleDefinition.code === "SUPER_ADMIN"
        ? actionPermissions.map(([key]) => key)
        : rolePermissionKeys[roleDefinition.code] ?? [];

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

  const superAdminUser = await prisma.appUser.upsert({
    where: { phone: superAdmin.phone },
    update: {
      employeeId: superAdmin.id,
      name: superAdmin.name,
      email: superAdmin.email,
      password: superAdmin.password,
      status: superAdmin.status,
      legacyRole: superAdmin.role,
    },
    create: {
      employeeId: superAdmin.id,
      name: superAdmin.name,
      email: superAdmin.email,
      phone: superAdmin.phone,
      password: superAdmin.password,
      status: superAdmin.status,
      legacyRole: superAdmin.role,
    },
  });

  const superAdminRole = await prisma.roleDefinition.findUnique({
    where: { code: "SUPER_ADMIN" },
  });

  if (superAdminRole) {
    await prisma.userRoleAssignment.upsert({
      where: {
        userId_roleId: {
          userId: superAdminUser.id,
          roleId: superAdminRole.id,
        },
      },
      update: {},
      create: {
        userId: superAdminUser.id,
        roleId: superAdminRole.id,
      },
    });
  }

  console.log("Seed completed:", superAdmin.email);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
