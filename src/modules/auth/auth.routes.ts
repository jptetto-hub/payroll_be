import { Router } from "express";
import { AuthController } from "./auth.controller";
import { validate } from "../../middlewares/validate.middleware";
import {
  loginSchema,
  updateMyProfileSchema,
  vendorSupportExchangeSchema,
  tenantMfaCodeSchema,
  passwordResetRequestSchema,
  passwordResetConfirmSchema,
} from "./auth.validator";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { authRateLimiter } from "../../middlewares/rateLimit.middleware";

const router = Router();

router.post("/login", authRateLimiter, validate(loginSchema), AuthController.login);
router.post(
  "/vendor-support/exchange",
  authRateLimiter,
  validate(vendorSupportExchangeSchema),
  AuthController.exchangeVendorSupport,
);
router.post(
  "/password-reset/request",
  authRateLimiter,
  validate(passwordResetRequestSchema),
  AuthController.requestPasswordReset,
);
router.post(
  "/password-reset/confirm",
  authRateLimiter,
  validate(passwordResetConfirmSchema),
  AuthController.confirmPasswordReset,
);

router.post("/logout", authMiddleware, AuthController.logout);

router.get("/me", authMiddleware, AuthController.me);
router.post("/mfa/enroll", authMiddleware, AuthController.beginMfa);
router.post(
  "/mfa/confirm",
  authMiddleware,
  validate(tenantMfaCodeSchema),
  AuthController.confirmMfa,
);
router.get("/sessions", authMiddleware, AuthController.listSessions);
router.delete("/sessions/:id", authMiddleware, AuthController.revokeSession);

router.patch(
  "/me",
  authMiddleware,
  validate(updateMyProfileSchema),
  AuthController.updateMe,
);

router.post("/session/activity", authMiddleware, AuthController.activity);

router.get("/session/status", authMiddleware, AuthController.sessionStatus);

export default router;
