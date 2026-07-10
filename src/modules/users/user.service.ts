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

type UserActor = {
  appUserId?: string | null;
  role: Role;
};

const assertSuperAdmin = (actor: UserActor) => {
  if (actor.role !== Role.SUPER_ADMIN) {
    throw new AppError("Only SUPER_ADMIN can manage application users", 403);
  }
};

const assertCanManageTarget = (target: { legacyRole: Role; id: string }, actor: {
  appUserId?: string | null;
  role: Role;
}) => {
  assertSuperAdmin(actor);

  if (target.legacyRole === Role.SUPER_ADMIN && actor.appUserId === target.id) {
    return;
  }
};


type UserBatchResult = {
  userId: string | null;
  employeeId?: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  name?: string | null;
  phone?: string | null;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  message: string;
};

const buildUserBatchResult = (
  user: Awaited<ReturnType<typeof UserRepository.findById>> | null,
  status: UserBatchResult["status"],
  message: string,
): UserBatchResult => ({
  userId: user?.id ?? null,
  employeeId: user?.employeeId ?? null,
  employeeCode: user?.employee?.employeeCode ?? user?.phone ?? null,
  employeeName: user?.employee?.name ?? user?.name ?? null,
  name: user?.name ?? null,
  phone: user?.phone ?? null,
  status,
  message,
});

const buildUserBatchSummary = (totalSelected: number, results: UserBatchResult[]) => ({
  totalSelected,
  processed: results.filter((item) => item.status === "SUCCESS").length,
  skipped: results.filter((item) => item.status === "SKIPPED").length,
  failed: results.filter((item) => item.status === "FAILED").length,
});

export class UserService {
  static async list(query: any, actor: UserActor) {
    assertSuperAdmin(actor);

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

  static async getById(id: string, actor?: UserActor) {
    if (actor) {
      assertSuperAdmin(actor);
    }

    const user = await UserRepository.findById(id);

    if (!user) {
      throw new AppError("User not found", 404);
    }

    return user;
  }

  static async create(
    data: {
      name: string;
      phone: string;
      email?: string | null;
      password: string;
      employeeId?: string | null;
      legacyRole: Role;
      roleCodes?: string[];
      permissionKeys?: string[];
    },
    actor: UserActor,
  ) {
    assertSuperAdmin(actor);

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

  static async bulkUpdateStatus(
    userIds: string[],
    status: UserStatus,
    actor: { appUserId?: string | null; role: Role },
  ) {
    assertSuperAdmin(actor);

    const uniqueIds = [...new Set(userIds)];
    const results: UserBatchResult[] = [];

    for (const userId of uniqueIds) {
      try {
        const existing = await UserRepository.findById(userId);

        if (!existing) {
          results.push({
            userId,
            employeeCode: null,
            employeeName: null,
            status: "FAILED",
            message: "User not found",
          });
          continue;
        }

        if (actor.appUserId === userId && status !== UserStatus.ACTIVE) {
          results.push(buildUserBatchResult(existing, "SKIPPED", "You cannot deactivate or suspend your own account"));
          continue;
        }

        if (existing.status === status) {
          results.push(buildUserBatchResult(existing, "SKIPPED", `User is already ${status}`));
          continue;
        }

        const updated = await this.updateStatus(userId, status, actor);
        results.push(buildUserBatchResult(updated, "SUCCESS", `Status changed to ${status}`));
      } catch (error) {
        const existing = await UserRepository.findById(userId).catch(() => null);
        results.push(
          buildUserBatchResult(
            existing,
            "FAILED",
            error instanceof Error ? error.message : "Failed to update user status",
          ),
        );
      }
    }

    return {
      success: true,
      message: "Bulk user status processed",
      summary: buildUserBatchSummary(uniqueIds.length, results),
      results,
    };
  }

  static async bulkAssignRoles(
    userIds: string[],
    roleCodes: string[],
    actor: { appUserId?: string | null; role: Role },
  ) {
    assertSuperAdmin(actor);

    const uniqueIds = [...new Set(userIds)];
    const uniqueRoleCodes = [...new Set(roleCodes)];
    const roles = await UserRepository.rolesByCodes(uniqueRoleCodes);

    ensureNoMissing(uniqueRoleCodes, roles.map((role) => role.code), "Role");

    const results: UserBatchResult[] = [];

    for (const userId of uniqueIds) {
      try {
        const existing = await UserRepository.findById(userId);

        if (!existing) {
          results.push({
            userId,
            employeeCode: null,
            employeeName: null,
            status: "FAILED",
            message: "User not found",
          });
          continue;
        }

        if (
          existing.legacyRole === Role.SUPER_ADMIN &&
          !uniqueRoleCodes.includes(Role.SUPER_ADMIN)
        ) {
          results.push(buildUserBatchResult(existing, "SKIPPED", "SUPER_ADMIN role assignment cannot be removed here"));
          continue;
        }

        const updated = await this.assignRoles(userId, uniqueRoleCodes, actor);
        results.push(buildUserBatchResult(updated, "SUCCESS", "Roles updated successfully"));
      } catch (error) {
        const existing = await UserRepository.findById(userId).catch(() => null);
        results.push(
          buildUserBatchResult(
            existing,
            "FAILED",
            error instanceof Error ? error.message : "Failed to assign roles",
          ),
        );
      }
    }

    return {
      success: true,
      message: "Bulk user roles processed",
      summary: buildUserBatchSummary(uniqueIds.length, results),
      results,
    };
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
