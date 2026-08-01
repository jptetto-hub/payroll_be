import { z } from "zod";
import {
  SalaryComponentCalculationType,
  SalaryComponentType,
} from "@prisma/client";

const componentSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(100),
  parentCode: z.string().trim().min(1).max(40).nullable().optional(),
  componentType: z.nativeEnum(SalaryComponentType),
  calculationType: z.nativeEnum(SalaryComponentCalculationType),
  value: z.number().min(0).max(100000000),
  displayOrder: z.number().int().min(0).max(1000).default(0),
  isTaxable: z.boolean().default(false),
  affectsGross: z.boolean().default(true),
  affectsNet: z.boolean().default(true),
});

const structureBody = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  components: z.array(componentSchema).max(100).default([]),
});

export const listSalaryStructuresSchema = z.object({
  query: z.object({
    includeInactive: z.enum(["true", "false"]).optional(),
  }),
});

export const createSalaryStructureSchema = z.object({ body: structureBody });

export const updateSalaryStructureSchema = z.object({
  body: structureBody.partial().refine((value) => Object.keys(value).length > 0, {
    message: "At least one salary structure field is required",
  }),
});
