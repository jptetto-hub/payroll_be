import { Prisma } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";

const departmentSelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      designations: true,
      employees: true,
    },
  },
} satisfies Prisma.DepartmentSelect;

const designationSelect = {
  id: true,
  departmentId: true,
  parentDesignationId: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  department: {
    select: {
      id: true,
      name: true,
      isActive: true,
    },
  },
  parentDesignation: {
    select: {
      id: true,
      name: true,
    },
  },
  _count: {
    select: {
      childDesignations: true,
      employees: true,
    },
  },
} satisfies Prisma.DesignationSelect;

export class OrganizationRepository {
  static listDepartments(params: {
    search?: string;
    includeInactive?: boolean;
  }) {
    const search = params.search?.trim();

    return readPrisma.department.findMany({
      where: {
        ...(!params.includeInactive && { isActive: true }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }),
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: departmentSelect,
    });
  }

  static listDesignations(params: {
    departmentId?: string;
    parentDesignationId?: string | null;
    search?: string;
    includeInactive?: boolean;
  }) {
    const search = params.search?.trim();

    return readPrisma.designation.findMany({
      where: {
        ...(params.departmentId && { departmentId: params.departmentId }),
        ...(params.parentDesignationId !== undefined && {
          parentDesignationId: params.parentDesignationId,
        }),
        ...(!params.includeInactive && { isActive: true }),
        ...(search && {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }),
      },
      orderBy: [
        { department: { name: "asc" } },
        { parentDesignationId: "asc" },
        { name: "asc" },
      ],
      select: designationSelect,
    });
  }

  static findDepartmentById(id: string) {
    return readPrisma.department.findUnique({
      where: { id },
      select: departmentSelect,
    });
  }

  static findDepartmentByName(name: string) {
    return readPrisma.department.findFirst({
      where: { name: { equals: name.trim(), mode: "insensitive" } },
      select: departmentSelect,
    });
  }

  static findDesignationById(id: string) {
    return readPrisma.designation.findUnique({
      where: { id },
      select: designationSelect,
    });
  }

  static findDesignationByName(departmentId: string, name: string) {
    return readPrisma.designation.findFirst({
      where: {
        departmentId,
        name: { equals: name.trim(), mode: "insensitive" },
      },
      select: designationSelect,
    });
  }

  static createDepartment(data: {
    name: string;
    description?: string | null;
  }) {
    return prisma.department.create({
      data,
      select: departmentSelect,
    });
  }

  static async updateDepartment(
    id: string,
    data: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      const department = await tx.department.update({
        where: { id },
        data,
        select: departmentSelect,
      });

      if (data.name !== undefined) {
        await tx.employee.updateMany({
          where: { departmentId: id },
          data: { department: department.name },
        });
      }

      if (data.isActive === false) {
        await tx.designation.updateMany({
          where: { departmentId: id },
          data: { isActive: false },
        });
      }

      return department;
    });
  }

  static createDesignation(data: {
    departmentId: string;
    parentDesignationId?: string | null;
    name: string;
    description?: string | null;
  }) {
    return prisma.designation.create({
      data,
      select: designationSelect,
    });
  }

  static async updateDesignation(
    id: string,
    data: {
      departmentId?: string;
      parentDesignationId?: string | null;
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      const designation = await tx.designation.update({
        where: { id },
        data,
        select: designationSelect,
      });

      if (data.name !== undefined || data.departmentId !== undefined) {
        await tx.employee.updateMany({
          where: { designationId: id },
          data: {
            designation: designation.name,
            departmentId: designation.departmentId,
            department: designation.department.name,
          },
        });
      }

      return designation;
    });
  }
}
