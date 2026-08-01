import { Prisma, Role, UserStatus } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";

const userSelect = {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  phone: true,
  status: true,
  legacyRole: true,
  mfaEnabled: true,
  lastLoginAt: true,
  lastPasswordChangeAt: true,
  createdAt: true,
  updatedAt: true,
  employee: {
    select: {
      id: true,
      employeeCode: true,
      name: true,
      status: true,
      role: true,
    },
  },
  roles: {
    select: {
      role: {
        select: {
          id: true,
          code: true,
          name: true,
          isSystem: true,
          isActive: true,
        },
      },
    },
  },
  permissions: {
    select: {
      effect: true,
      permission: {
        select: {
          id: true,
          key: true,
          module: true,
          action: true,
        },
      },
    },
  },
} satisfies Prisma.AppUserSelect;

export class UserRepository {
  static list(params: {
    search?: string;
    status?: UserStatus;
    roleCode?: string;
    employeeId?: string;
    excludeSuperAdmin?: boolean;
    skip: number;
    take: number;
  }) {
    const search = params.search?.trim();
    const where: Prisma.AppUserWhereInput = {
      ...(params.status && { status: params.status }),
      ...(params.employeeId && { employeeId: params.employeeId }),
      ...(params.excludeSuperAdmin && {
        AND: [
          { legacyRole: { not: "SUPER_ADMIN" } },
          { roles: { none: { role: { code: "SUPER_ADMIN" } } } },
        ],
      }),
      ...(params.roleCode && {
        roles: {
          some: {
            role: {
              code: params.roleCode,
            },
          },
        },
      }),
      ...(search && {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { phone: { contains: search } },
          {
            employee: {
              employeeCode: { contains: search, mode: "insensitive" },
            },
          },
        ],
      }),
    };

    return Promise.all([
      readPrisma.appUser.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { createdAt: "desc" },
        select: userSelect,
      }),
      readPrisma.appUser.count({ where }),
    ]);
  }

  static findById(id: string) {
    return readPrisma.appUser.findUnique({
      where: { id },
      select: userSelect,
    });
  }

  static findByPhone(phone: string) {
    return prisma.appUser.findUnique({
      where: { phone },
      select: { id: true },
    });
  }

  static findByEmployeeId(employeeId: string) {
    return readPrisma.appUser.findFirst({
      where: { employeeId },
      select: { id: true, name: true, phone: true },
    });
  }

  static findEmployee(employeeId: string) {
    return prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        role: true,
      },
    });
  }

  static create(data: Prisma.AppUserCreateInput) {
    return prisma.appUser.create({
      data,
      select: userSelect,
    });
  }

  static update(id: string, data: Prisma.AppUserUpdateInput) {
    return prisma.appUser.update({
      where: { id },
      data,
      select: userSelect,
    });
  }

  static resetMfa(id: string) {
    return prisma.appUser.update({
      where: { id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaPendingSecretEncrypted: null,
        mfaPendingExpiresAt: null,
      },
      select: userSelect,
    });
  }

  static rolesByCodes(codes: string[]) {
    return prisma.roleDefinition.findMany({
      where: {
        code: { in: codes },
        isActive: true,
      },
      select: {
        id: true,
        code: true,
        permissions: {
          select: {
            permission: {
              select: { key: true },
            },
          },
        },
      },
    });
  }

  static permissionsByKeys(keys: string[]) {
    return prisma.permission.findMany({
      where: { key: { in: keys } },
      select: { id: true, key: true },
    });
  }

  static async replaceRoles(userId: string, roleIds: string[]) {
    await prisma.$transaction([
      prisma.userRoleAssignment.deleteMany({ where: { userId } }),
      prisma.userRoleAssignment.createMany({
        data: roleIds.map((roleId) => ({ userId, roleId })),
        skipDuplicates: true,
      }),
    ]);

    return this.findById(userId);
  }

  static async syncLegacyRoleToEmployee(userId: string, role: Role) {
    await prisma.$transaction(async (tx) => {
      const user = await tx.appUser.update({
        where: { id: userId },
        data: { legacyRole: role },
        select: { employeeId: true },
      });

      if (user.employeeId) {
        await tx.employee.update({
          where: { id: user.employeeId },
          data: { role },
        });
      }
    });

    return this.findById(userId);
  }

  static async replacePermissions(
    userId: string,
    permissions: { permissionId: string; effect: "ALLOW" | "DENY" }[],
  ) {
    await prisma.$transaction([
      prisma.userPermissionAssignment.deleteMany({ where: { userId } }),
      prisma.userPermissionAssignment.createMany({
        data: permissions.map((permission) => ({
          userId,
          permissionId: permission.permissionId,
          effect: permission.effect,
        })),
        skipDuplicates: true,
      }),
    ]);

    return this.findById(userId);
  }
}
