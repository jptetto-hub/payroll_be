import { RuleVersionStatus, StatutoryRuleType } from "@prisma/client";
import { readPrisma } from "../../config/prisma";
import { SettingsService } from "../settings/settings.service";

const roundMoney = (value: number, mode = "NEAREST") => {
  const scaled = (value + Number.EPSILON) * 100;
  if (mode === "UP") return Math.ceil(scaled) / 100;
  if (mode === "DOWN") return Math.floor(scaled) / 100;
  return Math.round(scaled) / 100;
};

const profileEnabled = (ruleType: StatutoryRuleType, profile: any) => {
  if (ruleType === "EPF") return profile?.pfEnabled;
  if (ruleType === "ESI") return profile?.esiEnabled;
  if (ruleType === "PT") return profile?.ptEnabled;
  if (ruleType === "LWF") return profile?.lwfEnabled;
  if (ruleType === "TDS") return profile?.tdsEnabled;
  return true;
};

export class CompliancePayrollService {
  static async calculate(input: {
    employeeId: string;
    standardSalary: number;
    baseGrossSalary: number;
    periodStart: Date;
    periodEnd: Date;
    adjustmentPayrollId?: string;
  }) {
    const settings = await SettingsService.getSystemSettingCached();
    const [profile, adjustments, rules] = await Promise.all([
      readPrisma.employeeStatutoryProfile.findUnique({ where: { employeeId: input.employeeId } }),
      readPrisma.payAdjustment.findMany({ where: { employeeId: input.employeeId, status: "APPROVED", ...(input.adjustmentPayrollId ? { payrollId: { in: [input.adjustmentPayrollId] } } : { payrollId: null }), periodStart: { lte: input.periodEnd }, periodEnd: { gte: input.periodStart } }, orderBy: { createdAt: "asc" } }),
      settings.statutoryComplianceEnabled
        ? readPrisma.statutoryRuleVersion.findMany({ where: { status: RuleVersionStatus.ACTIVE, effectiveFrom: { lte: input.periodEnd }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.periodStart } }] }, orderBy: [{ ruleType: "asc" }, { version: "desc" }] })
        : Promise.resolve([]),
    ]);

    const earningAdjustments = adjustments.filter((item) => item.type !== "RECOVERY");
    const deductionAdjustments = adjustments.filter((item) => item.type === "RECOVERY");
    let otherEarnings = roundMoney(earningAdjustments.reduce((sum, item) => sum + Number(item.amount), 0));
    const otherDeduction = roundMoney(deductionAdjustments.reduce((sum, item) => sum + Number(item.amount), 0));
    const lines: Array<any> = [];
    const seen = new Set<StatutoryRuleType>();

    for (const rule of rules) {
      if (seen.has(rule.ruleType) || !profileEnabled(rule.ruleType, profile)) continue;
      seen.add(rule.ruleType);
      const formula = rule.formula as any;
      const rawBase = formula.wageBase === "STANDARD_SALARY" ? input.standardSalary : input.baseGrossSalary;
      const wageBase = formula.wageCeiling ? Math.min(rawBase, Number(formula.wageCeiling)) : rawBase;
      const employeeAmount = formula.employeeFixedAmount != null ? Number(formula.employeeFixedAmount) : wageBase * Number(formula.employeeRate || 0) / 100;
      const employerAmount = formula.employerFixedAmount != null ? Number(formula.employerFixedAmount) : wageBase * Number(formula.employerRate || 0) / 100;
      const earningAmount = rule.ruleType === StatutoryRuleType.STATUTORY_BONUS ? employeeAmount : 0;
      if (earningAmount) otherEarnings = roundMoney(otherEarnings + earningAmount, formula.rounding);
      lines.push({ ruleVersionId: rule.id, ruleType: rule.ruleType, employeeAmount: rule.ruleType === StatutoryRuleType.STATUTORY_BONUS ? 0 : roundMoney(employeeAmount, formula.rounding), employerAmount: roundMoney(employerAmount, formula.rounding), earningAmount: roundMoney(earningAmount, formula.rounding), taxableAmount: wageBase, calculation: { formula, wageBase, ruleChecksum: rule.checksum } });
    }
    const statutoryDeduction = roundMoney(lines.reduce((sum, line) => sum + line.employeeAmount, 0));
    return { otherEarnings, otherDeduction, statutoryDeduction, lines, adjustmentIds: adjustments.map((item) => item.id), adjustments: adjustments.map((item) => ({ id: item.id, type: item.type, amount: Number(item.amount), taxable: item.taxable, description: item.description })) };
  }
}
