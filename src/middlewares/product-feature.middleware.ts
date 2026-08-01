import { NextFunction, Request, Response } from "express";
import { SettingsService } from "../modules/settings/settings.service";
import { AppError } from "../shared/utils/app-error";

export const requireProductFeature =
  (feature: "ADVANCES") =>
  async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      const setting = await SettingsService.getSystemSettingCached();
      const enabled =
        feature === "ADVANCES" ? setting.advancesEnabled !== false : true;

      if (!enabled) {
        return next(
          new AppError(
            `${feature === "ADVANCES" ? "Advance management" : feature} is disabled for this company`,
            409,
          ),
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
