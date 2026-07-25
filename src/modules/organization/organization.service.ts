import { Role } from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";
import { CacheService } from "../../utils/cache";
import { OrganizationRepository } from "./organization.repository";

type OrganizationActor = {
  role: Role;
};

const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ");
const clearOrganizationCaches = () =>
  Promise.all([
    CacheService.delByPattern("organization:*"),
    CacheService.delByPattern("employee-options:*"),
    CacheService.delByPattern("employee-list:*"),
    CacheService.delByPattern("employee-detail:*"),
  ]);

export class OrganizationService {
  static listDepartments(query: any) {
    return OrganizationRepository.listDepartments({
      search: query.search,
      includeInactive: query.includeInactive === "true",
    });
  }

  static listDesignations(query: any) {
    return OrganizationRepository.listDesignations({
      departmentId: query.departmentId,
      parentDesignationId:
        query.parentDesignationId === "root"
          ? null
          : query.parentDesignationId,
      search: query.search,
      includeInactive: query.includeInactive === "true",
    });
  }

  static async createDepartment(
    data: { name: string; description?: string | null },
    _actor: OrganizationActor,
  ) {
    const name = normalizeName(data.name);
    const duplicate = await OrganizationRepository.findDepartmentByName(name);

    if (duplicate) {
      throw new AppError("Department name already exists", 409);
    }

    const result = await OrganizationRepository.createDepartment({
      name,
      description: data.description?.trim() || null,
    });
    await clearOrganizationCaches();
    return result;
  }

  static async updateDepartment(
    id: string,
    data: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
    _actor: OrganizationActor,
  ) {
    const existing = await OrganizationRepository.findDepartmentById(id);

    if (!existing) {
      throw new AppError("Department not found", 404);
    }

    const name = data.name === undefined ? undefined : normalizeName(data.name);
    if (name && name.toLowerCase() !== existing.name.toLowerCase()) {
      const duplicate = await OrganizationRepository.findDepartmentByName(name);
      if (duplicate && duplicate.id !== id) {
        throw new AppError("Department name already exists", 409);
      }
    }

    const result = await OrganizationRepository.updateDepartment(id, {
      ...(name !== undefined && { name }),
      ...(data.description !== undefined && {
        description: data.description?.trim() || null,
      }),
      ...(data.isActive !== undefined && { isActive: data.isActive }),
    });
    await clearOrganizationCaches();
    return result;
  }

  static deactivateDepartment(id: string, actor: OrganizationActor) {
    return this.updateDepartment(id, { isActive: false }, actor);
  }

  private static async assertDesignationParent(
    departmentId: string,
    parentDesignationId?: string | null,
    designationId?: string,
  ) {
    if (!parentDesignationId) return;
    if (parentDesignationId === designationId) {
      throw new AppError("A designation cannot be its own parent", 400);
    }

    let current = await OrganizationRepository.findDesignationById(
      parentDesignationId,
    );
    if (!current) {
      throw new AppError("Parent designation not found", 404);
    }
    if (current.departmentId !== departmentId) {
      throw new AppError(
        "Parent designation must belong to the selected department",
        400,
      );
    }

    const visited = new Set<string>();
    while (current?.parentDesignationId) {
      if (
        current.parentDesignationId === designationId ||
        visited.has(current.parentDesignationId)
      ) {
        throw new AppError("Designation hierarchy cannot contain a cycle", 400);
      }
      visited.add(current.parentDesignationId);
      current = await OrganizationRepository.findDesignationById(
        current.parentDesignationId,
      );
    }
  }

  static async createDesignation(
    data: {
      departmentId: string;
      parentDesignationId?: string | null;
      name: string;
      description?: string | null;
    },
    _actor: OrganizationActor,
  ) {
    const department = await OrganizationRepository.findDepartmentById(
      data.departmentId,
    );
    if (!department) {
      throw new AppError("Department not found", 404);
    }
    if (!department.isActive) {
      throw new AppError("Cannot add a designation to an inactive department", 400);
    }

    await this.assertDesignationParent(
      data.departmentId,
      data.parentDesignationId,
    );

    const name = normalizeName(data.name);
    const duplicate = await OrganizationRepository.findDesignationByName(
      data.departmentId,
      name,
    );
    if (duplicate) {
      throw new AppError(
        "Designation name already exists in this department",
        409,
      );
    }

    const result = await OrganizationRepository.createDesignation({
      departmentId: data.departmentId,
      parentDesignationId: data.parentDesignationId || null,
      name,
      description: data.description?.trim() || null,
    });
    await clearOrganizationCaches();
    return result;
  }

  static async updateDesignation(
    id: string,
    data: {
      departmentId?: string;
      parentDesignationId?: string | null;
      name?: string;
      description?: string | null;
      isActive?: boolean;
    },
    _actor: OrganizationActor,
  ) {
    const existing = await OrganizationRepository.findDesignationById(id);
    if (!existing) {
      throw new AppError("Designation not found", 404);
    }

    const departmentId = data.departmentId ?? existing.departmentId;
    const department = await OrganizationRepository.findDepartmentById(
      departmentId,
    );
    if (!department) {
      throw new AppError("Department not found", 404);
    }
    if (data.isActive === true && !department.isActive) {
      throw new AppError(
        "Activate the department before activating this designation",
        400,
      );
    }

    const parentDesignationId =
      data.parentDesignationId === undefined
        ? existing.parentDesignationId
        : data.parentDesignationId;
    await this.assertDesignationParent(
      departmentId,
      parentDesignationId,
      id,
    );

    const name =
      data.name === undefined ? existing.name : normalizeName(data.name);
    const duplicate = await OrganizationRepository.findDesignationByName(
      departmentId,
      name,
    );
    if (duplicate && duplicate.id !== id) {
      throw new AppError(
        "Designation name already exists in this department",
        409,
      );
    }

    const result = await OrganizationRepository.updateDesignation(id, {
      ...(data.departmentId !== undefined && { departmentId }),
      ...(data.parentDesignationId !== undefined && { parentDesignationId }),
      ...(data.name !== undefined && { name }),
      ...(data.description !== undefined && {
        description: data.description?.trim() || null,
      }),
      ...(data.isActive !== undefined && { isActive: data.isActive }),
    });
    await clearOrganizationCaches();
    return result;
  }

  static deactivateDesignation(id: string, actor: OrganizationActor) {
    return this.updateDesignation(id, { isActive: false }, actor);
  }

  static async resolveEmployeeLinks(data: {
    departmentId?: string | null;
    designationId?: string | null;
    department?: string;
    designation?: string;
  }) {
    let department =
      data.departmentId
        ? await OrganizationRepository.findDepartmentById(data.departmentId)
        : data.department
          ? await OrganizationRepository.findDepartmentByName(data.department)
          : null;
    let designation =
      data.designationId
        ? await OrganizationRepository.findDesignationById(data.designationId)
        : null;

    if (data.departmentId && !department) {
      throw new AppError("Department not found", 404);
    }
    if (data.designationId && !designation) {
      throw new AppError("Designation not found", 404);
    }

    if (!designation && department && data.designation) {
      designation = await OrganizationRepository.findDesignationByName(
        department.id,
        data.designation,
      );
    }

    if (designation) {
      department =
        (await OrganizationRepository.findDepartmentById(
          designation.departmentId,
        )) ?? department;
      if (
        data.departmentId &&
        designation.departmentId !== data.departmentId
      ) {
        throw new AppError(
          "Designation does not belong to the selected department",
          400,
        );
      }
    }

    return {
      ...(department && {
        departmentId: department.id,
        department: department.name,
      }),
      ...(designation && {
        designationId: designation.id,
        designation: designation.name,
      }),
    };
  }
}
