import { Router } from "express";
import { integrationWebhookRateLimiter } from "../../middlewares/rateLimit.middleware";
import { validate } from "../../middlewares/validate.middleware";
import { PlatformIntegrationController } from "./platform-integration.controller";
import { biometricWebhookSchema } from "./platform-integration.validator";

const router = Router();

router.post(
  "/biometric/:companySlug/punches",
  integrationWebhookRateLimiter,
  validate(biometricWebhookSchema),
  PlatformIntegrationController.biometric,
);

export default router;
