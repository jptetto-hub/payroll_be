import { z } from "zod";

const optionalDescription = z.string().max(250).optional().nullable();

export const createDepartmentSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(80),
    description: optionalDescription,
  }),
});

export const updateDepartmentSchema = z.object({
  body: z
    .object({
      name: z.string().min(2).max(80).optional(),
      description: optionalDescription,
      isActive: z.boolean().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "At least one field is required",
    }),
});

export const createDesignationSchema = z.object({
  body: z.object({
    departmentId: z.string().uuid(),
    parentDesignationId: z.string().uuid().optional().nullable(),
    name: z.string().min(2).max(80),
    description: optionalDescription,
  }),
});

export const updateDesignationSchema = z.object({
  body: z
    .object({
      departmentId: z.string().uuid().optional(),
      parentDesignationId: z.string().uuid().optional().nullable(),
      name: z.string().min(2).max(80).optional(),
      description: optionalDescription,
      isActive: z.boolean().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "At least one field is required",
    }),
});
