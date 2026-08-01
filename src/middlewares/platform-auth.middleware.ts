import { NextFunction, Request, Response } from "express";
import { PlatformAuthService } from "../modules/platform/platform-auth.service";
import { AppError } from "../shared/utils/app-error";

export const platformAuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const token = PlatformAuthService.readToken(req);
    if (!token) throw new Error("Unauthorized: platform session missing");
    const decoded = PlatformAuthService.decode(token);
    if (
      decoded.role !== "SUPER_ADMIN" ||
      !decoded.platformUserId ||
      !decoded.platformSessionId
    ) {
      throw new Error("Unauthorized: invalid platform session");
    }
    await PlatformAuthService.assertSession(
      decoded.platformSessionId,
      decoded.platformUserId,
    );
    const admin = await PlatformAuthService.findById(decoded.platformUserId);
    req.platformAdmin = {
      ...admin,
      mfaVerified: decoded.mfaVerified === true,
    };
    req.platformSessionId = decoded.platformSessionId;
    next();
  } catch (error) {
    PlatformAuthService.clearCookie(res);
    next(
      error instanceof Error && error.message.startsWith("Unauthorized:")
        ? error
        : new Error("Unauthorized: invalid or expired platform session"),
    );
  }
};

export const requirePlatformMfa = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  if (!req.platformAdmin?.mfaEnabled || !req.platformAdmin.mfaVerified) {
    return next(
      new AppError(
        "Platform MFA enrollment and verification are required",
        403,
      ),
    );
  }
  return next();
};

export const requireRootPlatformAdmin = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  if (!req.platformAdmin?.isRoot) {
    return next(new AppError("Root platform owner access is required", 403));
  }
  return next();
};
