import bcrypt from "bcryptjs";
import { EmployeeRepository } from "./employee.repository";
import { EmployeeStatus, Role, SalaryType } from "@prisma/client";
import {
  buildPaginationMeta,
  getPagination,
} from "../../shared/utils/pagination.util";
import { CacheService } from "../../utils/cache";
import { env } from "../../config/env";
import { OrganizationService } from "../organization/organization.service";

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
  private static getReadableEmployeeScope(authUser: EmployeeAuthUser) {
    if (authUser.role === Role.USER) {
      return {
        visibleEmployeeId: authUser.id,
      };
    }

    if (authUser.role === Role.ADMIN) {
      return {
        visibleRoles: [Role.USER],
      };
    }

    return {};
  }

  private static ensureCanReadEmployee(
    employee: { id: string; role: Role },
    authUser: EmployeeAuthUser,
  ) {
    if (authUser.role === Role.USER && employee.id !== authUser.id) {
      throw new Error("USER can view only own profile");
    }

    if (authUser.role === Role.ADMIN && employee.role !== Role.USER) {
      throw new Error("ADMIN can view only USER employees");
    }
  }

  private static ensureCanWriteEmployee(
    employee: { id: string; role: Role },
    authUser: EmployeeAuthUser,
  ) {
    if (authUser.role === Role.USER && employee.id !== authUser.id) {
      throw new Error("USER can update only own profile");
    }

    if (authUser.role === Role.ADMIN && employee.role !== Role.USER) {
      throw new Error("ADMIN can update only USER employees");
    }
  }

  static async createEmployee(data: any, authUser: EmployeeAuthUser) {
    const existingPhone = await EmployeeRepository.findByPhone(data.phone);

    if (existingPhone) {
      throw new Error("Employee phone number already exists");
    }

    if (data.email) {
      const existingEmail = await EmployeeRepository.findByEmail(data.email);

      if (existingEmail) {
        throw new Error("Employee email already exists");
      }
    }

    if (
      data.role !== Role.USER &&
      authUser.role !== Role.SUPER_ADMIN
    ) {
      throw new Error("Only SUPER_ADMIN can create elevated employee roles");
    }

    const count = await EmployeeRepository.countEmployees();
    const employeeCode = `EMP${String(count + 1).padStart(3, "0")}`;

    const hashedPassword = await bcrypt.hash(data.password, env.bcryptSaltRounds);
    const organizationLinks =
      await OrganizationService.resolveEmployeeLinks(data);

    const employee = await EmployeeRepository.create({
      ...data,
      ...organizationLinks,
      email: data.email || null,
      employeeCode,
      password: hashedPassword,
      joiningDate: new Date(data.joiningDate),
    });

    invalidateEmployeeReadCaches();

    return employee;
  }

  static async listEmployees(query: any, authUser: EmployeeAuthUser) {
    const { page, limit, skip, take } = getPagination(query);
    const scope = this.getReadableEmployeeScope(authUser);
    const cacheKey = CacheService.buildKey(
      EMPLOYEE_LIST_CACHE_PREFIX,
      authUser.role,
      authUser.id,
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
    const scope = this.getReadableEmployeeScope(authUser);
    const key = CacheService.buildKey(
      EMPLOYEE_OPTIONS_CACHE_PREFIX,
      authUser.role,
      authUser.id,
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
    const updatedEmployee = await EmployeeRepository.update(id, {
      ...data,
      ...organizationLinks,
      email: data.email === "" ? null : data.email,
      ...(data.joiningDate && { joiningDate: new Date(data.joiningDate) }),
    });

    invalidateEmployeeReadCaches();

    return updatedEmployee;
  }

  static async updateStatus(
    id: string,
    status: EmployeeStatus,
    authUser: EmployeeAuthUser,
  ) {
    const employee = await this.getEmployeeById(id);

    this.ensureCanWriteEmployee(employee, authUser);

    const updatedEmployee = await EmployeeRepository.updateStatus(id, status);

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

        results.push({
          id: updatedEmployee.id,
          employeeId: updatedEmployee.id,
          employeeCode: updatedEmployee.employeeCode,
          employeeName: updatedEmployee.name,
          status: "SUCCESS",
          message: `Employee ${status === EmployeeStatus.ACTIVE ? "activated" : "deactivated"} successfully`,
        });
      } catch (error) {
        results.push({
          id: employee.id,
          employeeId: employee.id,
          employeeCode: employee.employeeCode,
          employeeName: employee.name,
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
        results.push({
          id: employee.id,
          employeeId: employee.id,
          employeeCode: employee.employeeCode,
          employeeName: employee.name,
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

    if (authUser.role !== Role.SUPER_ADMIN) {
      throw new Error("Only SUPER_ADMIN can update roles");
    }

    if (
      employee.id === id &&
      employee.role === Role.SUPER_ADMIN &&
      role !== Role.SUPER_ADMIN
    ) {
      throw new Error("SUPER_ADMIN role cannot be downgraded directly");
    }

    const updatedEmployee = await EmployeeRepository.updateRole(id, role);

    invalidateEmployeeReadCaches();

    return updatedEmployee;
  }
}
