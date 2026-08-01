import { z } from "zod";
import {
  AdvanceDeductionMode,
  EmployeeStatus,
  Role,
  SalaryType,
} from "@prisma/client";

const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Phone must be a valid 10-digit Indian mobile number");

const optionalEmailSchema = z
  .string()
  .email("Invalid email")
  .optional()
  .or(z.literal(""));

export const createEmployeeSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(80),
    phone: phoneSchema,
    email: optionalEmailSchema,
    password: z.string().min(6).max(50),

    address: z.string().max(250).optional(),
    designation: z.string().min(2).max(80),
    department: z.string().min(2).max(80),
    departmentId: z.string().uuid().optional().nullable(),
    designationId: z.string().uuid().optional().nullable(),
    branchId: z.string().uuid().optional().nullable(),
    locationId: z.string().uuid().optional().nullable(),
    managerId: z.string().uuid().optional().nullable(),
    joiningDate: z.string().datetime(),
    exitDate: z.string().datetime().optional().nullable(),

    salaryType: z.nativeEnum(SalaryType),
    advanceDeductionMode: z
      .nativeEnum(AdvanceDeductionMode)
      .default(AdvanceDeductionMode.AUTO),
    salaryStructureId: z.string().uuid().optional().nullable(),
    role: z.nativeEnum(Role).default(Role.EMPLOYEE_USER),

    profileImage: z.string().url().optional(),
  }),
});

export const updateEmployeeSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(80).optional(),
    email: optionalEmailSchema,
    phone: phoneSchema.optional(),
    password: z.string().min(6).max(50).optional(),

    address: z.string().max(250).optional(),
    designation: z.string().min(2).max(80).optional(),
    department: z.string().min(2).max(80).optional(),
    departmentId: z.string().uuid().optional().nullable(),
    designationId: z.string().uuid().optional().nullable(),
    branchId: z.string().uuid().optional().nullable(),
    locationId: z.string().uuid().optional().nullable(),
    managerId: z.string().uuid().optional().nullable(),
    joiningDate: z.string().datetime().optional(),
    exitDate: z.string().datetime().optional().nullable(),

    salaryType: z.nativeEnum(SalaryType).optional(),
    advanceDeductionMode: z.nativeEnum(AdvanceDeductionMode).optional(),
    salaryStructureId: z.string().uuid().optional().nullable(),
    profileImage: z.string().url().optional(),
  }),
});

export const updateStatusSchema = z.object({
  body: z.object({
    status: z.nativeEnum(EmployeeStatus),
  }),
});

export const updateRoleSchema = z.object({
  body: z.object({
    role: z.nativeEnum(Role),
  }),
});


const bulkEmployeeIdsSchema = z
  .array(z.string().min(1))
  .min(1, "Select at least one employee")
  .max(200, "You can update only 200 employees per request");

export const bulkUpdateStatusSchema = z.object({
  body: z.object({
    employeeIds: bulkEmployeeIdsSchema,
    status: z.nativeEnum(EmployeeStatus),
    reason: z.string().max(250).optional(),
  }),
});

export const bulkUpdateWorkInfoSchema = z.object({
  body: z
    .object({
      employeeIds: bulkEmployeeIdsSchema,
      department: z.string().min(2).max(80).optional(),
      designation: z.string().min(2).max(80).optional(),
      reason: z.string().max(250).optional(),
    })
    .refine(
      (value) => Boolean(value.department?.trim() || value.designation?.trim()),
      { message: "Department or designation is required" },
    ),
});
