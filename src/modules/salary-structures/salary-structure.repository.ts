import { Prisma } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";

const structureSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  components: {
    orderBy: [{ displayOrder: "asc" as const }, { name: "asc" as const }],
    select: {
      id: true,
      salaryStructureId: true,
      parentId: true,
      code: true,
      name: true,
      componentType: true,
      calculationType: true,
      value: true,
      displayOrder: true,
      isTaxable: true,
      affectsGross: true,
      affectsNet: true,
    },
  },
  _count: { select: { employees: true } },
} satisfies Prisma.SalaryStructureSelect;

export class SalaryStructureRepository {
  static countActiveEmployeesWithoutStructure() {
    return prisma.employee.count({
      where: { status: "ACTIVE", salaryStructureId: null },
    });
  }

  static countAssignedEmployees() {
    return prisma.employee.count({
      where: { salaryStructureId: { not: null } },
    });
  }

  static list(includeInactive = false) {
    return readPrisma.salaryStructure.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: structureSelect,
    });
  }

  static findById(id: string) {
    return readPrisma.salaryStructure.findUnique({
      where: { id },
      select: structureSelect,
    });
  }

  static findByCode(code: string) {
    return readPrisma.salaryStructure.findUnique({
      where: { code },
      select: { id: true },
    });
  }

  static create(data: {
    code: string;
    name: string;
    description?: string | null;
    isActive: boolean;
    components: NormalizedSalaryComponent[];
  }) {
    return prisma.$transaction(async (tx) => {
      const structure = await tx.salaryStructure.create({
        data: {
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          isActive: data.isActive,
        },
      });

      await createComponents(tx, structure.id, data.components);

      return tx.salaryStructure.findUniqueOrThrow({
        where: { id: structure.id },
        select: structureSelect,
      });
    });
  }

  static update(
    id: string,
    data: {
      code?: string;
      name?: string;
      description?: string | null;
      isActive?: boolean;
      components?: NormalizedSalaryComponent[];
    },
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.salaryStructure.update({
        where: { id },
        data: {
          ...(data.code !== undefined && { code: data.code }),
          ...(data.name !== undefined && { name: data.name }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
          ...(data.isActive !== undefined && { isActive: data.isActive }),
        },
      });

      if (data.components) {
        await tx.salaryStructureComponent.deleteMany({
          where: { salaryStructureId: id },
        });
        await createComponents(tx, id, data.components);
      }

      return tx.salaryStructure.findUniqueOrThrow({
        where: { id },
        select: structureSelect,
      });
    });
  }
}

export type NormalizedSalaryComponent = {
  code: string;
  name: string;
  parentCode: string | null;
  componentType: "EARNING" | "DEDUCTION" | "EMPLOYER_CONTRIBUTION" | "INFORMATION";
  calculationType: "FIXED" | "PERCENTAGE_OF_BASE";
  value: number;
  displayOrder: number;
  isTaxable: boolean;
  affectsGross: boolean;
  affectsNet: boolean;
};

async function createComponents(
  tx: Prisma.TransactionClient,
  salaryStructureId: string,
  components: NormalizedSalaryComponent[],
) {
  const pending = [...components];
  const idsByCode = new Map<string, string>();

  while (pending.length > 0) {
    const readyIndex = pending.findIndex(
      (component) =>
        !component.parentCode || idsByCode.has(component.parentCode),
    );

    if (readyIndex < 0) {
      throw new Error("Salary component hierarchy contains a cycle");
    }

    const [component] = pending.splice(readyIndex, 1);
    const created = await tx.salaryStructureComponent.create({
      data: {
        salaryStructureId,
        parentId: component.parentCode
          ? idsByCode.get(component.parentCode) ?? null
          : null,
        code: component.code,
        name: component.name,
        componentType: component.componentType,
        calculationType: component.calculationType,
        value: component.value,
        displayOrder: component.displayOrder,
        isTaxable: component.isTaxable,
        affectsGross: component.affectsGross,
        affectsNet: component.affectsNet,
      },
      select: { id: true },
    });
    idsByCode.set(component.code, created.id);
  }
}
