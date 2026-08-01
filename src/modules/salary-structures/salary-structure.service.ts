import { AppError } from "../../shared/utils/app-error";
import {
  NormalizedSalaryComponent,
  SalaryStructureRepository,
} from "./salary-structure.repository";

type SalaryComponentInput = Omit<NormalizedSalaryComponent, "code" | "parentCode"> & {
  code: string;
  parentCode?: string | null;
};

const normalizeCode = (value: string) =>
  value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");

const normalizeComponents = (
  components: SalaryComponentInput[],
): NormalizedSalaryComponent[] => {
  const normalized = components.map((component, index) => ({
    ...component,
    code: normalizeCode(component.code),
    name: component.name.trim(),
    parentCode: component.parentCode
      ? normalizeCode(component.parentCode)
      : null,
    displayOrder: component.displayOrder ?? index,
    isTaxable: component.isTaxable ?? false,
    affectsGross: component.affectsGross ?? true,
    affectsNet: component.affectsNet ?? true,
  }));
  const codes = normalized.map((component) => component.code);

  if (codes.some((code) => !code)) {
    throw new AppError("Every salary component requires a valid code", 400);
  }
  if (new Set(codes).size !== codes.length) {
    throw new AppError("Salary component codes must be unique", 400);
  }
  for (const component of normalized) {
    if (component.parentCode === component.code) {
      throw new AppError("A salary component cannot be its own parent", 400);
    }
    if (component.parentCode && !codes.includes(component.parentCode)) {
      throw new AppError(
        `Parent component not found: ${component.parentCode}`,
        400,
      );
    }
    if (
      component.calculationType === "PERCENTAGE_OF_BASE" &&
      component.value > 100
    ) {
      throw new AppError("Percentage salary components cannot exceed 100", 400);
    }
  }

  return normalized;
};

export class SalaryStructureService {
  static list(query: { includeInactive?: string }) {
    return SalaryStructureRepository.list(query.includeInactive === "true");
  }

  static async create(data: {
    code: string;
    name: string;
    description?: string | null;
    isActive?: boolean;
    components: SalaryComponentInput[];
  }) {
    const code = normalizeCode(data.code);
    if (!code) throw new AppError("Salary structure code is required", 400);
    if (await SalaryStructureRepository.findByCode(code)) {
      throw new AppError("Salary structure code already exists", 409);
    }

    return SalaryStructureRepository.create({
      code,
      name: data.name.trim(),
      description: data.description?.trim() || null,
      isActive: data.isActive ?? true,
      components: normalizeComponents(data.components ?? []),
    });
  }

  static async update(
    id: string,
    data: {
      code?: string;
      name?: string;
      description?: string | null;
      isActive?: boolean;
      components?: SalaryComponentInput[];
    },
  ) {
    const existing = await SalaryStructureRepository.findById(id);
    if (!existing) throw new AppError("Salary structure not found", 404);

    if (data.isActive === false && existing._count.employees > 0) {
      throw new AppError(
        `Reassign ${existing._count.employees} employee(s) before deactivating this salary structure`,
        409,
      );
    }

    const code = data.code ? normalizeCode(data.code) : undefined;
    if (code && code !== existing.code) {
      const duplicate = await SalaryStructureRepository.findByCode(code);
      if (duplicate && duplicate.id !== id) {
        throw new AppError("Salary structure code already exists", 409);
      }
    }

    return SalaryStructureRepository.update(id, {
      ...(code !== undefined && { code }),
      ...(data.name !== undefined && { name: data.name.trim() }),
      ...(data.description !== undefined && {
        description: data.description?.trim() || null,
      }),
      ...(data.isActive !== undefined && { isActive: data.isActive }),
      ...(data.components !== undefined && {
        components: normalizeComponents(data.components),
      }),
    });
  }

  static deactivate(id: string) {
    return this.update(id, { isActive: false });
  }
}
