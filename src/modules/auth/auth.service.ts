import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma";
import { AuthSessionService } from "./auth-session.service";
import { Employee as EmployeeModel } from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";

type LoginEmployee = EmployeeModel;

export class AuthService {
  private static async ensureAppUserForEmployee(employee: LoginEmployee) {
    const appUser = await prisma.appUser.upsert({
      where: { phone: employee.phone },
      update: {
        employeeId: employee.id,
        name: employee.name,
        email: employee.email,
        password: employee.password,
        status: employee.status,
        legacyRole: employee.role,
      },
      create: {
        employeeId: employee.id,
        name: employee.name,
        email: employee.email,
        phone: employee.phone,
        password: employee.password,
        status: employee.status,
        legacyRole: employee.role,
      },
    });

    const roleDefinition = await prisma.roleDefinition.findUnique({
      where: { code: employee.role },
      select: { id: true },
    });

    if (roleDefinition) {
      await prisma.userRoleAssignment.upsert({
        where: {
          userId_roleId: {
            userId: appUser.id,
            roleId: roleDefinition.id,
          },
        },
        update: {},
        create: {
          userId: appUser.id,
          roleId: roleDefinition.id,
        },
      });
    }

    return appUser;
  }

  static async login(phone: string, password: string) {
    const employee = await prisma.employee.findUnique({
      where: { phone },
    });

    if (!employee) {
      throw new AppError("Invalid phone number or password", 401);
    }

    if (employee.status !== "ACTIVE") {
      throw new AppError("Employee account is inactive", 403);
    }

    const isPasswordValid = await bcrypt.compare(password, employee.password);

    if (!isPasswordValid) {
      throw new AppError("Invalid phone number or password", 401);
    }

    const appUser = await this.ensureAppUserForEmployee(employee);

    const { token } = await AuthSessionService.create({
      id: employee.id,
      employeeId: employee.id,
      appUserId: appUser.id,
      phone: employee.phone,
      email: employee.email,
      role: employee.role,
    });

    return {
      token,
      employee: {
        id: employee.id,
        employeeCode: employee.employeeCode,
        name: employee.name,
        phone: employee.phone,
        email: employee.email,
        role: employee.role,
        joiningDate: employee.joiningDate,
        salaryType: employee.salaryType,
      },
      appUser: {
        id: appUser.id,
        employeeId: appUser.employeeId,
        name: appUser.name,
        phone: appUser.phone,
        email: appUser.email,
        role: appUser.legacyRole,
        status: appUser.status,
      },
    };
  }

  static async getMe(employeeId: string, appUserId?: string) {
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        email: true,
        phone: true,
        address: true,
        designation: true,
        department: true,
        joiningDate: true,
        salaryType: true,
        status: true,
        role: true,
        profileImage: true,
        createdAt: true,
      },
    });

    if (!employee) {
      throw new Error("Employee not found");
    }

    const appUser = appUserId
      ? await prisma.appUser.findUnique({
          where: { id: appUserId },
          select: {
            id: true,
            employeeId: true,
            name: true,
            email: true,
            phone: true,
            status: true,
            legacyRole: true,
            lastLoginAt: true,
            createdAt: true,
          },
        })
      : null;

    return {
      ...employee,
      appUser,
    };
  }

  static async updateMe(
    employeeId: string,
    appUserId: string | undefined,
    data: {
      name?: string;
      phone?: string;
      email?: string | null;
      address?: string | null;
      profileImage?: string | null;
    },
  ) {
    await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.update({
        where: { id: employeeId },
        data: {
          ...(data.name !== undefined && { name: data.name }),
          ...(data.phone !== undefined && { phone: data.phone }),
          ...(data.email !== undefined && { email: data.email || null }),
          ...(data.address !== undefined && { address: data.address || null }),
          ...(data.profileImage !== undefined && {
            profileImage: data.profileImage || null,
          }),
        },
      });

      if (appUserId) {
        await tx.appUser.update({
          where: { id: appUserId },
          data: {
            name: employee.name,
            phone: employee.phone,
            email: employee.email,
          },
        });
      }
    });

    return this.getMe(employeeId, appUserId);
  }
}
