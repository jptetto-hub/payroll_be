import { NextFunction, Request, Response } from "express";
import { AppError } from "../../shared/utils/app-error";
import { PlatformIntegrationService } from "./platform-integration.service";

export class PlatformIntegrationController {
  static async biometric(req: Request, res: Response, next: NextFunction) {
    try {
      const timestamp = req.get("x-payroll-timestamp") || "";
      const eventId = req.get("x-payroll-event-id") || "";
      const signature = req.get("x-payroll-signature") || "";
      if (!timestamp || !eventId || !signature) {
        throw new AppError(
          "Biometric webhook signature headers are required",
          401,
        );
      }
      const result = await PlatformIntegrationService.ingestBiometric({
        companySlug: String(req.params.companySlug),
        timestamp,
        eventId,
        signature,
        rawBody: req.rawBody || Buffer.from(JSON.stringify(req.body)),
        punches: req.body.punches,
      });
      res.status(202).json({
        success: true,
        message: "Biometric punch batch accepted",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
