import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma";
import { AuthSessionService } from "./auth-session.service";
import {
  Employee as EmployeeModel,
  Role,
} from "@prisma/client";
import { AppError } from "../../shared/utils/app-error";
import { PlatformCompanyService } from "../platform/platform-company.service";
import { runWithTenant, type TenantContext } from "../../config/tenant-context";
import { AuditLogService } from "../audit-logs/audit-log.service";
import type { ExchangedSupportSession } from "../platform/platform-support-session.service";
import { TenantMfaService } from "./tenant-mfa.service";
import { SettingsService } from "../settings/settings.service";

type LoginEmployee = EmployeeModel;

const toPublicEmployee = (employee: LoginEmployee) => {
  const { password: _password, ...publicEmployee } = employee;
  return publicEmployee;
};

const appUserPublicSelect = {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  phone: true,
  status: true,
  legacyRole: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  mfaEnabled: true,
} as const;

export class AuthService {
  private static isMfaRequired(
    setting: { requireAdminMfa?: boolean; requireMfaForAllUsers?: boolean },
    role: Role,
  ) {
    if (role === Role.SUPER_ADMIN) return false;

    return (
      setting.requireMfaForAllUsers !== false ||
      (role === Role.ADMIN && setting.requireAdminMfa !== false)
    );
  }

  static async loginVendorSupport(session: ExchangedSupportSession) {
    const actorId = `vendor:${session.admin.id}`;
    const { token } = await AuthSessionService.create({
      id: actorId,
      employeeId: null,
      appUserId: null,
      platformUserId: session.admin.id,
      supportSessionId: session.id,
      supportSessionExpiresAt: session.expiresAt,
      vendorName: session.admin.name,
      phone: session.admin.phone,
      email: session.admin.email,
      role: Role.SUPER_ADMIN,
      companySlug: session.company.slug,
      mfaVerified: true,
    });

    return {
      token,
      employee: {
        id: actorId,
        employeeCode: "VENDOR-SUPPORT",
        name: session.admin.name,
        phone: session.admin.phone,
        email: session.admin.email,
        role: Role.SUPER_ADMIN,
        salaryType: "MONTHLY",
        department: "Platform Vendor",
        designation: "Support Session",
        vendorSupportSession: {
          id: session.id,
          reason: session.reason,
          ticketReference: session.ticketReference,
          expiresAt: session.expiresAt,
          companySlug: session.company.slug,
        },
      },
      appUser: null,
      platformAdmin: session.admin,
    };
  }

  private static async ensureAppUserForEmployee(employee: LoginEmployee) {
    const appUser = await prisma.appUser.upsert({
      where: { phone: employee.phone },
      update: {
        employeeId: employee.id,
        name: employee.name,
        email: employee.email,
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
      select: appUserPublicSelect,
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

  static async login(
    companySlug: string | undefined,
    phone: string,
    password: string,
    otp?: string | null,
  ) {
    const company = await PlatformCompanyService.getRequested(companySlug);
    return runWithTenant(company, async () => {
      const result = {
        ...(await this.loginInCompany(phone, password, company, otp)),
        platformAdmin: null,
      };

      // Login is the only public tenant operation without authMiddleware.
      // Keep its audit write in the same tenant context so Prisma never falls
      // back to the runtime DATABASE_URL after authentication completes.
      await AuditLogService.log({
        userId: result.employee.id,
        appUserId: result.appUser.id,
        employeeId: result.employee.id,
        action: "LOGIN",
        module: "AUTH",
        entityId: result.employee.id,
        description: `${result.employee.name} logged in`,
        status: "SUCCESS",
        newData: {
          employeeId: result.employee.id,
          appUserId: result.appUser.id,
          phone: result.employee.phone,
          role: result.employee.role,
          vendorPlatformUserId: null,
        },
      });

      return result;
    });
  }

  private static async loginInCompany(
    phone: string,
    password: string,
    company: TenantContext,
    otp?: string | null,
  ) {
    const existingAppUser = await prisma.appUser.findUnique({
      where: { phone },
      include: { employee: true },
    });

    if (existingAppUser) {
      if (existingAppUser.legacyRole === Role.SUPER_ADMIN) {
        throw new AppError(
          "Use an active vendor account assigned to this company",
          403,
        );
      }
      if (existingAppUser.status !== "ACTIVE") {
        throw new AppError("User account is inactive", 403);
      }
      if (
        existingAppUser.lockedUntil &&
        existingAppUser.lockedUntil.getTime() > Date.now()
      ) {
        throw new AppError("Account is temporarily locked", 423);
      }

      if (!existingAppUser.employee) {
        throw new AppError(
          "This account must be linked to an employee before login",
          403,
        );
      }

      if (existingAppUser.employee.status !== "ACTIVE") {
        throw new AppError("Employee account is inactive", 403);
      }

      const isPasswordValid = await bcrypt.compare(
        password,
        existingAppUser.password,
      );

      if (!isPasswordValid) {
        await prisma.appUser.update({
          where: { id: existingAppUser.id },
          data: {
            failedLoginAttempts: { increment: 1 },
            ...(existingAppUser.failedLoginAttempts + 1 >= 5 && {
              lockedUntil: new Date(Date.now() + 15 * 60_000),
            }),
          },
        });
        throw new AppError("Invalid phone number or password", 401);
      }

      if (existingAppUser.mfaEnabled) {
        await TenantMfaService.verifyLogin(
          existingAppUser.mfaSecretEncrypted,
          otp,
        );
      }

      const setting = await SettingsService.getSystemSettingCached();
      const mfaSetupRequired =
        this.isMfaRequired(setting, existingAppUser.legacyRole) &&
        !existingAppUser.mfaEnabled;

      await prisma.appUser.update({
        where: { id: existingAppUser.id },
        data: {
          lastLoginAt: new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });

      const employee = toPublicEmployee({
        ...existingAppUser.employee,
        role: existingAppUser.legacyRole,
      });
      const { token } = await AuthSessionService.create({
        id: employee.id,
        employeeId: employee.id,
        appUserId: existingAppUser.id,
        phone: existingAppUser.phone,
        email: existingAppUser.email,
        role: existingAppUser.legacyRole,
        companySlug: company.slug,
        mfaVerified: existingAppUser.mfaEnabled || !mfaSetupRequired,
      });

      return {
        token,
        employee,
        mfaSetupRequired,
        appUser: {
          id: existingAppUser.id,
          employeeId: existingAppUser.employeeId,
          name: existingAppUser.name,
          email: existingAppUser.email,
          phone: existingAppUser.phone,
          status: existingAppUser.status,
          legacyRole: existingAppUser.legacyRole,
          lastLoginAt: existingAppUser.lastLoginAt,
          createdAt: existingAppUser.createdAt,
          updatedAt: existingAppUser.updatedAt,
        },
      };
    }

    const employee = await prisma.employee.findUnique({
      where: { phone },
    });

    if (!employee) {
      throw new AppError("Invalid phone number or password", 401);
    }

    if (employee.status !== "ACTIVE") {
      throw new AppError("Employee account is inactive", 403);
    }

    if (employee.role === Role.SUPER_ADMIN) {
      throw new AppError(
        "Use an active vendor account assigned to this company",
        403,
      );
    }

    const isPasswordValid = await bcrypt.compare(password, employee.password);

    if (!isPasswordValid) {
      throw new AppError("Invalid phone number or password", 401);
    }

    const appUser = await this.ensureAppUserForEmployee(employee);
    const setting = await SettingsService.getSystemSettingCached();
    const mfaSetupRequired = this.isMfaRequired(setting, employee.role);

    const { token } = await AuthSessionService.create({
      id: employee.id,
      employeeId: employee.id,
      appUserId: appUser.id,
      phone: employee.phone,
      email: employee.email,
      role: employee.role,
      companySlug: company.slug,
      mfaVerified: !mfaSetupRequired,
    });

    return {
      token,
      mfaSetupRequired,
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

  static async getMe(
    employeeId: string,
    appUserId?: string,
    vendorIdentity?: { phone: string; email?: string | null },
  ) {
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

    return vendorIdentity
      ? {
          ...employee,
          phone: vendorIdentity.phone,
          email: vendorIdentity.email ?? null,
          appUser: appUser
            ? {
                ...appUser,
                phone: vendorIdentity.phone,
                email: vendorIdentity.email ?? null,
              }
            : null,
        }
      : {
          ...employee,
          appUser,
        };
  }

  static getVendorMe(input: {
    id: string;
    name: string;
    phone: string;
    email?: string | null;
    supportSession: {
      id: string;
      reason: string;
      ticketReference: string | null;
      expiresAt: string;
      companySlug: string;
    };
  }) {
    return {
      id: input.id,
      employeeCode: "VENDOR-SUPPORT",
      name: input.name,
      phone: input.phone,
      email: input.email ?? null,
      role: Role.SUPER_ADMIN,
      salaryType: "MONTHLY",
      department: "Platform Vendor",
      designation: "Support Session",
      vendorSupportSession: input.supportSession,
      appUser: null,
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
