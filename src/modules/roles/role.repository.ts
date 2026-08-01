import { Prisma } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";

const roleSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isSystem: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  permissions: {
    select: {
      permission: {
        select: {
          id: true,
          key: true,
          module: true,
          action: true,
          description: true,
        },
      },
    },
    orderBy: {
      permission: {
        key: "asc",
      },
    },
  },
} satisfies Prisma.RoleDefinitionSelect;

export class RoleRepository {
  static list(params: {
    search?: string;
    includeInactive?: boolean;
    excludeSuperAdmin?: boolean;
  }) {
    const search = params.search?.trim();
    const where: Prisma.RoleDefinitionWhereInput = {
      ...(!params.includeInactive && { isActive: true }),
      ...(params.excludeSuperAdmin && { code: { not: "SUPER_ADMIN" } }),
      ...(search && {
        OR: [
          { code: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      }),
    };

    return readPrisma.roleDefinition.findMany({
      where,
      orderBy: [{ isSystem: "desc" }, { code: "asc" }],
      select: roleSelect,
    });
  }

  static findById(id: string) {
    return readPrisma.roleDefinition.findUnique({
      where: { id },
      select: roleSelect,
    });
  }

  static findByCode(code: string) {
    return prisma.roleDefinition.findUnique({
      where: { code },
      select: roleSelect,
    });
  }

  static permissions(params: { module?: string; search?: string }) {
    const search = params.search?.trim();

    return readPrisma.permission.findMany({
      where: {
        ...(params.module && { module: params.module }),
        ...(search && {
          OR: [
            { key: { contains: search, mode: "insensitive" } },
            { module: { contains: search, mode: "insensitive" } },
            { action: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }),
      },
      orderBy: [{ module: "asc" }, { key: "asc" }],
    });
  }

  static permissionsByKeys(keys: string[]) {
    return prisma.permission.findMany({
      where: { key: { in: keys } },
      select: { id: true, key: true },
    });
  }

  static create(data: Prisma.RoleDefinitionCreateInput) {
    return prisma.roleDefinition.create({
      data,
      select: roleSelect,
    });
  }

  static update(id: string, data: Prisma.RoleDefinitionUpdateInput) {
    return prisma.roleDefinition.update({
      where: { id },
      data,
      select: roleSelect,
    });
  }

  static async replacePermissions(roleId: string, permissionIds: string[]) {
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId } }),
      prisma.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
        skipDuplicates: true,
      }),
    ]);

    return this.findById(roleId);
  }
}
