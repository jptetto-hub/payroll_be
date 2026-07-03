import { Router } from "express";
import { Role } from "@prisma/client";
import { ReportsController } from "./reports.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../middlewares/rbac.middleware";
import { requireActionPermission } from "../../middlewares/action-permission.middleware";

const router = Router();

router.use(authMiddleware);

router.get(
  "/payroll-summary",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.payrollSummary,
);

router.get(
  "/employee-payroll",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.employeePayroll,
);

router.get(
  "/ledger-summary",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.ledgerSummary,
);

router.get(
  "/attendance-summary",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.attendanceSummaryRaw,
);

router.get(
  "/advance-outstanding",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.advanceOutstanding,
);

router.get(
  "/salary",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.salary,
);

router.get(
  "/salary/export",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.salaryExport,
);

router.get(
  "/attendance",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.attendance,
);

router.get(
  "/attendance/export",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.attendanceExport,
);

router.get(
  "/advance",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.advance,
);

router.get(
  "/advance/export",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.advanceExport,
);

router.get(
  "/salary/export/excel",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.salaryExportExcel,
);

router.get(
  "/attendance/export/excel",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.attendanceExportExcel,
);

router.get(
  "/advance/export/excel",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.advanceExportExcel,
);

router.get(
  "/all-in-one/export/excel",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.allInOneExportExcel,
);

router.get(
  "/all-in-one/export",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.export"),
  ReportsController.allInOneExport,
);

router.get(
  "/all-in-one",
  allowRoles(Role.ADMIN, Role.SUPER_ADMIN),
  requireActionPermission("report.view"),
  ReportsController.allInOne,
);

export default router;
