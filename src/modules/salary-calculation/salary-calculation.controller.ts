import { Request, Response, NextFunction } from "express";
import { SalaryCalculationService } from "./salary-calculation.service";

export class SalaryCalculationController {
  static async preview(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SalaryCalculationService.preview(req.body, {
        authUser: req.user,
      });

      res.json({
        success: true,
        message: "Salary calculation preview generated successfully",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async bulkPreview(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SalaryCalculationService.bulkPreview(req.body, {
        authUser: req.user,
      });

      res.json({
        success: true,
        message: "Salary calculation bulk preview processed",
        data: result,
        summary: result.summary,
        results: result.results,
      });
    } catch (error) {
      next(error);
    }
  }

  static async lateDeductionPreview(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const result = await SalaryCalculationService.lateDeductionPreview(
        req.body,
        {
          authUser: req.user,
        },
      );

      res.json({
        success: true,
        message: "Late deduction allocation preview processed",
        data: result,
        summary: result.summary,
        results: result.results,
      });
    } catch (error) {
      next(error);
    }
  }
}
