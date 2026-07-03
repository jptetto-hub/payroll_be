import bcrypt from "bcryptjs";
import { Role, UserStatus } from "@prisma/client";
import { UserRepository } from "./user.repository";
import { buildPaginationMeta, getPagination } from "../../shared/utils/pagination.util";
import { env } from "../../config/env";
import { AppError } from "../../shared/utils/app-error";
import { PermissionService } from "../permissions/permission.service";

const normalizeRoleCodes = (roleCodes: string[] | undefined, legacyRole: Role) =>
  [...new Set(roleCodes?.length ? roleCodes : [legacyRole])];

const ensureNoMissing = (requested: string[], found: string[], label: string) => {
  const missing = requested.filter((item) => !found.includes(item));

  if (missing.length > 0) {
    throw new AppError(`${label} not found: ${missing.join(", ")}`, 400);
  }
};

const assertCanManageTarget = (target: { legacyRole: Role; id: string }, actor: {
  appUserId?: string | null;
  role: Role;
}) => {
  if (actor.role !== Role.SUPER_ADMIN) {
    throw new AppError("Only SUPER_ADMIN can manage application users", 403);
  }

  if (target.legacyRole === Role.SUPER_ADMIN && actor.appUserId === target.id) {
    return;
  }
};

export class UserService {
  static async list(query: any) {
    const { page, limit, skip, take } = getPagination(query);
    const [users, total] = await UserRepository.list({
      search: query.search,
      status: query.status,
      roleCode: query.roleCode,
      employeeId: query.employeeId,
      skip,
      take,
    });

    return {
      data: users,
      pagination: buildPaginationMeta(total, page, limit),
    };
  }

  static async getById(id: string) {
    const user = await UserRepository.findById(id);

    if (!user) {
      throw new AppError("User not found", 404);
    }

    return user;
  }

  static async create(data: {
    name: string;
    phone: string;
    email?: string | null;
    password: string;
    employeeId?: string | null;
    legacyRole: Role;
    roleCodes?: string[];
    permissionKeys?: string[];
  }) {
    const existingPhone = await UserRepository.findByPhone(data.phone);

    if (existingPhone) {
      throw new AppError("User phone number already exists", 400);
    }

    if (data.employeeId) {
      const employee = await UserRepository.findEmployee(data.employeeId);

      if (!employee) {
        throw new AppError("Linked employee not found", 404);
      }
    }

    const roleCodes = normalizeRoleCodes(data.roleCodes, data.legacyRole);
    const roles = await UserRepository.rolesByCodes(roleCodes);

    ensureNoMissing(roleCodes, roles.map((role) => role.code), "Role");

    const permissionKeys = data.permissionKeys ?? [];
    const permissions = permissionKeys.length
      ? await UserRepository.permissionsByKeys(permissionKeys)
      : [];

    ensureNoMissing(
      permissionKeys,
      permissions.map((permission) => permission.key),
      "Permission",
    );

    const password = await bcrypt.hash(data.password, env.bcryptSaltRounds);
    const user = await UserRepository.create({
      name: data.name,
      phone: data.phone,
      email: data.email || null,
      password,
      employee: data.employeeId
        ? { connect: { id: data.employeeId } }
        : undefined,
      legacyRole: data.legacyRole,
      roles: {
        create: roles.map((role) => ({
          role: { connect: { id: role.id } },
        })),
      },
      permissions: {
        create: permissions.map((permission) => ({
          permission: { connect: { id: permission.id } },
          effect: "ALLOW",
        })),
      },
    });

    await PermissionService.clearActionPermissionCache();

    return user;
  }

  static async update(
    id: string,
    data: {
      name?: string;
      phone?: string;
      email?: string | null;
      employeeId?: string | null;
      legacyRole?: Role;
      status?: UserStatus;
    },
    actor: { appUserId?: string | null; role: Role },
  ) {
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    if (
      existing.legacyRole === Role.SUPER_ADMIN &&
      data.legacyRole &&
      data.legacyRole !== Role.SUPER_ADMIN
    ) {
      throw new AppError("SUPER_ADMIN user cannot be downgraded from this endpoint", 400);
    }

    if (
      actor.appUserId === id &&
      data.status &&
      data.status !== UserStatus.ACTIVE
    ) {
      throw new AppError("You cannot deactivate your own user account", 400);
    }

    if (data.phone && data.phone !== existing.phone) {
      const phoneOwner = await UserRepository.findByPhone(data.phone);

      if (phoneOwner && phoneOwner.id !== id) {
        throw new AppError("User phone number already exists", 400);
      }
    }

    if (data.employeeId) {
      const employee = await UserRepository.findEmployee(data.employeeId);

      if (!employee) {
        throw new AppError("Linked employee not found", 404);
      }
    }

    const user = await UserRepository.update(id, {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.phone !== undefined && { phone: data.phone }),
      ...(data.email !== undefined && { email: data.email || null }),
      ...(data.legacyRole !== undefined && { legacyRole: data.legacyRole }),
      ...(data.status !== undefined && { status: data.status }),
      ...(data.employeeId !== undefined && {
        employee: data.employeeId
          ? { connect: { id: data.employeeId } }
          : { disconnect: true },
      }),
    });

    await PermissionService.clearActionPermissionCache();

    return user;
  }

  static async updateStatus(
    id: string,
    status: UserStatus,
    actor: { appUserId?: string | null; role: Role },
  ) {
    return this.update(id, { status }, actor);
  }

  static async resetPassword(id: string, password: string, actor: {
    appUserId?: string | null;
    role: Role;
  }) {
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    const hashedPassword = await bcrypt.hash(password, env.bcryptSaltRounds);

    return UserRepository.update(id, {
      password: hashedPassword,
      lastPasswordChangeAt: new Date(),
    });
  }

  static async assignRoles(
    id: string,
    roleCodes: string[],
    actor: { appUserId?: string | null; role: Role },
  ) {
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    if (
      existing.legacyRole === Role.SUPER_ADMIN &&
      !roleCodes.includes(Role.SUPER_ADMIN)
    ) {
      throw new AppError("SUPER_ADMIN role assignment cannot be removed here", 400);
    }

    const uniqueRoleCodes = [...new Set(roleCodes)];
    const roles = await UserRepository.rolesByCodes(uniqueRoleCodes);

    ensureNoMissing(uniqueRoleCodes, roles.map((role) => role.code), "Role");

    const user = await UserRepository.replaceRoles(
      id,
      roles.map((role) => role.id),
    );

    await PermissionService.clearActionPermissionCache();

    return user;
  }

  static async assignPermissions(
    id: string,
    permissions: { key: string; effect: "ALLOW" | "DENY" }[],
    actor: { appUserId?: string | null; role: Role },
  ) {
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    const uniquePermissions = [...new Map(
      permissions.map((permission) => [permission.key, permission]),
    ).values()];
    const permissionRows = await UserRepository.permissionsByKeys(
      uniquePermissions.map((permission) => permission.key),
    );

    ensureNoMissing(
      uniquePermissions.map((permission) => permission.key),
      permissionRows.map((permission) => permission.key),
      "Permission",
    );

    const permissionIdByKey = new Map(
      permissionRows.map((permission) => [permission.key, permission.id]),
    );
    const user = await UserRepository.replacePermissions(
      id,
      uniquePermissions.map((permission) => ({
        permissionId: permissionIdByKey.get(permission.key)!,
        effect: permission.effect,
      })),
    );

    await PermissionService.clearActionPermissionCache();

    return user;
  }
}
