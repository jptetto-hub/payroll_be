import { Request, Response, NextFunction } from "express";
import { AuthService } from "./auth.service";
import { AuditLogService } from "../audit-logs/audit-log.service";
import { AuthSessionService } from "./auth-session.service";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/utils/app-error";
import { PlatformSupportSessionService } from "../platform/platform-support-session.service";
import { PlatformAuditService } from "../platform/platform-audit.service";
import { PlatformAuthService } from "../platform/platform-auth.service";
import { PlatformCompanyService } from "../platform/platform-company.service";
import { runWithTenant } from "../../config/tenant-context";
import { TenantMfaService } from "./tenant-mfa.service";
import { PasswordRecoveryService } from "./password-recovery.service";

export class AuthController {
  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { phone, password, companySlug, otp } = req.body;

      const result = await AuthService.login(companySlug, phone, password, otp);
      AuthSessionService.setCookie(res, result.token);

      res.json({
        success: true,
        message: "Login successful",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async exchangeVendorSupport(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const supportSession = await PlatformSupportSessionService.exchange(
        req.body.companySlug,
        req.body.token,
        { ipAddress: req.ip, userAgent: req.get("user-agent") },
      );
      const result = await runWithTenant(supportSession.company, () =>
        AuthService.loginVendorSupport(supportSession),
      );
      AuthSessionService.setCookie(res, result.token);
      res.json({
        success: true,
        message: "Vendor support session started",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async requestPasswordReset(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.getRequested(req.body.companySlug);
      const result = await runWithTenant(company, () =>
        PasswordRecoveryService.request(req.body.identifier, req.ip),
      );
      res.json({
        success: true,
        message: "If the account exists, password reset instructions have been queued",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async confirmPasswordReset(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.getRequested(req.body.companySlug);
      const result = await runWithTenant(company, () =>
        PasswordRecoveryService.confirm(req.body.token, req.body.password),
      );
      res.json({ success: true, message: "Password reset successfully", data: result });
    } catch (error) {
      next(error);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction) {
    try {
      if (req.user.platformUserId && req.user.supportSessionId) {
        const company = await PlatformCompanyService.getRequested(
          req.user.companySlug,
        );
        const [admin, support] = await Promise.all([
          PlatformAuthService.findById(req.user.platformUserId),
          PlatformSupportSessionService.assertActive(
            req.user.supportSessionId,
            req.user.platformUserId,
            company.id,
          ),
        ]);
        const result = AuthService.getVendorMe({
          id: req.user.id,
          name: admin.name,
          phone: admin.phone,
          email: admin.email,
          supportSession: {
            id: req.user.supportSessionId,
            reason: support.reason,
            ticketReference: support.ticketReference,
            expiresAt: support.expiresAt,
            companySlug: company.slug,
          },
        });
        return res.json({
          success: true,
          message: "Vendor support profile fetched successfully",
          data: result,
        });
      }
      const employeeId = req.user.employeeId ?? req.user.id;

      const result = await AuthService.getMe(
        employeeId,
        req.user.appUserId ?? undefined,
        req.user.platformUserId
          ? { phone: req.user.phone, email: req.user.email }
          : undefined,
      );

      res.json({
        success: true,
        message: "Profile fetched successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateMe(req: Request, res: Response, next: NextFunction) {
    try {
      if (req.user.platformUserId) {
        throw new AppError(
          "Vendor profile details are managed in the Admin Portal",
          403,
        );
      }

      const employeeId = req.user.employeeId ?? req.user.id;
      const result = await AuthService.updateMe(
        employeeId,
        req.user.appUserId ?? undefined,
        req.body,
      );

      await AuditLogService.log({
        userId: employeeId,
        appUserId: req.user.appUserId ?? undefined,
        employeeId,
        action: "UPDATE",
        module: "PROFILE",
        entityId: employeeId,
        description: "User updated their own profile",
        newData: req.body,
        ipAddress: req.ip,
        skipRelationValidation: true,
      });

      res.json({
        success: true,
        message: "Profile updated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async beginMfa(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user.appUserId || req.user.platformUserId) {
        throw new AppError("MFA enrollment is available only for company users", 403);
      }
      const result = await TenantMfaService.begin(req.user.appUserId);
      res.json({ success: true, message: "MFA enrollment started", data: result });
    } catch (error) {
      next(error);
    }
  }

  static async confirmMfa(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user.appUserId || req.user.platformUserId) {
        throw new AppError("MFA enrollment is available only for company users", 403);
      }
      await TenantMfaService.confirm(req.user.appUserId, req.body.code);
      await AuthSessionService.revoke(req.authSession?.id);
      const result = await AuthSessionService.create({
        id: req.user.id,
        employeeId: req.user.employeeId,
        appUserId: req.user.appUserId,
        phone: req.user.phone,
        email: req.user.email,
        role: req.user.role,
        companySlug: req.user.companySlug,
        mfaVerified: true,
      });
      AuthSessionService.setCookie(res, result.token);
      await AuditLogService.log({
        userId: req.user.id,
        appUserId: req.user.appUserId,
        employeeId: req.user.employeeId,
        action: "UPDATE",
        module: "AUTH_SECURITY",
        description: "User enabled multi-factor authentication",
      });
      res.json({ success: true, message: "MFA enabled", data: { enabled: true } });
    } catch (error) {
      next(error);
    }
  }

  static async listSessions(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user.appUserId) throw new AppError("Session directory is unavailable", 403);
      const sessions = await AuthSessionService.listForUser(req.user.appUserId);
      res.json({ success: true, message: "Active sessions fetched", data: { sessions, currentSessionId: req.authSession?.id } });
    } catch (error) {
      next(error);
    }
  }

  static async revokeSession(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user.appUserId) throw new AppError("Session directory is unavailable", 403);
      const revoked = await AuthSessionService.revokeForUser(
        req.user.appUserId,
        String(req.params.id),
      );
      if (!revoked) throw new AppError("Active session was not found", 404);
      res.json({ success: true, message: "Session revoked" });
    } catch (error) {
      next(error);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await AuthSessionService.revoke(req.authSession?.id);
      AuthSessionService.clearCookie(res);

      try {
        if (req.user.platformUserId) {
          await PlatformAuditService.log({
            actorPlatformUserId: req.user.platformUserId,
            supportSessionId: req.user.supportSessionId,
            action: "SUPPORT_SESSION_LOGOUT",
            entityType: "SUPPORT_SESSION",
            entityId: req.user.supportSessionId,
            description: "Vendor exited the payroll support session",
            ipAddress: req.ip,
            userAgent: req.get("user-agent"),
          });
        } else {
          await AuditLogService.log({
            userId: req.user.id,
            appUserId: req.user.appUserId ?? undefined,
            employeeId: req.user.id,
            action: "LOGOUT" as any,
            module: "AUTH",
            entityId: req.user.id,
            description: "User logged out",
            status: "SUCCESS",
          });
        }
      } catch (auditError) {
        logger.warn(
          { error: auditError, employeeId: req.user.id },
          "Logout completed, but audit logging failed",
        );
      }

      res.json({
        success: true,
        message: "Logout logged successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  static async activity(req: Request, res: Response, next: NextFunction) {
    try {
      const session = req.authSession;

      if (
        !session ||
        !(await AuthSessionService.renew(session.id, req.user.id))
      ) {
        AuthSessionService.clearCookie(res);
        throw new Error("Unauthorized: session expired due to inactivity");
      }

      AuthSessionService.setCookie(res, session.token);

      res.json({
        success: true,
        message: "Session activity registered",
        data: {
          idleTimeoutSeconds: env.authIdleTimeoutSeconds,
          remainingSeconds: env.authIdleTimeoutSeconds,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async sessionStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const session = req.authSession;

      if (!session) {
        throw new Error("Unauthorized: session missing");
      }

      const remainingSeconds = await AuthSessionService.remainingSeconds(
        session.id,
      );

      if (remainingSeconds <= 0) {
        AuthSessionService.clearCookie(res);
        throw new Error("Unauthorized: session expired due to inactivity");
      }

      res.json({
        success: true,
        message: "Session active",
        data: {
          idleTimeoutSeconds: env.authIdleTimeoutSeconds,
          remainingSeconds,
        },
      });
    } catch (error) {
      next(error);
    }
  }
}
