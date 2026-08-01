import { AccessScopeType, Prisma, Role } from "@prisma/client";
import { AppError } from "./app-error";
import {
  isSelfServiceRole,
  tenantManagedRoles,
} from "../security/role-policy";
import { readPrisma } from "../../config/prisma";

type EmployeeScopeParams = {
  authUser: {
    id: string;
    role: Role;
    accessScopes?: Array<{
      scopeType: AccessScopeType;
      scopeId: string;
    }>;
  };
  employeeId?: string | undefined;
};

export const assertEmployeeInScope = async (
  authUser: EmployeeScopeParams["authUser"],
  employeeId: string,
) => {
  const employee = await readPrisma.employee.findFirst({
    where: resolveEmployeeScope({ authUser, employeeId }).employeeWhere,
    select: { id: true },
  });
  if (!employee) {
    throw new AppError("Employee is outside your assigned organization scope", 403);
  }
};

export const resolveEmployeeScope = ({
  authUser,
  employeeId,
}: EmployeeScopeParams) => {
  const organizationScope = (): Prisma.EmployeeWhereInput => {
    const base: Prisma.EmployeeWhereInput = {
      role: { in: tenantManagedRoles },
    };
    const accessScopes = authUser.accessScopes ?? [];

    if (
      authUser.role === Role.ADMIN ||
      authUser.role === Role.SUPER_ADMIN ||
      accessScopes.length === 0 ||
      accessScopes.some((scope) => scope.scopeType === AccessScopeType.COMPANY)
    ) {
      return base;
    }

    const scopeClauses: Prisma.EmployeeWhereInput[] = accessScopes.map(
      (scope) => {
        if (scope.scopeType === AccessScopeType.BRANCH) {
          return { branchId: scope.scopeId };
        }
        if (scope.scopeType === AccessScopeType.DEPARTMENT) {
          return { departmentId: scope.scopeId };
        }
        if (scope.scopeType === AccessScopeType.LOCATION) {
          return { locationId: scope.scopeId };
        }
        return { id: authUser.id };
      },
    );

    return {
      AND: [base, { OR: scopeClauses }],
    };
  };

  if (!employeeId) {
    if (isSelfServiceRole(authUser.role)) {
      return {
        directEmployeeId: authUser.id,
        employeeWhere: {
          id: authUser.id,
        },
      };
    }

    return {
      employeeWhere: organizationScope(),
    };
  }

  if (employeeId === "all") {
    if (isSelfServiceRole(authUser.role)) {
      throw new AppError("Employee users cannot access all employees data", 403);
    }

    return {
      employeeWhere: organizationScope(),
    };
  }

  if (isSelfServiceRole(authUser.role) && employeeId !== authUser.id) {
    throw new AppError("You can access only your own data", 403);
  }

  if (!isSelfServiceRole(authUser.role)) {
    return {
      employeeWhere: {
        AND: [organizationScope(), { id: employeeId }],
      },
    };
  }

  return {
    directEmployeeId: employeeId,
    employeeWhere: {
      id: employeeId,
    },
  };
};
