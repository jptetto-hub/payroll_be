import { prisma } from "../../config/prisma";
import { AppError } from "../../shared/utils/app-error";
import {
  decryptPlatformSecret,
  encryptPlatformSecret,
} from "../../shared/security/platform-secret.util";
import {
  buildTotpUri,
  createTotpSecret,
  verifyTotp,
} from "../../shared/security/totp.util";

export class TenantMfaService {
  static async verifyLogin(encryptedSecret: string | null, code?: string | null) {
    if (!encryptedSecret || !code) {
      throw new AppError("Authenticator code is required", 401);
    }
    if (!verifyTotp(decryptPlatformSecret(encryptedSecret), code)) {
      throw new AppError("Invalid authenticator code", 401);
    }
  }

  static async begin(appUserId: string) {
    const user = await prisma.appUser.findUnique({
      where: { id: appUserId },
      select: { id: true, email: true, phone: true, mfaEnabled: true },
    });
    if (!user) throw new AppError("User account was not found", 404);
    if (user.mfaEnabled) throw new AppError("MFA is already enabled", 409);
    const secret = createTotpSecret();
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    await prisma.appUser.update({
      where: { id: appUserId },
      data: {
        mfaPendingSecretEncrypted: encryptPlatformSecret(secret),
        mfaPendingExpiresAt: expiresAt,
      },
    });
    return {
      secret,
      provisioningUri: buildTotpUri({
        secret,
        account: user.email || user.phone,
        issuer: "Payroll Attendance",
      }),
      expiresAt: expiresAt.toISOString(),
    };
  }

  static async confirm(appUserId: string, code: string) {
    const user = await prisma.appUser.findUnique({
      where: { id: appUserId },
      select: {
        mfaPendingSecretEncrypted: true,
        mfaPendingExpiresAt: true,
      },
    });
    if (!user?.mfaPendingSecretEncrypted || !user.mfaPendingExpiresAt) {
      throw new AppError("Start MFA enrollment before verifying a code", 409);
    }
    if (user.mfaPendingExpiresAt.getTime() <= Date.now()) {
      throw new AppError("MFA enrollment expired. Start again.", 410);
    }
    const secret = decryptPlatformSecret(user.mfaPendingSecretEncrypted);
    if (!verifyTotp(secret, code)) throw new AppError("Invalid authenticator code", 401);
    await prisma.appUser.update({
      where: { id: appUserId },
      data: {
        mfaEnabled: true,
        mfaSecretEncrypted: user.mfaPendingSecretEncrypted,
        mfaPendingSecretEncrypted: null,
        mfaPendingExpiresAt: null,
      },
    });
  }
}
