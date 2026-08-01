import { PermissionEffect, Role } from "@prisma/client";
import { readPrisma } from "../../config/prisma";
import { CacheService } from "../../utils/cache";
import { SettingsService } from "../settings/settings.service";
import { isVendorOnlyPermission } from "../../shared/security/role-policy";

export type ActionPermissionKey = string;

const ACTION_PERMISSION_CACHE_PREFIX = "action-permissions";
const ACTION_PERMISSION_CACHE_TTL = 60 * 5;

const normalizePermissionMap = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, true])) as Record<string, boolean>;

const applyModuleEntitlements = async (keys: string[]) => {
  const setting = await SettingsService.getSystemSettingCached();

  return setting.advancesEnabled === false
    ? keys.filter((key) => !key.startsWith("advance."))
    : keys;
};

export class PermissionService {
  static async getAllPermissionKeys() {
    const cacheKey = CacheService.buildKey(
      ACTION_PERMISSION_CACHE_PREFIX,
      "all",
    );
    const cached = await CacheService.get<string[]>(cacheKey);

    if (cached) {
      return cached;
    }

    const permissions = await readPrisma.permission.findMany({
      select: { key: true },
      orderBy: { key: "asc" },
    });
    const keys = permissions.map((permission) => permission.key);

    void CacheService.set(cacheKey, keys, ACTION_PERMISSION_CACHE_TTL);

    return keys;
  }

  static async getActionPermissionsForUser(params: {
    appUserId?: string | null;
    legacyRole: Role;
  }) {
    if (params.legacyRole === Role.SUPER_ADMIN) {
      return normalizePermissionMap(
        await applyModuleEntitlements(await this.getAllPermissionKeys()),
      );
    }

    if (params.legacyRole === Role.ADMIN) {
      return normalizePermissionMap(
        await applyModuleEntitlements(
          (await this.getAllPermissionKeys()).filter(
            (key) => !isVendorOnlyPermission(key),
          ),
        ),
      );
    }

    const cacheKey = CacheService.buildKey(
      ACTION_PERMISSION_CACHE_PREFIX,
      "user",
      params.appUserId ?? "legacy",
      params.legacyRole,
    );
    const cached = await CacheService.get<Record<string, boolean>>(cacheKey);

    if (cached) {
      return cached;
    }

    const keys = params.appUserId
      ? await this.getAssignedUserPermissionKeys(params.appUserId)
      : await this.getRolePermissionKeys(params.legacyRole);

    const permissionMap = normalizePermissionMap(
      await applyModuleEntitlements(keys),
    );

    void CacheService.set(cacheKey, permissionMap, ACTION_PERMISSION_CACHE_TTL);

    return permissionMap;
  }

  static async hasActionPermission(params: {
    appUserId?: string | null;
    legacyRole: Role;
    permission: ActionPermissionKey;
  }) {
    if (params.legacyRole === Role.SUPER_ADMIN) {
      return true;
    }

    const permissions = await this.getActionPermissionsForUser(params);

    return permissions[params.permission] === true;
  }

  static async clearActionPermissionCache() {
    await CacheService.delByPattern(`${ACTION_PERMISSION_CACHE_PREFIX}:*`);
  }

  private static async getAssignedUserPermissionKeys(appUserId: string) {
    const appUser = await readPrisma.appUser.findUnique({
      where: { id: appUserId },
      select: {
        legacyRole: true,
        roles: {
          select: {
            role: {
              select: {
                permissions: {
                  select: {
                    permission: {
                      select: { key: true },
                    },
                  },
                },
              },
            },
          },
        },
        permissions: {
          select: {
            effect: true,
            permission: {
              select: { key: true },
            },
          },
        },
      },
    });

    if (!appUser) {
      return this.getRolePermissionKeys(Role.EMPLOYEE_USER);
    }

    const keys = new Set<string>();

    for (const assignment of appUser.roles) {
      for (const rolePermission of assignment.role.permissions) {
        keys.add(rolePermission.permission.key);
      }
    }

    if (keys.size === 0) {
      for (const key of await this.getRolePermissionKeys(appUser.legacyRole)) {
        keys.add(key);
      }
    }

    for (const assignment of appUser.permissions) {
      if (assignment.effect === PermissionEffect.DENY) {
        keys.delete(assignment.permission.key);
      } else {
        keys.add(assignment.permission.key);
      }
    }

    return [...keys];
  }

  private static async getRolePermissionKeys(role: Role) {
    const roleDefinition = await readPrisma.roleDefinition.findUnique({
      where: { code: role },
      select: {
        permissions: {
          select: {
            permission: {
              select: { key: true },
            },
          },
        },
      },
    });

    return (
      roleDefinition?.permissions.map(
        (rolePermission) => rolePermission.permission.key,
      ) ?? []
    );
  }
}
