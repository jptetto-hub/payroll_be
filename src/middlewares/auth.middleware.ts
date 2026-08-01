import { Request, Response, NextFunction } from "express";
import { Role } from "@prisma/client";
import jwt, { JwtPayload } from "jsonwebtoken";
import { env } from "../config/env";
import { AuthSessionService } from "../modules/auth/auth-session.service";
import { PlatformCompanyService } from "../modules/platform/platform-company.service";
import { runWithTenant } from "../config/tenant-context";
import { PlatformSupportSessionService } from "../modules/platform/platform-support-session.service";
import { getCurrentAuditMeta } from "../shared/audit/audit-context";
import { readPrisma } from "../config/prisma";
import { AppError } from "../shared/utils/app-error";

const MFA_ENROLLMENT_REQUIRED_MESSAGE =
  "Complete MFA enrollment before continuing";

type AuthTokenPayload = JwtPayload & {
  id: string;
  employeeId?: string | null;
  appUserId?: string | null;
  platformUserId?: string | null;
  supportSessionId?: string | null;
  supportSessionExpiresAt?: string | null;
  vendorName?: string | null;
  phone: string;
  email?: string | null;
  role: Role;
  companySlug?: string;
  sessionId: string;
  mfaVerified?: boolean;
};

export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const sessionToken = AuthSessionService.readToken(req);

    if (!sessionToken) {
      throw new Error("Unauthorized: token missing");
    }

    const decoded = jwt.verify(
      sessionToken.token,
      env.jwtSecret,
    ) as AuthTokenPayload;
    const company = await PlatformCompanyService.getRequested(
      decoded.companySlug || req.header("x-company-slug"),
    );

    if (decoded.companySlug && decoded.companySlug !== company.slug) {
      throw new Error("Unauthorized: company session mismatch");
    }

    if (
      (decoded.role === Role.SUPER_ADMIN &&
        (!decoded.platformUserId || !decoded.supportSessionId)) ||
      (decoded.platformUserId &&
        (decoded.role !== Role.SUPER_ADMIN || !decoded.supportSessionId))
    ) {
      throw new Error("Unauthorized: invalid vendor session");
    }

    if (decoded.platformUserId) {
      try {
        // Recheck every request so removing a company assignment or disabling
        // the vendor immediately revokes payroll access.
        await PlatformCompanyService.assertPlatformAdminCanManage(
          decoded.platformUserId,
          company.id,
        );
        await PlatformSupportSessionService.assertActive(
          decoded.supportSessionId!,
          decoded.platformUserId,
          company.id,
        );
      } catch {
        throw new Error(
          "Unauthorized: vendor is no longer assigned to this company",
        );
      }
      const auditMeta = getCurrentAuditMeta();
      if (auditMeta) {
        auditMeta.actorType = "VENDOR_SUPPORT";
        auditMeta.externalActorId = decoded.platformUserId;
        auditMeta.actorDisplayName = decoded.vendorName || "Vendor Support";
        auditMeta.supportSessionId = decoded.supportSessionId || undefined;
      }
    }

    const mfaBootstrapRoute = [
      "/api/auth/me",
      "/api/auth/logout",
      "/api/auth/mfa/enroll",
      "/api/auth/mfa/confirm",
      "/api/auth/session/status",
      "/api/auth/session/activity",
    ].some((path) => req.originalUrl.startsWith(path));
    if (
      !decoded.platformUserId &&
      decoded.mfaVerified !== true &&
      !mfaBootstrapRoute
    ) {
      throw new AppError(MFA_ENROLLMENT_REQUIRED_MESSAGE, 403);
    }

    await runWithTenant(company, async () => {
      if (
        !decoded.sessionId ||
        !(await AuthSessionService.isActive(decoded.sessionId, decoded.id))
      ) {
        AuthSessionService.clearCookie(res);
        throw new Error("Unauthorized: session expired due to inactivity");
      }

      const employeeId = decoded.employeeId ?? decoded.id;
      const appUserId =
        decoded.appUserId ??
        (
          await AuthSessionService.findAppUserForLegacyEmployee(employeeId)
        )?.id ??
        null;
      const accessScopes =
        appUserId && decoded.role !== Role.ADMIN && decoded.role !== Role.SUPER_ADMIN
          ? await readPrisma.appUserScopeAssignment.findMany({
              where: { userId: appUserId },
              select: { scopeType: true, scopeId: true },
            })
          : [];

      req.user = {
        id: decoded.id,
        employeeId,
        appUserId,
        platformUserId: decoded.platformUserId ?? null,
        supportSessionId: decoded.supportSessionId ?? null,
        supportSessionExpiresAt: decoded.supportSessionExpiresAt ?? null,
        vendorName: decoded.vendorName ?? null,
        mfaVerified: decoded.mfaVerified === true,
        phone: decoded.phone,
        email: decoded.email ?? null,
        role: decoded.role,
        companySlug: company.slug,
        accessScopes,
      };
      req.authSession = {
        id: decoded.sessionId,
        token: sessionToken.token,
        source: sessionToken.source,
      };

      // Existing bearer-token integrations represent active API clients. The
      // browser uses its explicit interaction heartbeat instead.
      if (sessionToken.source === "bearer") {
        await AuthSessionService.renew(decoded.sessionId, decoded.id, {
          alreadyValidated: true,
        });
      }

      next();
    });
  } catch (error) {
    if (
      error instanceof AppError &&
      error.statusCode === 403 &&
      error.message === MFA_ENROLLMENT_REQUIRED_MESSAGE
    ) {
      // The short-lived first-login session must remain active so the user can
      // call the MFA bootstrap endpoints. Treating this expected gate as
      // an authentication failure clears the cookie and creates a login loop.
      next(error);
      return;
    }

    AuthSessionService.clearCookie(res);
    next(
      error instanceof Error && error.message.startsWith("Unauthorized:")
        ? error
        : new Error("Unauthorized: invalid or expired session"),
    );
  }
};
