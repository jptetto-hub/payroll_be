import { NextFunction, Request, Response } from "express";
import { PlatformAuthService } from "./platform-auth.service";
import { PlatformAdminService } from "./platform-admin.service";
import { PlatformCompanyService } from "./platform-company.service";
import { PlatformMfaService } from "./platform-mfa.service";
import { PlatformSupportSessionService } from "./platform-support-session.service";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformOperationsService } from "./platform-operations.service";
import { PlatformReleaseGateService } from "./platform-release-gate.service";
import { PlatformIntegrationService } from "./platform-integration.service";
import { PlatformBillingService } from "./platform-billing.service";
import { AppError } from "../../shared/utils/app-error";

export class PlatformControlController {
  static async billingWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const timestamp = req.get("x-payroll-timestamp") || "";
      const eventId = req.get("x-payroll-event-id") || "";
      const signature = req.get("x-payroll-signature") || "";
      if (!timestamp || !eventId || !signature) {
        throw new AppError("Billing webhook signature headers are required", 401);
      }
      const result = await PlatformBillingService.ingest({
        provider: String(req.params.provider),
        timestamp,
        eventId,
        signature,
        rawBody: req.rawBody || Buffer.from(JSON.stringify(req.body)),
        payload: req.body,
      });
      res.json({ success: true, message: "Billing event processed", data: result });
    } catch (error) {
      next(error);
    }
  }

  static async setupStatus(_req: Request, res: Response, next: NextFunction) {
    try {
      res.json({
        success: true,
        message: "Platform setup status fetched successfully",
        data: await PlatformAdminService.getSetupStatus(),
      });
    } catch (error) {
      next(error);
    }
  }

  static async initialize(req: Request, res: Response, next: NextFunction) {
    try {
      const admin = await PlatformAdminService.initializeRoot(req.body);
      res.status(201).json({
        success: true,
        message: "Platform initialized. Sign in with the root Super Admin account.",
        data: { admin },
      });
    } catch (error) {
      next(error);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformAuthService.login(
        req.body.identifier,
        req.body.password,
        req.body.otp,
        { ipAddress: req.ip, userAgent: req.get("user-agent") },
      );
      PlatformAuthService.setCookie(res, result.token);
      res.json({
        success: true,
        message: "Platform login successful",
        data: {
          admin: result.admin,
          mfaSetupRequired: result.mfaSetupRequired,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      await PlatformAuthService.requestPasswordReset(req.body.identifier, {
        ipAddress: req.ip,
      });
      res.json({
        success: true,
        message: "If the platform account exists, a password reset link was sent",
      });
    } catch (error) {
      next(error);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      await PlatformAuthService.resetPassword(
        req.body.token,
        req.body.password,
      );
      PlatformAuthService.clearCookie(res);
      res.json({ success: true, message: "Platform password reset successfully" });
    } catch (error) {
      next(error);
    }
  }

  static me(req: Request, res: Response) {
    res.json({ success: true, message: "Platform administrator fetched successfully", data: { admin: req.platformAdmin } });
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      if (req.platformAdmin?.id && req.platformSessionId) {
        await PlatformAuthService.revokeSession(
          req.platformAdmin.id,
          req.platformSessionId,
        );
      }
      PlatformAuthService.clearCookie(res);
      res.json({ success: true, message: "Platform logout successful" });
    } catch (error) {
      PlatformAuthService.clearCookie(res);
      next(error);
    }
  }

  static async sessions(req: Request, res: Response, next: NextFunction) {
    try {
      const sessions = await PlatformAuthService.listSessions(
        req.platformAdmin!.id,
        req.platformSessionId!,
      );
      res.json({
        success: true,
        message: "Platform sessions fetched successfully",
        data: { sessions },
      });
    } catch (error) {
      next(error);
    }
  }

  static async revokeSession(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = String(req.params.id);
      await PlatformAuthService.revokeSession(req.platformAdmin!.id, sessionId);
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin!.id,
        action: "PLATFORM_SESSION_REVOKED",
        entityType: "PLATFORM_AUTH_SESSION",
        entityId: sessionId,
        description: "Vendor Super Admin revoked a platform session",
        metadata: { currentSession: sessionId === req.platformSessionId },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      if (sessionId === req.platformSessionId) {
        PlatformAuthService.clearCookie(res);
      }
      res.json({ success: true, message: "Platform session revoked" });
    } catch (error) {
      next(error);
    }
  }

  static async beginMfa(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformMfaService.beginEnrollment(req.platformAdmin!.id);
      res.json({ success: true, message: "MFA enrollment started", data: result });
    } catch (error) {
      next(error);
    }
  }

  static async confirmMfa(req: Request, res: Response, next: NextFunction) {
    try {
      await PlatformMfaService.confirmEnrollment(
        req.platformAdmin!.id,
        req.body.code,
        { ipAddress: req.ip, userAgent: req.get("user-agent") },
      );
      const result = PlatformAuthService.completeMfaEnrollment(
        req.platformAdmin!,
        req.platformSessionId!,
      );
      PlatformAuthService.setCookie(res, result.token);
      res.json({ success: true, message: "MFA enabled", data: { admin: result.admin } });
    } catch (error) {
      next(error);
    }
  }

  static async listAdmins(_req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ success: true, message: "Platform administrators fetched successfully", data: { admins: await PlatformAdminService.list() } });
    } catch (error) {
      next(error);
    }
  }

  static async createAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const admin = await PlatformAdminService.create(req.body);
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        action: "PLATFORM_ADMIN_CREATED",
        entityType: "PLATFORM_USER",
        entityId: admin.id,
        description: `Platform Super Admin ${admin.name} created`,
        metadata: { assignedCompanyCount: admin.companyIds.length },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.status(201).json({ success: true, message: "Platform administrator created", data: { admin } });
    } catch (error) {
      next(error);
    }
  }

  static async updateAdminStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const admin = await PlatformAdminService.setStatus(
        String(req.params.id),
        req.body.status,
        req.platformAdmin?.id,
      );
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        action: "PLATFORM_ADMIN_STATUS_CHANGED",
        entityType: "PLATFORM_USER",
        entityId: admin.id,
        description: `Platform Super Admin ${admin.name} changed to ${admin.status}`,
        metadata: { status: admin.status },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.json({ success: true, message: "Platform administrator status updated", data: { admin } });
    } catch (error) {
      next(error);
    }
  }

  static async listCompanies(_req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ success: true, message: "Platform companies fetched successfully", data: { companies: await PlatformCompanyService.listForControl(_req.platformAdmin?.id) } });
    } catch (error) {
      next(error);
    }
  }

  static async createCompany(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.createCompany(req.body, {
        platformUserId: req.platformAdmin?.id,
      });
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        companyId: company.id,
        action: "COMPANY_CREATED",
        entityType: "COMPANY",
        entityId: company.id,
        description: `Company ${company.name} provisioned`,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.status(201).json({ success: true, message: "Company created and first Admin provisioned", data: { company } });
    } catch (error) {
      next(error);
    }
  }

  static async updateCompanyStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.setStatus(String(req.params.slug), req.body.status, req.platformAdmin?.id);
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        companyId: company.id,
        action: "COMPANY_STATUS_CHANGED",
        entityType: "COMPANY",
        entityId: company.id,
        description: `Company ${company.name} changed to ${company.status}`,
        metadata: { status: company.status },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.json({ success: true, message: "Company status updated", data: { company } });
    } catch (error) {
      next(error);
    }
  }

  static async updateCompanyValidity(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.updateValidity(String(req.params.slug), req.body.validityPlan, req.platformAdmin?.id);
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        companyId: company.id,
        action: "COMPANY_VALIDITY_CHANGED",
        entityType: "COMPANY",
        entityId: company.id,
        description: `Company ${company.name} validity changed`,
        metadata: { validityPlan: company.validityPlan, validUntil: company.validUntil },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.json({ success: true, message: "Company validity updated", data: { company } });
    } catch (error) {
      next(error);
    }
  }

  static async updateCompanyProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.updateProfile(
        String(req.params.slug),
        req.body,
        req.platformAdmin?.id,
      );
      await PlatformAuditService.log({
        actorPlatformUserId: req.platformAdmin?.id,
        companyId: company.id,
        action: "COMPANY_PROFILE_UPDATED",
        entityType: "COMPANY",
        entityId: company.id,
        description: `Vendor updated company profile for ${company.name}`,
        metadata: { changedFields: Object.keys(req.body) },
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.json({ success: true, message: "Company profile updated", data: { company } });
    } catch (error) {
      next(error);
    }
  }

  static async updateCompanyAssignments(req: Request, res: Response, next: NextFunction) {
    try {
      const company = await PlatformCompanyService.replacePlatformAdmins(String(req.params.slug), req.body.platformAdminIds, req.platformAdmin?.id);
      if (company) {
        await PlatformAuditService.log({
          actorPlatformUserId: req.platformAdmin?.id,
          companyId: company.id,
          action: "COMPANY_VENDOR_ASSIGNMENTS_CHANGED",
          entityType: "COMPANY",
          entityId: company.id,
          description: `Vendor assignments changed for ${company.name}`,
          metadata: { platformAdminIds: req.body.platformAdminIds },
          ipAddress: req.ip,
          userAgent: req.get("user-agent"),
        });
      }
      res.json({ success: true, message: "Company administrator assignments updated", data: { company } });
    } catch (error) {
      next(error);
    }
  }

  static async createSupportSession(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformSupportSessionService.create(
        req.platformAdmin!.id,
        String(req.params.slug),
        req.body,
        { ipAddress: req.ip, userAgent: req.get("user-agent") },
      );
      res.status(201).json({ success: true, message: "Support session created", data: result });
    } catch (error) {
      next(error);
    }
  }

  static async listAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const logs = await PlatformAuditService.list(Number(req.query.limit || 100));
      res.json({ success: true, message: "Platform audit logs fetched", data: { logs } });
    } catch (error) {
      next(error);
    }
  }

  static async getCompanyOperations(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.getOperations(
        String(req.params.slug),
        req.platformAdmin!.id,
      );
      res.json({ success: true, message: "Company operations fetched", data: result });
    } catch (error) { next(error); }
  }

  static async checkCompanyHealth(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.checkHealth(
        String(req.params.slug),
        req.platformAdmin!.id,
      );
      res.json({ success: true, message: "Company health checked", data: result });
    } catch (error) { next(error); }
  }

  static async migrateCompany(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.migrate(
        String(req.params.slug),
        req.platformAdmin!.id,
      );
      res.json({ success: true, message: "Company migrations applied", data: result });
    } catch (error) { next(error); }
  }

  static async updateSubscription(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.updateSubscription(
        String(req.params.slug),
        req.body,
        req.platformAdmin!.id,
      );
      res.json({ success: true, message: "Company subscription updated", data: result });
    } catch (error) { next(error); }
  }

  static async updateReleaseGate(req: Request, res: Response, next: NextFunction) {
    try {
      const releaseGates = await PlatformReleaseGateService.update(
        String(req.params.slug),
        String(req.params.capability).toUpperCase(),
        req.body,
        req.platformAdmin!.id,
      );
      res.json({
        success: true,
        message: "Release gate updated",
        data: { releaseGates },
      });
    } catch (error) {
      next(error);
    }
  }

  static async rotateBiometricSecret(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformIntegrationService.rotateBiometricSecret(
        String(req.params.slug),
        req.body.displayName,
        req.platformAdmin!.id,
      );
      res.status(201).json({
        success: true,
        message: "Biometric signing secret rotated",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async revokeBiometric(req: Request, res: Response, next: NextFunction) {
    try {
      const integration = await PlatformIntegrationService.revokeBiometric(
        String(req.params.slug),
        req.platformAdmin!.id,
      );
      res.json({
        success: true,
        message: "Biometric integration revoked",
        data: { integration },
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateInfrastructure(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.updateInfrastructure(
        String(req.params.slug),
        req.body,
        req.platformAdmin!.id,
      );
      res.json({
        success: true,
        message: "Company standby configuration updated",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async recordRecoveryDrill(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.recordRecoveryDrill(
        String(req.params.slug),
        req.body,
        req.platformAdmin!.id,
      );
      res.status(201).json({
        success: true,
        message: "Recovery drill recorded",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
  static async recordAcceptanceTest(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await PlatformOperationsService.recordAcceptanceTest(
        String(req.params.slug),
        req.body,
        req.platformAdmin!.id,
      );
      res.status(201).json({ success: true, message: "Acceptance test recorded", data: result });
    } catch (error) {
      next(error);
    }
  }
}
