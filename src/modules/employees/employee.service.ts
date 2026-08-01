import bcrypt from "bcryptjs";
import { EmployeeRepository } from "./employee.repository";
import { AccessScopeType, EmployeeStatus, Role, SalaryType } from "@prisma/client";
import { readPrisma } from "../../config/prisma";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import { CacheService } from "../../utils/cache";
import { env } from "../../config/env";
import { OrganizationService } from "../organization/organization.service";
import { SettingsService } from "../settings/settings.service";
import { SalaryStructureRepository } from "../salary-structures/salary-structure.repository";
import { AppError } from "../../shared/utils/app-error";
import {
  isSelfServiceRole,
  tenantManagedRoles,
} from "../../shared/security/role-policy";
import { PlatformOperationsService } from "../platform/platform-operations.service";

const EMPLOYEE_OPTIONS_CACHE_TTL = 60 * 5;
const EMPLOYEE_OPTIONS_CACHE_PREFIX = "employee-options:v4";
const EMPLOYEE_LIST_CACHE_TTL = 30;
const EMPLOYEE_LIST_CACHE_PREFIX = "employee-list";
const EMPLOYEE_DETAIL_CACHE_TTL = 60;
const EMPLOYEE_DETAIL_CACHE_PREFIX = "employee-detail";

const invalidateEmployeeReadCaches = () => {
  void Promise.all([
    CacheService.delByPattern("employee-options:*"),
    CacheService.delByPattern(`${EMPLOYEE_LIST_CACHE_PREFIX}:*`),
    CacheService.delByPattern(`${EMPLOYEE_DETAIL_CACHE_PREFIX}:*`),
    CacheService.delByPattern("salary-history-read:*"),
    CacheService.delByPattern("payroll-read:*"),
    CacheService.delByPattern("payslip-read:*"),
    CacheService.delByPattern("advance-read:*"),
    CacheService.delByPattern("ledger-read:*"),
    CacheService.delByPattern("dashboard:*"),
    CacheService.delByPattern("dashboard-summary:*"),
  ]);
};

type EmployeeAuthUser = {
  id: string;
  role: Role;
  appUserId?: string | null;
  employeeId?: string;
};

type EmployeeBatchResultStatus = "SUCCESS" | "SKIPPED" | "FAILED";

type EmployeeBatchResult = {
  id?: string;
  employeeId?: string;
  employeeCode?: string | null;
  employeeName?: string | null;
  status: EmployeeBatchResultStatus;
  message: string;
};

const uniqueEmployeeIds = (employeeIds: string[]) =>
  Array.from(new Set(employeeIds.map((id) => String(id).trim()).filter(Boolean)));

const summarizeBatchResults = (results: EmployeeBatchResult[]) => ({
  totalSelected: results.length,
  processed: results.filter((result) => result.status === "SUCCESS").length,
  skipped: results.filter((result) => result.status === "SKIPPED").length,
  failed: results.filter((result) => result.status === "FAILED").length,
});

const normalizeEmployeeIdsQuery = (value: unknown) => {
  if (Array.isArray(value)) {
    return uniqueEmployeeIds(
      value.flatMap((item) => String(item).split(",")),
    );
  }

  if (typeof value === "string") {
    return uniqueEmployeeIds(value.split(","));
  }

  return undefined;
};

export class EmployeeService {
  private static async validateSalaryStructureAssignment(
    salaryStructureId: string | null | undefined,
    fallbackSalaryStructureId?: string | null,
  ) {
    const setting = await SettingsService.getSystemSettingCached();
    const resolvedId =
      salaryStructureId === undefined
        ? fallbackSalaryStructureId ?? null
        : salaryStructureId;

    if (setting.salaryStructureMode === "DISABLED" && resolvedId) {
      throw new AppError(
        "Salary structures are disabled in Company Settings",
        409,
      );
    }

    if (setting.salaryStructureMode === "REQUIRED" && !resolvedId) {
      throw new AppError(
        "A salary structure is required for every employee",
        400,
      );
    }

    if (resolvedId) {
      const structure = await SalaryStructureRepository.findById(resolvedId);
      if (!structure || !structure.isActive) {
        throw new AppError("Select an active salary structure", 400);
      }
    }

    return resolvedId;
  }

  private static async getReadableEmployeeScope(authUser: EmployeeAuthUser) {
    if (isSelfServiceRole(authUser.role)) {
      return {
        visibleEmployeeId: authUser.id,
      };
    }

    if (authUser.role !== Role.SUPER_ADMIN) {
      const scopes = authUser.appUserId
        ? await readPrisma.appUserScopeAssignment.findMany({ where: { userId: authUser.appUserId } })
        : [];
      if (scopes.length && !scopes.some((scope) => scope.scopeType === AccessScopeType.COMPANY)) {
        return {
          visibleRoles: tenantManagedRoles,
          branchIds: scopes.filter((scope) => scope.scopeType === AccessScopeType.BRANCH).map((scope) => scope.scopeId),
          departmentIds: scopes.filter((scope) => scope.scopeType === AccessScopeType.DEPARTMENT).map((scope) => scope.scopeId),
          locationIds: scopes.filter((scope) => scope.scopeType === AccessScopeType.LOCATION).map((scope) => scope.scopeId),
        };
      }
      return { visibleRoles: tenantManagedRoles };
    }

    // A vendor support session is an external actor, not a tenant employee.
    // It may inspect tenant employees but must never reveal legacy tenant-side
    // SUPER_ADMIN records.
    return { visibleRoles: tenantManagedRoles };
  }

  private static ensureCanReadEmployee(
    employee: { id: string; role: Role },
    authUser: EmployeeAuthUser,
  ) {
    if (isSelfServiceRole(authUser.role) && employee.id !== authUser.id) {
      throw new Error("Employee users can view only their own profile");
    }

    if (employee.role === Role.SUPER_ADMIN) {
      throw new AppError("Legacy tenant SUPER_ADMIN profiles are unavailable", 403);
    }
  }

  private static ensureCanWriteEmployee(
    employee: { id: string; role: Role },
    authUser: EmployeeAuthUser,
  ) {
    if (employee.role === Role.SUPER_ADMIN) {
      throw new AppError("Legacy tenant SUPER_ADMIN profiles are unavailable", 403);
    }

    if (isSelfServiceRole(authUser.role) && employee.id !== authUser.id) {
      throw new Error("Employee users can update only their own profile");
    }

  }

  static async createEmployee(data: any, authUser: EmployeeAuthUser) {
    await PlatformOperationsService.assertEmployeeCapacity();
    const [existingPhone, existingLogin] = await Promise.all([
      EmployeeRepository.findByPhone(data.phone),
      EmployeeRepository.findAppUserByPhone(data.phone),
    ]);

    if (existingPhone) {
      throw new Error("Employee phone number already exists");
    }

    if (existingLogin) {
      throw new AppError(
        "Phone number already belongs to a login account",
        409,
      );
    }

    if (data.email) {
      const existingEmail = await EmployeeRepository.findByEmail(data.email);

      if (existingEmail) {
        throw new Error("Employee email already exists");
      }
    }

    if (data.role === Role.SUPER_ADMIN) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }

    const count = await EmployeeRepository.countEmployees();
    const employeeCode = `EMP${String(count + 1).padStart(3, "0")}`;

    const hashedPassword = await bcrypt.hash(data.password, env.bcryptSaltRounds);
    const organizationLinks =
      await OrganizationService.resolveEmployeeLinks(data);
    await this.validateWorkforceLinks(data);
    const salaryStructureId = await this.validateSalaryStructureAssignment(
      data.salaryStructureId,
    );

    const employee = await EmployeeRepository.create({
      ...data,
      ...organizationLinks,
      salaryStructureId,
      email: data.email || null,
      employeeCode,
      password: hashedPassword,
      joiningDate: new Date(data.joiningDate),
      exitDate: data.exitDate ? new Date(data.exitDate) : null,
    });

    invalidateEmployeeReadCaches();

    return employee;
  }

  static async listEmployees(query: any, authUser: EmployeeAuthUser) {
    const { page, limit, skip, take } = getPagination(query);
    const scope = await this.getReadableEmployeeScope(authUser);
    const cacheKey = CacheService.buildKey(
      EMPLOYEE_LIST_CACHE_PREFIX,
      authUser.role,
      authUser.id,
      JSON.stringify(scope),
      query.search?.trim().toLowerCase() || "all",
      query.status || "all",
      query.role || "all",
      query.salaryType || "all",
      query.department?.trim().toLowerCase() || "all",
      normalizeEmployeeIdsQuery(query.employeeIds)?.join(",") || "all",
      page,
      limit,
    );
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      return cached;
    }

    const [employees, total] = await EmployeeRepository.list({
      search: query.search,
      status: query.status,
      role: query.role,
      employeeIds: normalizeEmployeeIdsQuery(query.employeeIds),
      ...scope,
      salaryType: query.salaryType,
      department: query.department,
      skip,
      take,
    });

    const result = {
      data: employees,
      pagination: buildPaginationMeta(total, page, limit),
    };

    void CacheService.set(cacheKey, result, EMPLOYEE_LIST_CACHE_TTL);

    return result;
  }

  static async employeeOptions(query: any, authUser: EmployeeAuthUser) {
    const search = String(query.search ?? query.q ?? "")
      .trim()
      .replace(/\s+/g, " ");
    const limit = Math.min(Math.max(Number(query.limit || 20), 1), 200);
    const status =
      query.status === "ALL" || query.status === ""
        ? null
        : query.status === EmployeeStatus.ACTIVE ||
            query.status === EmployeeStatus.INACTIVE
          ? query.status
          : undefined;
    const department = String(query.department ?? "").trim();
    const designation = String(query.designation ?? "").trim();
    const salaryType =
      query.salaryType === SalaryType.WEEKLY ||
      query.salaryType === SalaryType.MONTHLY
        ? query.salaryType
        : undefined;
    const employeeIds = normalizeEmployeeIdsQuery(query.employeeIds);
    const scope = await this.getReadableEmployeeScope(authUser);
    const key = CacheService.buildKey(
      EMPLOYEE_OPTIONS_CACHE_PREFIX,
      authUser.role,
      authUser.id,
      JSON.stringify(scope),
      search.toLowerCase() || "all",
      department.toLowerCase() || "all",
      designation.toLowerCase() || "all",
      salaryType || "all-salary-types",
      employeeIds?.join(",") || "all-employees",
      status === null ? "ALL" : status || "ACTIVE",
      limit,
    );
    const cached = await CacheService.get<any[]>(key);

    if (cached) {
      return cached;
    }

    const employees = await EmployeeRepository.options({
      search,
      limit,
      department: department || undefined,
      designation: designation || undefined,
      salaryType,
      employeeIds,
      status,
      ...scope,
    });

    const options = employees.map((employee) => ({
      id: employee.id,
      label: `${employee.employeeCode} - ${employee.name}`,
      name: employee.name,
      employeeCode: employee.employeeCode,
      salaryType: employee.salaryType,
      advanceDeductionMode: employee.advanceDeductionMode,
      status: employee.status,
      role: employee.role,
      department: employee.department,
      designation: employee.designation,
      joiningDate: employee.joiningDate,
    }));

    void CacheService.set(key, options, EMPLOYEE_OPTIONS_CACHE_TTL);

    return options;
  }

  static async getEmployeeById(
    id: string,
    authUser?: {
      id: string;
      role: Role;
    },
  ) {
    const cacheKey = CacheService.buildKey(EMPLOYEE_DETAIL_CACHE_PREFIX, id);
    const cached = await CacheService.get<any>(cacheKey);

    if (cached) {
      if (authUser) {
        this.ensureCanReadEmployee(cached, authUser);
      }

      return cached;
    }

    const employee = await EmployeeRepository.findById(id);

    if (!employee) {
      throw new Error("Employee not found");
    }

    if (authUser) {
      this.ensureCanReadEmployee(employee, authUser);
    }

    void CacheService.set(cacheKey, employee, EMPLOYEE_DETAIL_CACHE_TTL);

    return employee;
  }

  static async updateEmployee(
    id: string,
    data: any,
    authUser: EmployeeAuthUser,
  ) {
    const employee = await this.getEmployeeById(id);

    this.ensureCanWriteEmployee(employee, authUser);

    if (data.role === Role.SUPER_ADMIN) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }

    if (data.phone) {
      const existingPhone = await EmployeeRepository.findByPhone(data.phone);

      if (existingPhone && existingPhone.id !== id) {
        throw new Error("Phone number already used by another employee");
      }
    }

    if (data.email) {
      const existingEmail = await EmployeeRepository.findByEmail(data.email);

      if (existingEmail && existingEmail.id !== id) {
        throw new Error("Email already used by another employee");
      }
    }

    const organizationLinks =
      await OrganizationService.resolveEmployeeLinks(data);
    await this.validateWorkforceLinks(data);
    const salaryStructureId = await this.validateSalaryStructureAssignment(
      data.salaryStructureId,
      employee.salaryStructureId,
    );
    const { password: rawPassword, ...employeeData } = data;
    const hashedPassword = rawPassword
      ? await bcrypt.hash(rawPassword, env.bcryptSaltRounds)
      : undefined;
    const updatedEmployee = await EmployeeRepository.update(id, {
      ...employeeData,
      ...organizationLinks,
      salaryStructureId,
      email: data.email === "" ? null : data.email,
      ...(hashedPassword && { password: hashedPassword }),
      ...(data.joiningDate && { joiningDate: new Date(data.joiningDate) }),
      ...(data.exitDate !== undefined && { exitDate: data.exitDate ? new Date(data.exitDate) : null }),
    });

    await EmployeeRepository.syncPrimaryAppUser(id, {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.email !== undefined && {
        email: data.email === "" ? null : data.email,
      }),
      ...(data.phone !== undefined && { phone: data.phone }),
      ...(hashedPassword && { password: hashedPassword }),
      ...(data.role !== undefined && { role: data.role }),
    });

    invalidateEmployeeReadCaches();

    return updatedEmployee;
  }

  private static async validateWorkforceLinks(data: any) {
    if (data.branchId) {
      const branch = await readPrisma.branch.findUnique({ where: { id: data.branchId } });
      if (!branch?.isActive) throw new AppError("Select an active branch", 400);
    }
    if (data.locationId) {
      const location = await readPrisma.workLocation.findUnique({ where: { id: data.locationId } });
      if (!location?.isActive) throw new AppError("Select an active location", 400);
      if (data.branchId && location.branchId !== data.branchId) throw new AppError("Location does not belong to the selected branch", 400);
    }
    if (data.managerId) {
      const manager = await readPrisma.employee.findUnique({ where: { id: data.managerId }, select: { id: true } });
      if (!manager) throw new AppError("Manager not found", 404);
    }
  }

  static async updateStatus(
    id: string,
    status: EmployeeStatus,
    authUser: EmployeeAuthUser,
  ) {
    const employee = await this.getEmployeeById(id);

    this.ensureCanWriteEmployee(employee, authUser);

    const updatedEmployee = await EmployeeRepository.updateStatus(id, status);

    await EmployeeRepository.syncPrimaryAppUser(id, { status });

    invalidateEmployeeReadCaches();

    return updatedEmployee;
  }


  static async bulkUpdateStatus(
    employeeIds: string[],
    status: EmployeeStatus,
    authUser: EmployeeAuthUser,
  ) {
    const requestedEmployeeIds = uniqueEmployeeIds(employeeIds);
    const employees = await EmployeeRepository.findManyByIds(requestedEmployeeIds);
    const employeeMap = new Map(employees.map((employee) => [employee.id, employee]));
    const results: EmployeeBatchResult[] = [];

    for (const employeeId of requestedEmployeeIds) {
      const employee = employeeMap.get(employeeId);

      if (!employee) {
        results.push({
          id: employeeId,
          employeeId,
          status: "FAILED",
          message: "Employee not found",
        });
        continue;
      }

      try {
        this.ensureCanWriteEmployee(employee, authUser);

        if (employee.role === Role.SUPER_ADMIN && status === EmployeeStatus.INACTIVE) {
          results.push({
            id: employee.id,
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            status: "SKIPPED",
            message: "SUPER_ADMIN employee cannot be deactivated in bulk",
          });
          continue;
        }

        if (employee.id === authUser.id && status === EmployeeStatus.INACTIVE) {
          results.push({
            id: employee.id,
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            status: "SKIPPED",
            message: "You cannot deactivate your own employee profile in bulk",
          });
          continue;
        }

        if (employee.status === status) {
          results.push({
            id: employee.id,
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            status: "SKIPPED",
            message: `Employee is already ${status}`,
          });
          continue;
        }

        const updatedEmployee = await EmployeeRepository.updateStatus(employee.id, status);
        await EmployeeRepository.syncPrimaryAppUser(employee.id, { status });

        results.push({
          id: updatedEmployee.id,
          employeeId: updatedEmployee.id,
          employeeCode: updatedEmployee.employeeCode,
          employeeName: updatedEmployee.name,
          status: "SUCCESS",
          message: `Employee ${status === EmployeeStatus.ACTIVE ? "activated" : "deactivated"} successfully`,
        });
      } catch (error) {
        const hideVendorIdentity = employee.role === Role.SUPER_ADMIN;
        results.push({
          id: hideVendorIdentity ? employeeId : employee.id,
          employeeId: hideVendorIdentity ? employeeId : employee.id,
          employeeCode: hideVendorIdentity ? null : employee.employeeCode,
          employeeName: hideVendorIdentity ? null : employee.name,
          status: "FAILED",
          message: error instanceof Error ? error.message : "Unable to update employee status",
        });
      }
    }

    invalidateEmployeeReadCaches();

    return {
      success: true,
      message: "Bulk employee status update processed",
      summary: summarizeBatchResults(results),
      results,
    };
  }

  static async bulkUpdateWorkInfo(
    data: {
      employeeIds: string[];
      department?: string;
      designation?: string;
    },
    authUser: EmployeeAuthUser,
  ) {
    const requestedEmployeeIds = uniqueEmployeeIds(data.employeeIds);
    const department = data.department?.trim();
    const designation = data.designation?.trim();

    if (!department && !designation) {
      throw new Error("Department or designation is required");
    }

    const employees = await EmployeeRepository.findManyByIds(requestedEmployeeIds);
    const employeeMap = new Map(employees.map((employee) => [employee.id, employee]));
    const results: EmployeeBatchResult[] = [];

    for (const employeeId of requestedEmployeeIds) {
      const employee = employeeMap.get(employeeId);

      if (!employee) {
        results.push({
          id: employeeId,
          employeeId,
          status: "FAILED",
          message: "Employee not found",
        });
        continue;
      }

      try {
        this.ensureCanWriteEmployee(employee, authUser);

        const nextDepartment = department || employee.department;
        const nextDesignation = designation || employee.designation;

        if (
          nextDepartment === employee.department &&
          nextDesignation === employee.designation
        ) {
          results.push({
            id: employee.id,
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            status: "SKIPPED",
            message: "Department and designation are already up to date",
          });
          continue;
        }

        const organizationLinks =
          await OrganizationService.resolveEmployeeLinks({
            department: nextDepartment ?? undefined,
            designation: nextDesignation ?? undefined,
          });
        const updatedEmployee = await EmployeeRepository.update(employee.id, {
          ...(department && { department }),
          ...(designation && { designation }),
          ...organizationLinks,
        });

        results.push({
          id: updatedEmployee.id,
          employeeId: updatedEmployee.id,
          employeeCode: updatedEmployee.employeeCode,
          employeeName: updatedEmployee.name,
          status: "SUCCESS",
          message: "Employee work information updated successfully",
        });
      } catch (error) {
        const hideVendorIdentity = employee.role === Role.SUPER_ADMIN;
        results.push({
          id: hideVendorIdentity ? employeeId : employee.id,
          employeeId: hideVendorIdentity ? employeeId : employee.id,
          employeeCode: hideVendorIdentity ? null : employee.employeeCode,
          employeeName: hideVendorIdentity ? null : employee.name,
          status: "FAILED",
          message: error instanceof Error ? error.message : "Unable to update employee work information",
        });
      }
    }

    invalidateEmployeeReadCaches();

    return {
      success: true,
      message: "Bulk employee work information update processed",
      summary: summarizeBatchResults(results),
      results,
    };
  }

  static async updateRole(id: string, role: Role, authUser: EmployeeAuthUser) {
    const employee = await this.getEmployeeById(id);

    if (
      authUser.role !== Role.SUPER_ADMIN &&
      authUser.role !== Role.ADMIN
    ) {
      throw new AppError("Only tenant administrators can update roles", 403);
    }

    this.ensureCanWriteEmployee(employee, authUser);

    if (role === Role.SUPER_ADMIN) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }

    const updatedEmployee = await EmployeeRepository.updateRole(id, role);

    await EmployeeRepository.syncPrimaryAppUser(id, { role });

    invalidateEmployeeReadCaches();

    return updatedEmployee;
  }
}
