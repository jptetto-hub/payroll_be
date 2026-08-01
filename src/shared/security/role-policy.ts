import { Role } from "@prisma/client";

export const selfServiceRoles: Role[] = [Role.EMPLOYEE_USER];

// SUPER_ADMIN identities belong to the software vendor, not to a tenant's
// employee hierarchy. Company Admins may manage every other organization role.
export const tenantManagedRoles: Role[] = Object.values(Role).filter(
  (role) => role !== Role.SUPER_ADMIN,
);

export const vendorOnlyPermissionKeys = [
  "backup.manage",
  "company.manage",
] as const;

export const isVendorOnlyPermission = (permissionKey: string) =>
  vendorOnlyPermissionKeys.includes(
    permissionKey as (typeof vendorOnlyPermissionKeys)[number],
  );

export const isSelfServiceRole = (role: Role) =>
  role === Role.EMPLOYEE_USER;
