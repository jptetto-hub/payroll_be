import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { AppError } from "../../shared/utils/app-error";
import { encryptPlatformSecret } from "../../shared/security/platform-secret.util";
import { AuthSessionService } from "./auth-session.service";

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export class PasswordRecoveryService {
  private static async findOrProvisionUser(identifier: string) {
    const normalizedIdentifier = identifier.trim();
    const userSelect = {
      id: true,
      employeeId: true,
      email: true,
      phone: true,
      status: true,
    } as const;
    const existingUser = await prisma.appUser.findFirst({
      where: {
        OR: [
          { phone: normalizedIdentifier },
          {
            email: {
              equals: normalizedIdentifier,
              mode: "insensitive",
            },
          },
        ],
        status: "ACTIVE",
      },
      select: userSelect,
    });

    if (existingUser) return existingUser;

    // Older employees received an AppUser only after their first successful
    // login. Provision one here so a forgotten initial password cannot leave
    // an otherwise active employee permanently outside the recovery flow.
    const employee = await prisma.employee.findFirst({
      where: {
        OR: [
          { phone: normalizedIdentifier },
          {
            email: {
              equals: normalizedIdentifier,
              mode: "insensitive",
            },
          },
        ],
        status: "ACTIVE",
        role: { not: Role.SUPER_ADMIN },
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        password: true,
        role: true,
      },
    });

    if (!employee) return null;

    const roleDefinition = await prisma.roleDefinition.findUnique({
      where: { code: employee.role },
      select: { id: true },
    });
    const provisionedUser = await prisma.appUser.upsert({
      where: { phone: employee.phone },
      update: {},
      create: {
        employeeId: employee.id,
        name: employee.name,
        email: employee.email,
        phone: employee.phone,
        password: employee.password,
        legacyRole: employee.role,
        ...(roleDefinition && {
          roles: {
            create: {
              role: { connect: { id: roleDefinition.id } },
            },
          },
        }),
      },
      select: userSelect,
    });

    return provisionedUser.status === "ACTIVE" &&
      provisionedUser.employeeId === employee.id
      ? provisionedUser
      : null;
  }

  static async request(identifier: string, requestedIp?: string) {
    const user = await this.findOrProvisionUser(identifier);
    if (!user) return { accepted: true };
    await prisma.passwordResetToken.updateMany({
      where: { appUserId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    await prisma.passwordResetToken.create({
      data: {
        appUserId: user.id,
        tokenHash: hashToken(token),
        expiresAt,
        requestedIp: requestedIp || null,
      },
    });
    const recipient = user.email || user.phone;
    await prisma.notificationOutbox.create({
      data: {
        channel: user.email ? "EMAIL" : "SMS",
        recipient,
        template: "PASSWORD_RESET",
        payload: {
          encryptedToken: encryptPlatformSecret(token),
          expiresAt: expiresAt.toISOString(),
        },
      },
    });
    return {
      accepted: true,
      ...(process.env.NODE_ENV !== "production" && { developmentToken: token }),
    };
  }

  static async confirm(token: string, password: string) {
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { appUser: { select: { id: true, employeeId: true } } },
    });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new AppError("Password reset link is invalid or expired", 410);
    }
    const passwordHash = await bcrypt.hash(password, env.bcryptSaltRounds);
    await prisma.$transaction(async (tx) => {
      await tx.appUser.update({
        where: { id: record.appUser.id },
        data: {
          password: passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastPasswordChangeAt: new Date(),
        },
      });
      if (record.appUser.employeeId) {
        await tx.employee.update({
          where: { id: record.appUser.employeeId },
          data: { password: passwordHash },
        });
      }
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
    });
    const sessions = await prisma.authSessionRecord.findMany({
      where: { appUserId: record.appUser.id, revokedAt: null },
      select: { id: true },
    });
    await Promise.all(sessions.map(({ id }) => AuthSessionService.revoke(id)));
    return { changed: true };
  }
}
