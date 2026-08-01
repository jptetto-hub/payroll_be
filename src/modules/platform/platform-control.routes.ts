import { Router } from "express";
import { validate } from "../../middlewares/validate.middleware";
import { platformAuthMiddleware, requirePlatformMfa, requireRootPlatformAdmin } from "../../middlewares/platform-auth.middleware";
import { authRateLimiter, sensitiveActionRateLimiter } from "../../middlewares/rateLimit.middleware";
import { PlatformControlController } from "./platform-control.controller";
import {
  createPlatformAdminSchema,
  platformAdminStatusSchema,
  platformCompanyAssignmentsSchema,
  platformCompanyProfileSchema,
  platformCompanySchema,
  platformCompanyStatusSchema,
  platformCompanyValiditySchema,
  platformLoginSchema,
  platformForgotPasswordSchema,
  platformResetPasswordSchema,
  platformMfaCodeSchema,
  platformSupportSessionSchema,
  platformSubscriptionSchema,
  platformSetupSchema,
  platformReleaseGateSchema,
  platformBiometricCredentialSchema,
  platformBillingWebhookSchema,
  platformInfrastructureSchema,
  platformRecoveryDrillSchema,
  platformAcceptanceTestSchema,
} from "./platform-control.validator";
import { integrationWebhookRateLimiter } from "../../middlewares/rateLimit.middleware";

const router = Router();

// First-run setup is deliberately available only while the control database
// has no platform users. The service enforces that condition transactionally.
router.get("/setup/status", PlatformControlController.setupStatus);
router.post("/setup/initialize", sensitiveActionRateLimiter, validate(platformSetupSchema), PlatformControlController.initialize);
router.post(
  "/billing/webhooks/:provider",
  integrationWebhookRateLimiter,
  validate(platformBillingWebhookSchema),
  PlatformControlController.billingWebhook,
);
router.post("/auth/login", authRateLimiter, validate(platformLoginSchema), PlatformControlController.login);
router.post("/auth/password/forgot", authRateLimiter, validate(platformForgotPasswordSchema), PlatformControlController.forgotPassword);
router.post("/auth/password/reset", authRateLimiter, validate(platformResetPasswordSchema), PlatformControlController.resetPassword);
router.use(platformAuthMiddleware);
router.get("/auth/me", PlatformControlController.me);
router.post("/auth/logout", PlatformControlController.logout);
router.get("/auth/sessions", PlatformControlController.sessions);
router.delete("/auth/sessions/:id", sensitiveActionRateLimiter, PlatformControlController.revokeSession);
router.post("/auth/mfa/enroll", sensitiveActionRateLimiter, PlatformControlController.beginMfa);
router.post("/auth/mfa/confirm", sensitiveActionRateLimiter, validate(platformMfaCodeSchema), PlatformControlController.confirmMfa);
router.use(requirePlatformMfa);

router.get("/admins", PlatformControlController.listAdmins);
router.post("/admins", requireRootPlatformAdmin, sensitiveActionRateLimiter, validate(createPlatformAdminSchema), PlatformControlController.createAdmin);
router.patch("/admins/:id/status", requireRootPlatformAdmin, sensitiveActionRateLimiter, validate(platformAdminStatusSchema), PlatformControlController.updateAdminStatus);

router.get("/companies", PlatformControlController.listCompanies);
router.post("/companies", sensitiveActionRateLimiter, validate(platformCompanySchema), PlatformControlController.createCompany);
router.patch("/companies/:slug/status", sensitiveActionRateLimiter, validate(platformCompanyStatusSchema), PlatformControlController.updateCompanyStatus);
router.patch("/companies/:slug/validity", sensitiveActionRateLimiter, validate(platformCompanyValiditySchema), PlatformControlController.updateCompanyValidity);
router.patch("/companies/:slug/profile", sensitiveActionRateLimiter, validate(platformCompanyProfileSchema), PlatformControlController.updateCompanyProfile);
router.put("/companies/:slug/assignments", sensitiveActionRateLimiter, validate(platformCompanyAssignmentsSchema), PlatformControlController.updateCompanyAssignments);
router.post("/companies/:slug/support-sessions", sensitiveActionRateLimiter, validate(platformSupportSessionSchema), PlatformControlController.createSupportSession);
router.get("/audit-logs", PlatformControlController.listAuditLogs);
router.get("/companies/:slug/operations", PlatformControlController.getCompanyOperations);
router.post("/companies/:slug/health-check", sensitiveActionRateLimiter, PlatformControlController.checkCompanyHealth);
router.post("/companies/:slug/migrate", sensitiveActionRateLimiter, PlatformControlController.migrateCompany);
router.put("/companies/:slug/subscription", sensitiveActionRateLimiter, validate(platformSubscriptionSchema), PlatformControlController.updateSubscription);
router.patch(
  "/companies/:slug/release-gates/:capability",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  validate(platformReleaseGateSchema),
  PlatformControlController.updateReleaseGate,
);
router.post(
  "/companies/:slug/integrations/biometric/rotate-secret",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  validate(platformBiometricCredentialSchema),
  PlatformControlController.rotateBiometricSecret,
);
router.delete(
  "/companies/:slug/integrations/biometric",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  PlatformControlController.revokeBiometric,
);
router.put(
  "/companies/:slug/infrastructure",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  validate(platformInfrastructureSchema),
  PlatformControlController.updateInfrastructure,
);
router.post(
  "/companies/:slug/recovery-drills",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  validate(platformRecoveryDrillSchema),
  PlatformControlController.recordRecoveryDrill,
);
router.post(
  "/companies/:slug/acceptance-tests",
  requireRootPlatformAdmin,
  sensitiveActionRateLimiter,
  validate(platformAcceptanceTestSchema),
  PlatformControlController.recordAcceptanceTest,
);

export default router;
