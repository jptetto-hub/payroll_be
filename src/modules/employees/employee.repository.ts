import { prisma, readPrisma } from "../../config/prisma";
import {
  AdvanceDeductionMode,
  EmployeeStatus,
  Role,
  SalaryType,
} from "@prisma/client";

type CreateEmployeeInput = {
  employeeCode: string;
  name: string;
  email?: string;
  password: string;
  phone: string;
  address?: string;
  designation?: string;
  department?: string;
  departmentId?: string | null;
  designationId?: string | null;
  salaryStructureId?: string | null;
  branchId?: string | null;
  locationId?: string | null;
  managerId?: string | null;
  joiningDate: Date;
  exitDate?: Date | null;
  salaryType: SalaryType;
  advanceDeductionMode?: AdvanceDeductionMode;
  role: Role;
  profileImage?: string;
};

export class EmployeeRepository {
  static async create(data: CreateEmployeeInput) {
    const roleDefinition = await prisma.roleDefinition.findUnique({
      where: { code: data.role },
      select: { id: true },
    });

    return prisma.employee.create({
      data: {
        ...data,
        appUsers: {
          create: {
            name: data.name,
            email: data.email || null,
            phone: data.phone,
            password: data.password,
            legacyRole: data.role,
            ...(roleDefinition && {
              roles: {
                create: {
                  role: { connect: { id: roleDefinition.id } },
                },
              },
            }),
          },
        },
      },
      select: this.defaultSelect(),
    });
  }

  static findAppUserByPhone(phone: string) {
    return prisma.appUser.findUnique({
      where: { phone },
      select: { id: true },
    });
  }

  static findByEmail(email: string) {
    return prisma.employee.findUnique({ where: { email } });
  }

  static findByPhone(phone: string) {
    return prisma.employee.findUnique({ where: { phone } });
  }

  static findById(id: string) {
    return readPrisma.employee.findUnique({
      where: { id },
      select: this.defaultSelect(),
    });
  }

  static findManyByIds(ids: string[]) {
    return readPrisma.employee.findMany({
      where: { id: { in: ids } },
      select: this.defaultSelect(),
    });
  }

  static countEmployees() {
    return readPrisma.employee.count();
  }

  static list(params: {
    search?: string;
    status?: EmployeeStatus;
    role?: Role;
    employeeIds?: string[];
    visibleRoles?: Role[];
    visibleEmployeeId?: string;
    branchIds?: string[];
    departmentIds?: string[];
    locationIds?: string[];
    salaryType?: SalaryType;
    department?: string;
    skip: number;
    take: number;
  }) {
    const normalizedSearch = params.search?.trim().toUpperCase();
    const searchedSalaryType =
      normalizedSearch === SalaryType.MONTHLY ||
      normalizedSearch === SalaryType.WEEKLY
        ? normalizedSearch
        : undefined;
    const roleFilter = params.visibleRoles
      ? {
          role: {
            in: params.role
              ? params.visibleRoles.includes(params.role)
                ? [params.role]
                : []
              : params.visibleRoles,
          },
        }
      : params.role
        ? { role: params.role }
        : {};
    const scopedEmployeeIds = params.visibleEmployeeId
      ? params.employeeIds
        ? params.employeeIds.includes(params.visibleEmployeeId)
          ? [params.visibleEmployeeId]
          : []
        : [params.visibleEmployeeId]
      : params.employeeIds;

    const where = {
      ...(params.status && { status: params.status }),
      ...roleFilter,
      ...(scopedEmployeeIds && { id: { in: scopedEmployeeIds } }),
      ...(params.salaryType && { salaryType: params.salaryType }),
      ...(params.department && { department: params.department }),
      ...((params.branchIds || params.departmentIds || params.locationIds) && {
        OR: [
          ...(params.branchIds?.map((branchId) => ({ branchId })) ?? []),
          ...(params.departmentIds?.map((departmentId) => ({ departmentId })) ?? []),
          ...(params.locationIds?.map((locationId) => ({ locationId })) ?? []),
        ],
      }),
      ...(params.search && {
        OR: [
          { name: { contains: params.search, mode: "insensitive" as const } },
          { email: { contains: params.search, mode: "insensitive" as const } },
          {
            employeeCode: {
              contains: params.search,
              mode: "insensitive" as const,
            },
          },
          {
            department: {
              contains: params.search,
              mode: "insensitive" as const,
            },
          },
          ...(searchedSalaryType ? [{ salaryType: searchedSalaryType }] : []),
        ],
      }),
    };

    return Promise.all([
      readPrisma.employee.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { createdAt: "desc" },
        select: this.defaultSelect(),
      }),
      readPrisma.employee.count({ where }),
    ]);
  }

  static options(params: {
    search?: string;
    limit: number;
    department?: string;
    designation?: string;
    salaryType?: SalaryType;
    status?: EmployeeStatus | null;
    employeeIds?: string[];
    visibleRoles?: Role[];
    visibleEmployeeId?: string;
    branchIds?: string[];
    departmentIds?: string[];
    locationIds?: string[];
  }) {
    const search = params.search?.trim();

    return readPrisma.employee.findMany({
      where: {
        ...(params.status === undefined
          ? { status: EmployeeStatus.ACTIVE }
          : params.status === null
            ? {}
            : { status: params.status }),
        ...(params.employeeIds?.length && { id: { in: params.employeeIds } }),
        ...(params.visibleRoles && { role: { in: params.visibleRoles } }),
        ...(params.visibleEmployeeId && { id: params.visibleEmployeeId }),
        ...((params.branchIds || params.departmentIds || params.locationIds) && {
          OR: [
            ...(params.branchIds?.map((branchId) => ({ branchId })) ?? []),
            ...(params.departmentIds?.map((departmentId) => ({ departmentId })) ?? []),
            ...(params.locationIds?.map((locationId) => ({ locationId })) ?? []),
          ],
        }),
        ...(params.department && {
          department: {
            contains: params.department,
            mode: "insensitive" as const,
          },
        }),
        ...(params.designation && {
          designation: {
            contains: params.designation,
            mode: "insensitive" as const,
          },
        }),
        ...(params.salaryType && { salaryType: params.salaryType }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            {
              employeeCode: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
            { phone: { contains: search } },
            {
              department: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
            {
              designation: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
          ],
        }),
      },
      take: Math.min(Math.max(params.limit, 1), 200),
      orderBy: [{ employeeCode: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        employeeCode: true,
        salaryType: true,
        advanceDeductionMode: true,
        salaryStructureId: true,
        salaryStructure: {
          select: { id: true, code: true, name: true, isActive: true },
        },
        status: true,
        role: true,
        department: true,
        designation: true,
        joiningDate: true,
        branchId: true,
        locationId: true,
      },
    });
  }

  static update(id: string, data: any) {
    return prisma.employee.update({
      where: { id },
      data,
      select: this.defaultSelect(),
    });
  }

  static updateStatus(id: string, status: EmployeeStatus) {
    return prisma.employee.update({
      where: { id },
      data: { status },
      select: this.defaultSelect(),
    });
  }

  static updateRole(id: string, role: Role) {
    return prisma.employee.update({
      where: { id },
      data: { role },
      select: this.defaultSelect(),
    });
  }

  static async syncPrimaryAppUser(
    employeeId: string,
    data: {
      name?: string;
      email?: string | null;
      phone?: string;
      password?: string;
      role?: Role;
      status?: EmployeeStatus;
    },
  ) {
    const appUser = await prisma.appUser.findFirst({
      where: { employeeId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    if (!appUser) return null;

    return prisma.appUser.update({
      where: { id: appUser.id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.email !== undefined && { email: data.email }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.password !== undefined && { password: data.password }),
        ...(data.role !== undefined && { legacyRole: data.role }),
        ...(data.status !== undefined && { status: data.status }),
      },
      select: { id: true },
    });
  }

  static defaultSelect() {
    return {
      id: true,
      employeeCode: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      designation: true,
      department: true,
      departmentId: true,
      designationId: true,
      branchId: true,
      locationId: true,
      managerId: true,
      joiningDate: true,
      exitDate: true,
      salaryType: true,
      advanceDeductionMode: true,
      salaryStructureId: true,
      salaryStructure: {
        select: { id: true, code: true, name: true, isActive: true },
      },
      branch: { select: { id: true, code: true, name: true } },
      location: { select: { id: true, code: true, name: true, timezone: true } },
      manager: { select: { id: true, employeeCode: true, name: true } },
      status: true,
      role: true,
      profileImage: true,
      createdAt: true,
      updatedAt: true,
    };
  }
}
