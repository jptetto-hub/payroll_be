import { Role } from "@prisma/client";
import { RoleRepository } from "./role.repository";
import { AppError } from "../../shared/utils/app-error";
import { PermissionService } from "../permissions/permission.service";
import { isVendorOnlyPermission } from "../../shared/security/role-policy";

const ensureNoMissing = (requested: string[], found: string[], label: string) => {
  const missing = requested.filter((item) => !found.includes(item));

  if (missing.length > 0) {
    throw new AppError(`${label} not found: ${missing.join(", ")}`, 400);
  }
};

const normalizeRole = (role: any, hideVendorPermissions = false) =>
  role
    ? {
        ...role,
        permissions: role.permissions
          .map((item: any) => item.permission)
          .filter(
            (permission: any) =>
              !hideVendorPermissions ||
              !isVendorOnlyPermission(permission.key),
          ),
      }
    : role;

type RoleActor = {
  role: Role;
};

const assertTenantRoleAdmin = (actor: RoleActor) => {
  if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
    throw new AppError("Only tenant administrators can manage roles and permissions", 403);
  }
};

const assertNoVendorPermissions = (keys: string[], actor: RoleActor) => {
  if (keys.some(isVendorOnlyPermission)) {
    throw new AppError(
      "Backup and company-control permissions cannot be assigned to tenant roles",
      403,
    );
  }
};

const assertRoleViewer = (actor: RoleActor) => {
  if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
    throw new AppError("Only tenant administrators can view roles", 403);
  }
};

export class RoleService {
  static async list(query: any, actor: RoleActor) {
    assertRoleViewer(actor);

    const roles = await RoleRepository.list({
      search: query.search,
      includeInactive: query.includeInactive === "true",
      excludeSuperAdmin: true,
    });

    return roles.map((role) =>
      normalizeRole(role, true),
    );
  }

  static async permissions(query: any, actor: RoleActor) {
    assertTenantRoleAdmin(actor);

    const permissions = await RoleRepository.permissions({
      module: query.module,
      search: query.search,
    });

    return permissions.filter(
      (permission) => !isVendorOnlyPermission(permission.key),
    );
  }

  static async getById(id: string, actor?: RoleActor) {
    if (actor) {
      assertRoleViewer(actor);
    }

    const role = await RoleRepository.findById(id);

    if (!role) {
      throw new AppError("Role not found", 404);
    }


    if (actor && role.code === Role.SUPER_ADMIN) {
      throw new AppError("Vendor Super Admin is not a tenant role", 403);
    }

    return normalizeRole(
      role,
      Boolean(actor),
    );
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
    assertTenantRoleAdmin(actor);

    if (data.code === Role.SUPER_ADMIN) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }

    const existing = await RoleRepository.findByCode(data.code);

    if (existing) {
      throw new AppError("Role code already exists", 400);
    }

    const permissionKeys = data.permissionKeys ?? [];
    assertNoVendorPermissions(permissionKeys, actor);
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

    return normalizeRole(role, true);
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
    assertTenantRoleAdmin(actor);

    const existing = await this.getById(id, actor);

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

    return normalizeRole(role, true);
  }

  static async updatePermissions(
    id: string,
    permissionKeys: string[],
    actor: RoleActor,
  ) {
    assertTenantRoleAdmin(actor);

    const existingRaw = await RoleRepository.findById(id);
    if (!existingRaw) {
      throw new AppError("Role not found", 404);
    }
    if (existingRaw.code === Role.SUPER_ADMIN) {
      throw new AppError("Vendor Super Admin is not a tenant role", 403);
    }

    assertNoVendorPermissions(permissionKeys, actor);
    const uniquePermissionKeys = [...new Set(permissionKeys)];
    const permissions = await RoleRepository.permissionsByKeys(uniquePermissionKeys);

    ensureNoMissing(
      uniquePermissionKeys,
      permissions.map((permission) => permission.key),
      "Permission",
    );

    const role = await RoleRepository.replacePermissions(
      id,
      permissions.map((permission) => permission.id),
    );

    await PermissionService.clearActionPermissionCache();

    return normalizeRole(role, true);
  }
}
