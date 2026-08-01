import bcrypt from "bcryptjs";
import { Role, UserStatus } from "@prisma/client";
import { UserRepository } from "./user.repository";
import { buildPaginationMeta, getPagination } from "../../shared/utils/pagination.util";
import { env } from "../../config/env";
import { AppError } from "../../shared/utils/app-error";
import { PermissionService } from "../permissions/permission.service";
import { isVendorOnlyPermission } from "../../shared/security/role-policy";
import { AuthSessionService } from "../auth/auth-session.service";

const normalizeRoleCodes = (roleCodes: string[] | undefined, legacyRole: Role) =>
  [...new Set(roleCodes?.length ? roleCodes : [legacyRole])];

const ROLE_PRECEDENCE: Role[] = [
  Role.ADMIN,
  Role.HR_MANAGER,
  Role.ATTENDANCE_MANAGER,
  Role.PAYROLL_MANAGER,
  Role.ACCOUNTANT,
  Role.MANAGEMENT_VIEWER,
  Role.EMPLOYEE_USER,
];

const resolvePrimaryRole = (roleCodes: string[], fallback: Role) =>
  ROLE_PRECEDENCE.find((role) => roleCodes.includes(role)) ?? fallback;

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

const assertTenantUserAdmin = (actor: UserActor) => {
  if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.ADMIN) {
    throw new AppError("Only tenant administrators can manage users", 403);
  }
};

const assertNoVendorPermissions = (
  permissionKeys: string[],
  _actor: UserActor,
) => {
  if (permissionKeys.some(isVendorOnlyPermission)) {
    throw new AppError(
      "Backup and company-control permissions cannot be assigned to tenant users",
      403,
    );
  }
};

const assertAssignableRoles = (
  roles: Array<{
    code: string;
    permissions?: Array<{ permission: { key: string } }>;
  }>,
  _actor: UserActor,
) => {
  if (roles.some((role) => role.code === Role.SUPER_ADMIN)) {
    throw new AppError(
      "Vendor Super Admins can be created only in the Admin Portal",
      403,
    );
  }

  if (
    roles.some((role) =>
      role.permissions?.some((item) =>
        isVendorOnlyPermission(item.permission.key),
      ),
    )
  ) {
    throw new AppError(
      "A selected role contains vendor-only permissions",
      403,
    );
  }
};

const sanitizeUserForActor = (user: any, actor: UserActor) => {
  if (!user) return user;

  return {
    ...user,
    roles: user.roles?.filter(
      (assignment: any) => assignment.role?.code !== Role.SUPER_ADMIN,
    ),
    permissions: user.permissions?.filter(
      (assignment: any) =>
        !isVendorOnlyPermission(assignment.permission?.key),
    ),
  };
};

const assertCanManageTarget = (target: { legacyRole: Role; id: string }, actor: {
  appUserId?: string | null;
  role: Role;
}) => {
  assertTenantUserAdmin(actor);

  if (target.legacyRole === Role.SUPER_ADMIN) {
    throw new AppError("Legacy tenant SUPER_ADMIN users are unavailable", 403);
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
    assertTenantUserAdmin(actor);

    const { page, limit, skip, take } = getPagination(query);
    const [users, total] = await UserRepository.list({
      search: query.search,
      status: query.status,
      roleCode: query.roleCode,
      employeeId: query.employeeId,
      excludeSuperAdmin: true,
      skip,
      take,
    });

    return {
      data: users.map((user) => sanitizeUserForActor(user, actor)),
      pagination: buildPaginationMeta(total, page, limit),
    };
  }

  static async getById(id: string, actor?: UserActor) {
    if (actor) {
      assertTenantUserAdmin(actor);
    }

    const user = await UserRepository.findById(id);

    if (!user) {
      throw new AppError("User not found", 404);
    }


    if (actor && user.legacyRole === Role.SUPER_ADMIN) {
      throw new AppError("Legacy tenant SUPER_ADMIN users are unavailable", 403);
    }

    return actor ? sanitizeUserForActor(user, actor) : user;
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
    assertTenantUserAdmin(actor);

    const existingPhone = await UserRepository.findByPhone(data.phone);

    if (existingPhone) {
      throw new AppError("User phone number already exists", 400);
    }

    if (data.employeeId) {
      const employee = await UserRepository.findEmployee(data.employeeId);

      if (!employee) {
        throw new AppError("Linked employee not found", 404);
      }

      if (employee.role === Role.SUPER_ADMIN) {
        throw new AppError("Legacy tenant SUPER_ADMIN employees are unavailable", 403);
      }

      const linkedUser = await UserRepository.findByEmployeeId(data.employeeId);
      if (linkedUser) {
        throw new AppError(
          `Employee already has a login account: ${linkedUser.name}`,
          409,
        );
      }
    }

    const roleCodes = normalizeRoleCodes(data.roleCodes, data.legacyRole);

    if (
      data.legacyRole === Role.SUPER_ADMIN ||
      roleCodes.includes(Role.SUPER_ADMIN)
    ) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }

    const roles = await UserRepository.rolesByCodes(roleCodes);

    ensureNoMissing(roleCodes, roles.map((role) => role.code), "Role");
    assertAssignableRoles(roles, actor);

    const permissionKeys = data.permissionKeys ?? [];
    assertNoVendorPermissions(permissionKeys, actor);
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

    const syncedUser = data.employeeId
      ? await UserRepository.syncLegacyRoleToEmployee(user.id, data.legacyRole)
      : user;

    await PermissionService.clearActionPermissionCache();

    return sanitizeUserForActor(syncedUser, actor);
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

    if (data.legacyRole === Role.SUPER_ADMIN) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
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

      if (employee.role === Role.SUPER_ADMIN) {
        throw new AppError("Legacy tenant SUPER_ADMIN employees are unavailable", 403);
      }


      const linkedUser = await UserRepository.findByEmployeeId(data.employeeId);
      if (linkedUser && linkedUser.id !== id) {
        throw new AppError(
          `Employee already has a login account: ${linkedUser.name}`,
          409,
        );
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

    const syncedUser =
      data.legacyRole !== undefined
        ? await UserRepository.syncLegacyRoleToEmployee(
            user.id,
            data.legacyRole,
          )
        : user;

    await PermissionService.clearActionPermissionCache();

    return sanitizeUserForActor(syncedUser, actor);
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
    assertTenantUserAdmin(actor);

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
            existing?.legacyRole === Role.SUPER_ADMIN
              ? null
              : existing,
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
    assertTenantUserAdmin(actor);

    const uniqueIds = [...new Set(userIds)];
    const uniqueRoleCodes = [...new Set(roleCodes)];

    if (uniqueRoleCodes.includes(Role.SUPER_ADMIN)) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }
    const roles = await UserRepository.rolesByCodes(uniqueRoleCodes);

    ensureNoMissing(uniqueRoleCodes, roles.map((role) => role.code), "Role");
    assertAssignableRoles(roles, actor);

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
            existing?.legacyRole === Role.SUPER_ADMIN
              ? null
              : existing,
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

  static async resetMfa(id: string, actor: {
    appUserId?: string | null;
    role: Role;
  }) {
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    if (actor.appUserId === id) {
      throw new AppError(
        "Ask another administrator to reset MFA for your account",
        400,
      );
    }

    const user = await UserRepository.resetMfa(id);
    await AuthSessionService.revokeAllForUser(id);
    return sanitizeUserForActor(user, actor);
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

    if (uniqueRoleCodes.includes(Role.SUPER_ADMIN)) {
      throw new AppError(
        "Vendor Super Admins can be created only in the Admin Portal",
        403,
      );
    }
    const roles = await UserRepository.rolesByCodes(uniqueRoleCodes);

    ensureNoMissing(uniqueRoleCodes, roles.map((role) => role.code), "Role");
    assertAssignableRoles(roles, actor);

    await UserRepository.replaceRoles(
      id,
      roles.map((role) => role.id),
    );
    const primaryRole = resolvePrimaryRole(
      uniqueRoleCodes,
      existing.legacyRole,
    );
    const syncedUser = await UserRepository.syncLegacyRoleToEmployee(
      id,
      primaryRole,
    );

    await PermissionService.clearActionPermissionCache();

    return sanitizeUserForActor(syncedUser, actor);
  }

  static async assignPermissions(
    id: string,
    permissions: { key: string; effect: "ALLOW" | "DENY" }[],
    actor: { appUserId?: string | null; role: Role },
  ) {
    assertTenantUserAdmin(actor);
    const existing = await this.getById(id);

    assertCanManageTarget(existing, actor);

    const uniquePermissions = [...new Map(
      permissions.map((permission) => [permission.key, permission]),
    ).values()];
    assertNoVendorPermissions(
      uniquePermissions.map((permission) => permission.key),
      actor,
    );

    const persistedPermissions = uniquePermissions;
    const permissionRows = await UserRepository.permissionsByKeys(
      persistedPermissions.map((permission) => permission.key),
    );

    ensureNoMissing(
      persistedPermissions.map((permission) => permission.key),
      permissionRows.map((permission) => permission.key),
      "Permission",
    );

    const permissionIdByKey = new Map(
      permissionRows.map((permission) => [permission.key, permission.id]),
    );
    const user = await UserRepository.replacePermissions(
      id,
      persistedPermissions.map((permission) => ({
        permissionId: permissionIdByKey.get(permission.key)!,
        effect: permission.effect,
      })),
    );

    await PermissionService.clearActionPermissionCache();

    return sanitizeUserForActor(user, actor);
  }
}
