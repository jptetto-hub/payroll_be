import { AccrualFrequency, Prisma } from "@prisma/client";
import { prisma, readPrisma } from "../../config/prisma";
import { SettingsService } from "../settings/settings.service";
import { logger } from "../../config/logger";
import { assertCurrentTenantActive } from "../../jobs/job-tenant";

const moneyDays = (value: number) => Math.round(value * 100) / 100;

const accruedThrough = (
  annualEntitlement: number,
  frequency: AccrualFrequency,
  asOf: Date,
) => {
  const monthNumber = asOf.getUTCMonth() + 1;
  if (frequency === AccrualFrequency.MONTHLY) {
    return moneyDays((annualEntitlement * monthNumber) / 12);
  }
  if (frequency === AccrualFrequency.QUARTERLY) {
    return moneyDays((annualEntitlement * Math.ceil(monthNumber / 3)) / 4);
  }
  if (frequency === AccrualFrequency.ANNUAL) return moneyDays(annualEntitlement);
  return 0;
};

const available = (balance: {
  opening: Prisma.Decimal;
  accrued: Prisma.Decimal;
  adjusted: Prisma.Decimal;
  carried: Prisma.Decimal;
  used: Prisma.Decimal;
}) =>
  moneyDays(
    Number(balance.opening) +
      Number(balance.accrued) +
      Number(balance.adjusted) +
      Number(balance.carried) -
      Number(balance.used),
  );

export class LeaveAccrualService {
  static async ensureForEmployee(employeeId: string, asOf: Date) {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings.leaveManagementEnabled) return [];

    const year = asOf.getUTCFullYear();
    const leaveTypes = await readPrisma.leaveType.findMany({
      where: { isActive: true },
    });

    return prisma.$transaction(async (tx) => {
      const balances = [];
      for (const leaveType of leaveTypes) {
        const previous = leaveType.carryForwardEnabled
          ? await tx.leaveBalance.findUnique({
              where: {
                employeeId_leaveTypeId_year: {
                  employeeId,
                  leaveTypeId: leaveType.id,
                  year: year - 1,
                },
              },
            })
          : null;
        const previousAvailable = previous ? Math.max(available(previous), 0) : 0;
        const carried = leaveType.carryForwardEnabled
          ? moneyDays(
              Math.min(
                previousAvailable,
                leaveType.maxCarryForward === null
                  ? previousAvailable
                  : Number(leaveType.maxCarryForward),
              ),
            )
          : 0;
        const accrued = accruedThrough(
          Number(leaveType.annualEntitlement),
          leaveType.accrualFrequency,
          asOf,
        );

        balances.push(
          await tx.leaveBalance.upsert({
            where: {
              employeeId_leaveTypeId_year: {
                employeeId,
                leaveTypeId: leaveType.id,
                year,
              },
            },
            create: {
              employeeId,
              leaveTypeId: leaveType.id,
              year,
              accrued,
              carried,
            },
            update: { accrued, carried },
          }),
        );
      }
      return balances;
    });
  }

  static async run(asOf = new Date()) {
    const settings = await SettingsService.getSystemSettingCached();
    if (!settings.leaveManagementEnabled) return { employees: 0, balances: 0 };
    const employees = await readPrisma.employee.findMany({
      where: { status: "ACTIVE", joiningDate: { lte: asOf } },
      select: { id: true },
    });
    let balances = 0;
    for (const employee of employees) {
      balances += (await this.ensureForEmployee(employee.id, asOf)).length;
    }
    return { employees: employees.length, balances };
  }

  static available(balance: Parameters<typeof available>[0]) {
    return available(balance);
  }
}

export const startTenantLeaveAccrualWorker = () => {
  const run = () =>
    void assertCurrentTenantActive()
      .then(() => LeaveAccrualService.run())
      .catch((error) =>
      logger.error({ error }, "Tenant leave accrual failed"),
    );
  run();
  return setInterval(
    run,
    Number(process.env.LEAVE_ACCRUAL_INTERVAL_MS || 6 * 60 * 60 * 1000),
  );
};
