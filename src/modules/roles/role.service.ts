import { Role } from "@prisma/client";
import { RoleRepository } from "./role.repository";
import { AppError } from "../../shared/utils/app-error";
import { PermissionService } from "../permissions/permission.service";

const ensureNoMissing = (requested: string[], found: string[], label: string) => {
  const missing = requested.filter((item) => !found.includes(item));

  if (missing.length > 0) {
    throw new AppError(`${label} not found: ${missing.join(", ")}`, 400);
  }
};

const normalizeRole = (role: any) =>
  role
    ? {
        ...role,
        permissions: role.permissions.map((item: any) => item.permission),
      }
    : role;

type RoleActor = {
  role: Role;
};

const assertSuperAdmin = (actor: RoleActor) => {
  if (actor.role !== Role.SUPER_ADMIN) {
    throw new AppError("Only SUPER_ADMIN can manage roles and permissions", 403);
  }
};

export class RoleService {
  static async list(query: any, actor: RoleActor) {
    assertSuperAdmin(actor);

    const roles = await RoleRepository.list({
      search: query.search,
      includeInactive: query.includeInactive === "true",
    });

    return roles.map(normalizeRole);
  }

  static async permissions(query: any, actor: RoleActor) {
    assertSuperAdmin(actor);

    return RoleRepository.permissions({
      module: query.module,
      search: query.search,
    });
  }

  static async getById(id: string, actor?: RoleActor) {
    if (actor) {
      assertSuperAdmin(actor);
    }

    const role = await RoleRepository.findById(id);

    if (!role) {
      throw new AppError("Role not found", 404);
    }

    return normalizeRole(role);
  }

  static async create(
    data: {
      code: string;
      name: string;
      description?: string | null;
      permissionKeys?: string[];
    },
    actor: RoleActor,
  ) {
    assertSuperAdmin(actor);

    const existing = await RoleRepository.findByCode(data.code);

    if (existing) {
      throw new AppError("Role code already exists", 400);
    }

    const permissionKeys = data.permissionKeys ?? [];
    const permissions = permissionKeys.length
      ? await RoleRepository.permissionsByKeys(permissionKeys)
      : [];

    ensureNoMissing(
      permissionKeys,
      permissions.map((permission) => permission.key),
      "Permission",
    );

    const role = await RoleRepository.create({
      code: data.code,
      name: data.name,
      description: data.description ?? null,
      isSystem: false,
      isActive: true,
      permissions: {
        create: permissions.map((permission) => ({
          permission: { connect: { id: permission.id } },
        })),
      },
    });

    await PermissionService.clearActionPermissionCache();

    return normalizeRole(role);
  }

  static async update(
    id: string,
    data: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
    actor: RoleActor,
  ) {
    assertSuperAdmin(actor);

    const existing = await this.getById(id);

    if (existing.isSystem && data.isActive === false) {
      throw new AppError("System roles cannot be deactivated", 400);
    }

    const role = await RoleRepository.update(id, {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.description !== undefined && {
        description: data.description ?? null,
      }),
      ...(data.isActive !== undefined && { isActive: data.isActive }),
    });

    await PermissionService.clearActionPermissionCache();

    return normalizeRole(role);
  }

  static async updatePermissions(
    id: string,
    permissionKeys: string[],
    actor: RoleActor,
  ) {
    assertSuperAdmin(actor);

    const existing = await this.getById(id);
    const uniquePermissionKeys = [...new Set(permissionKeys)];
    const permissions = await RoleRepository.permissionsByKeys(uniquePermissionKeys);

    ensureNoMissing(
      uniquePermissionKeys,
      permissions.map((permission) => permission.key),
      "Permission",
    );

    if (existing.code === "SUPER_ADMIN") {
      const allPermissions = await PermissionService.getAllPermissionKeys();
      const missing = allPermissions.filter(
        (permission) => !uniquePermissionKeys.includes(permission),
      );

      if (missing.length > 0) {
        throw new AppError("SUPER_ADMIN must keep all permissions", 400);
      }
    }

    const role = await RoleRepository.replacePermissions(
      id,
      permissions.map((permission) => permission.id),
    );

    await PermissionService.clearActionPermissionCache();

    return normalizeRole(role);
  }
}
