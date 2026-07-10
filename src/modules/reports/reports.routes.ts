import { Router } from "express";
import { ReportsController } from "./reports.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get(
  "/payroll-summary",
  requireActionPermission("report.view"),
  ReportsController.payrollSummary,
);

router.get(
  "/employee-payroll",
  requireActionPermission("report.view"),
  ReportsController.employeePayroll,
);

router.get(
  "/ledger-summary",
  requireActionPermission("report.view"),
  ReportsController.ledgerSummary,
);

router.get(
  "/attendance-summary",
  requireActionPermission("report.view"),
  ReportsController.attendanceSummaryRaw,
);

router.get(
  "/advance-outstanding",
  requireActionPermission("report.view"),
  ReportsController.advanceOutstanding,
);

router.get(
  "/salary",
  requireActionPermission("report.view"),
  ReportsController.salary,
);

router.get(
  "/salary/export",
  requireActionPermission("report.export"),
  ReportsController.salaryExport,
);

router.get(
  "/attendance",
  requireActionPermission("report.view"),
  ReportsController.attendance,
);

router.get(
  "/attendance/export",
  requireActionPermission("report.export"),
  ReportsController.attendanceExport,
);

router.get(
  "/advance",
  requireActionPermission("report.view"),
  ReportsController.advance,
);

router.get(
  "/advance/export",
  requireActionPermission("report.export"),
  ReportsController.advanceExport,
);

router.get(
  "/salary/export/excel",
  requireActionPermission("report.export"),
  ReportsController.salaryExportExcel,
);

router.get(
  "/attendance/export/excel",
  requireActionPermission("report.export"),
  ReportsController.attendanceExportExcel,
);

router.get(
  "/advance/export/excel",
  requireActionPermission("report.export"),
  ReportsController.advanceExportExcel,
);

router.get(
  "/all-in-one/export/excel",
  requireActionPermission("report.export"),
  ReportsController.allInOneExportExcel,
);

router.get(
  "/all-in-one/export",
  requireActionPermission("report.export"),
  ReportsController.allInOneExport,
);

router.get(
  "/all-in-one",
  requireActionPermission("report.view"),
  ReportsController.allInOne,
);

export default router;
