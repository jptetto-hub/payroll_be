import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import bcrypt from "bcryptjs";
import {
  AttendanceMode,
  EmployeeStatus,
  Role,
  SalaryStructureMode,
  SalaryType,
} from "@prisma/client";
import { env } from "../../config/env";
import { controlPool, ensureControlSchema } from "../../config/control-db";
import { runWithTenant, type TenantContext } from "../../config/tenant-context";
import { prisma } from "../../config/prisma";
import { AppError } from "../../shared/utils/app-error";

const execFileAsync = promisify(execFile);
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const COMPANY_VALIDITY_PLANS = [
  "LIFETIME",
  "3_MONTHS",
  "6_MONTHS",
  "1_YEAR",
  "2_YEARS",
  "5_YEARS",
] as const;

export type CompanyValidityPlan = (typeof COMPANY_VALIDITY_PLANS)[number];

export type PlatformCompany = TenantContext & {
  databaseName: string;
  appTitle: string | null;
  createdAt: string;
  updatedAt: string;
  deactivatedAt: string | null;
  validityPlan: CompanyValidityPlan;
  validFrom: string;
  validUntil: string | null;
  manualDeactivationOnly: boolean;
  metadata: Record<string, unknown>;
};

const toCompany = (row: any): PlatformCompany => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  appTitle: row.app_title,
  databaseName: row.database_name,
  databaseUrl: row.database_url,
  readDatabaseUrl: row.read_database_url || row.database_url,
  status: row.status,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
  deactivatedAt: row.deactivated_at
    ? new Date(row.deactivated_at).toISOString()
    : null,
  validityPlan: (row.validity_plan || "LIFETIME") as CompanyValidityPlan,
  validFrom: new Date(row.valid_from || row.created_at).toISOString(),
  validUntil: row.valid_until
    ? new Date(row.valid_until).toISOString()
    : null,
  manualDeactivationOnly: Boolean(row.manual_deactivation_only),
  metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
});

const publicCompany = (company: PlatformCompany) => ({
  id: company.id,
  slug: company.slug,
  name: company.name,
  appTitle: company.appTitle,
  status: company.status,
  validityPlan: company.validityPlan,
  validFrom: company.validFrom,
  validUntil: company.validUntil,
  manualDeactivationOnly: company.manualDeactivationOnly,
  profile: company.metadata,
  appUrl: env.platformAppUrl?.replace(/\/+$/, "") || null,
});

const databaseNameForSlug = (slug: string) => `payroll_${slug.replace(/-/g, "_")}`;

const validityDate = (plan: CompanyValidityPlan, from = new Date()) => {
  if (plan === "LIFETIME") return null;
  const until = new Date(from);
  if (plan === "3_MONTHS") until.setMonth(until.getMonth() + 3);
  if (plan === "6_MONTHS") until.setMonth(until.getMonth() + 6);
  if (plan === "1_YEAR") until.setFullYear(until.getFullYear() + 1);
  if (plan === "2_YEARS") until.setFullYear(until.getFullYear() + 2);
  if (plan === "5_YEARS") until.setFullYear(until.getFullYear() + 5);
  return until;
};

const quoteIdentifier = (value: string) => `"${value.replace(/"/g, '""')}"`;

const buildDatabaseUrl = (databaseName: string) => {
  const source = env.databaseAdminUrl || env.databaseUrl;
  if (!source) {
    throw new AppError("DATABASE_ADMIN_URL is required to create a company database", 503);
  }
  const url = new URL(source);
  url.pathname = `/${databaseName}`;
  return url.toString();
};

const createDatabase = async (databaseName: string) => {
  const adminUrl = env.databaseAdminUrl || env.databaseUrl;
  if (!adminUrl) {
    throw new AppError("DATABASE_ADMIN_URL is required to create a company database", 503);
  }
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const existing = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [databaseName],
    );
    if (existing.rowCount === 0) {
      await client.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    }
  } finally {
    await client.end();
  }
};

export const migrateTenantDatabase = async (databaseUrl: string) => {
  await execFileAsync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["prisma", "migrate", "deploy"],
    {
      cwd: path.resolve(__dirname, "../../.."),
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        READ_DATABASE_URL: databaseUrl,
        PRISMA_CONFIG_USE_ENV_ONLY: "true",
      },
      timeout: 120_000,
    },
  );
};

export class PlatformCompanyService {
  static async ensureReady() {
    await ensureControlSchema();
    // Company records are created only through the Admin Portal. Do not
    // recreate a legacy default tenant from environment variables after a
    // clean reset; an empty control database must remain empty until the
    // vendor provisions the first company.
    return true;
  }

  static async getBySlug(slug: string, includeInactive = false) {
    await this.ensureReady();
    await this.expireDueCompanies();
    const result = await controlPool.query(
      `SELECT * FROM platform_companies
       WHERE slug = $1`,
      [slug.trim().toLowerCase()],
    );
    if (result.rowCount === 0) {
      throw new AppError("Company was not found", 404);
    }
    const company = toCompany(result.rows[0]);
    if (!includeInactive && company.status !== "ACTIVE") {
      throw new AppError("This company is deactivated", 403);
    }
    if (!includeInactive) {
      const subscription = await controlPool.query(
        `SELECT status, trial_ends_at, current_period_end
         FROM platform_subscriptions WHERE company_id = $1`,
        [company.id],
      );
      const row = subscription.rows[0];
      if (row && !["TRIAL", "ACTIVE"].includes(row.status)) {
        throw new AppError("Company subscription is not active", 402);
      }
      const expiry = row?.status === "TRIAL" ? row.trial_ends_at : row?.current_period_end;
      if (expiry && new Date(expiry).getTime() <= Date.now()) {
        throw new AppError("Company subscription has expired", 402);
      }
    }
    return company;
  }

  static async getRequested(slug?: string | null) {
    const requested = slug?.trim().toLowerCase();
    if (!requested) {
      throw new AppError("Select a company before continuing", 400);
    }
    return this.getBySlug(requested);
  }

  static async list(includeInactive = true) {
    await this.ensureReady();
    await this.expireDueCompanies();
    const result = await controlPool.query(
      `SELECT * FROM platform_companies ORDER BY name ASC`,
    );
    return result.rows.map(toCompany).filter((company) => includeInactive || company.status === "ACTIVE");
  }

  static async listSafe(includeInactive = true) {
    return (await this.list(includeInactive)).map(publicCompany);
  }

  static async listForControl(platformUserId?: string) {
    let companies = await this.list(true);
    if (platformUserId) {
      const root = await controlPool.query(
        "SELECT is_root FROM platform_users WHERE id = $1 AND status = 'ACTIVE'",
        [platformUserId],
      );
      if (root.rows[0]?.is_root !== true) {
        const assigned = await controlPool.query(
          "SELECT company_id FROM platform_company_admins WHERE platform_user_id = $1",
          [platformUserId],
        );
        const allowed = new Set(assigned.rows.map((row) => row.company_id));
        companies = companies.filter((company) => allowed.has(company.id));
      }
    }
    const assignments = await controlPool.query(
      `SELECT pca.company_id, pu.id, pu.name, pu.email, pu.phone
       FROM platform_company_admins pca
       JOIN platform_users pu ON pu.id = pca.platform_user_id
       ORDER BY pu.name ASC`,
    );
    const byCompany = new Map<string, Array<Record<string, string | null>>>();
    for (const row of assignments.rows) {
      const current = byCompany.get(row.company_id) || [];
      current.push({
        id: row.id,
        name: row.name,
        email: row.email || null,
        phone: row.phone,
      });
      byCompany.set(row.company_id, current);
    }
    return companies.map((company) => ({
      ...publicCompany(company),
      assignedAdmins: byCompany.get(company.id) || [],
    }));
  }

  static async assertPlatformAdminCanManage(platformUserId: string | undefined, companyId: string) {
    if (!platformUserId) return;
    const result = await controlPool.query(
      `SELECT pu.is_root,
              EXISTS(
                SELECT 1 FROM platform_company_admins pca
                WHERE pca.platform_user_id = pu.id AND pca.company_id = $2
              ) AS assigned
       FROM platform_users pu
       WHERE pu.id = $1 AND pu.status = 'ACTIVE'`,
      [platformUserId, companyId],
    );
    if (result.rowCount === 0 || (!result.rows[0].is_root && !result.rows[0].assigned)) {
      throw new AppError("This platform administrator is not assigned to the company", 403);
    }
  }

  static async listPublic() {
    return this.listSafe(false);
  }

  static async assignPlatformAdmin(platformUserId: string, companyId: string) {
    await this.ensureReady();
    const result = await controlPool.query(
      "SELECT id FROM platform_users WHERE id = $1 AND status = 'ACTIVE'",
      [platformUserId],
    );
    if (result.rowCount === 0) {
      throw new AppError("Active platform administrator was not found", 404);
    }
    const company = await controlPool.query(
      "SELECT id FROM platform_companies WHERE id = $1",
      [companyId],
    );
    if (company.rowCount === 0) {
      throw new AppError("Company was not found", 404);
    }
    await controlPool.query(
      `INSERT INTO platform_company_admins (platform_user_id, company_id)
       VALUES ($1, $2)
       ON CONFLICT (platform_user_id, company_id) DO NOTHING`,
      [platformUserId, companyId],
    );
  }

  static async unassignPlatformAdmin(platformUserId: string, companyId: string) {
    await this.ensureReady();
    await controlPool.query(
      "DELETE FROM platform_company_admins WHERE platform_user_id = $1 AND company_id = $2",
      [platformUserId, companyId],
    );
  }

  static async replacePlatformAdmins(slug: string, platformUserIds: string[], actorId?: string) {
    const company = await this.getBySlug(slug, true);
    await this.assertPlatformAdminCanManage(actorId, company.id);
    const ids = [...new Set(platformUserIds)];
    const client = await controlPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "DELETE FROM platform_company_admins WHERE company_id = $1",
        [company.id],
      );
      for (const platformUserId of ids) {
        await client.query(
          `INSERT INTO platform_company_admins (platform_user_id, company_id)
           SELECT id, $2 FROM platform_users WHERE id = $1 AND status = 'ACTIVE'
           ON CONFLICT (platform_user_id, company_id) DO NOTHING`,
          [platformUserId, company.id],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return (await this.listForControl(actorId)).find((item) => item.slug === slug);
  }

  static async updateValidity(slug: string, validityPlan: CompanyValidityPlan, actorId?: string) {
    if (!COMPANY_VALIDITY_PLANS.includes(validityPlan)) {
      throw new AppError("Unsupported company validity plan", 400);
    }
    const company = await this.getBySlug(slug, true);
    await this.assertPlatformAdminCanManage(actorId, company.id);
    const validFrom = new Date();
    const validUntil = validityDate(validityPlan, validFrom);
    await controlPool.query(
      `UPDATE platform_companies
       SET validity_plan = $2,
           valid_from = $3,
           valid_until = $4,
           manual_deactivation_only = $5,
           updated_at = NOW()
       WHERE id = $1`,
      [company.id, validityPlan, validFrom, validUntil, validityPlan === "LIFETIME"],
    );
    return this.getBySlug(slug, true);
  }

  static async expireDueCompanies() {
    await controlPool.query(
      `UPDATE platform_companies
       SET status = 'INACTIVE', deactivated_at = NOW(), updated_at = NOW()
       WHERE status = 'ACTIVE'
         AND manual_deactivation_only = false
         AND valid_until IS NOT NULL
         AND valid_until <= NOW()`,
    );
  }

  static async createCompany(input: {
    name: string;
    appTitle?: string | null;
    slug: string;
    adminName: string;
    adminPhone: string;
    adminEmail: string;
    adminPassword: string;
    companyCode: string;
    companyLegalName?: string | null;
    country?: string;
    currencyCode?: string;
    validityPlan?: CompanyValidityPlan;
    companyTagline?: string | null;
    registrationNumber?: string | null;
    taxIdentificationNumber?: string | null;
    payrollContactEmail?: string | null;
    payrollContactPhone?: string | null;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    companyLogoUrl?: string | null;
    organizationTimezone?: string;
    advancesEnabled?: boolean;
    attendanceMode?: "MANUAL" | "BIOMETRIC";
    salaryStructureMode?: "DISABLED" | "OPTIONAL" | "REQUIRED";
  }, owner?: {
    appUserId?: string | null;
    platformUserId?: string | null;
    phone?: string | null;
    name?: string | null;
    email?: string | null;
  }) {
    await this.ensureReady();
    const slug = input.slug.trim().toLowerCase();
    if (!SLUG_PATTERN.test(slug)) {
      throw new AppError("Company slug must contain lowercase letters, numbers, and hyphens only", 400);
    }
    if (input.adminPassword.length < 8) {
      throw new AppError("First admin password must be at least 8 characters", 400);
    }

    const duplicate = await controlPool.query(
      "SELECT 1 FROM platform_companies WHERE slug = $1",
      [slug],
    );
    if (duplicate.rowCount) throw new AppError("Company slug already exists", 409);

    const databaseName = databaseNameForSlug(slug);
    const databaseUrl = buildDatabaseUrl(databaseName);
    const validityPlan = input.validityPlan || "LIFETIME";
    if (!COMPANY_VALIDITY_PLANS.includes(validityPlan)) {
      throw new AppError("Unsupported company validity plan", 400);
    }
    const validFrom = new Date();
    const validUntil = validityDate(validityPlan, validFrom);
    await createDatabase(databaseName);

    const id = randomUUID();
    await controlPool.query(
      `INSERT INTO platform_companies
        (id, slug, name, app_title, database_name, database_url, read_database_url, status,
         validity_plan, valid_from, valid_until, manual_deactivation_only, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $6, 'PROVISIONING', $7, $8, $9, $10, $11::jsonb)`,
      [
        id,
        slug,
        input.name.trim(),
        input.appTitle?.trim() || input.name.trim(),
        databaseName,
        databaseUrl,
        validityPlan,
        validFrom,
        validUntil,
        validityPlan === "LIFETIME",
        JSON.stringify({
          companyCode: input.companyCode.trim().toUpperCase(),
          companyLegalName: input.companyLegalName?.trim() || input.name.trim(),
          country: input.country?.trim() || "India",
          currencyCode: input.currencyCode?.trim().toUpperCase() || "INR",
          companyTagline: input.companyTagline?.trim() || "Payroll & Attendance Management",
          registrationNumber: input.registrationNumber?.trim() || null,
          taxIdentificationNumber: input.taxIdentificationNumber?.trim() || null,
          payrollContactEmail: input.payrollContactEmail?.trim() || null,
          payrollContactPhone: input.payrollContactPhone?.trim() || null,
          addressLine1: input.addressLine1?.trim() || null,
          addressLine2: input.addressLine2?.trim() || null,
          city: input.city?.trim() || null,
          state: input.state?.trim() || null,
          postalCode: input.postalCode?.trim() || null,
          companyLogoUrl: input.companyLogoUrl?.trim() || null,
          organizationTimezone: input.organizationTimezone?.trim() || "Asia/Kolkata",
          advancesEnabled: input.advancesEnabled ?? true,
          attendanceMode: "MANUAL",
          salaryStructureMode: input.salaryStructureMode || "OPTIONAL",
        }),
      ],
    );
    await controlPool.query(
      `INSERT INTO platform_subscriptions
        (company_id, plan_code, status, current_period_end, employee_limit)
       VALUES ($1, 'STANDARD', 'ACTIVE', $2, NULL)
       ON CONFLICT (company_id) DO NOTHING`,
      [id, validUntil],
    );
    await controlPool.query(
      `INSERT INTO tenant_schema_versions (company_id, migration_status, checked_at)
       VALUES ($1, 'PENDING', NOW())
       ON CONFLICT (company_id) DO NOTHING`,
      [id],
    );

    try {
      await migrateTenantDatabase(databaseUrl);
      const company = toCompany((await controlPool.query(
        "SELECT * FROM platform_companies WHERE id = $1",
        [id],
      )).rows[0]);
      await runWithTenant(company, async () => {
        const password = await bcrypt.hash(input.adminPassword, env.bcryptSaltRounds);
        const admin = await prisma.employee.create({
          data: {
            employeeCode: `ADMIN-${input.companyCode.trim().toUpperCase()}`,
            name: input.adminName.trim(),
            email: input.adminEmail.trim(),
            phone: input.adminPhone.trim(),
            password,
            joiningDate: new Date(),
            salaryType: SalaryType.MONTHLY,
            status: EmployeeStatus.ACTIVE,
            role: Role.ADMIN,
          },
        });
        const appUser = await prisma.appUser.create({
          data: {
            employeeId: admin.id,
            name: admin.name,
            email: admin.email,
            phone: admin.phone!,
            password,
            legacyRole: Role.ADMIN,
            status: "ACTIVE",
          },
        });
        const role = await prisma.roleDefinition.findUnique({ where: { code: Role.ADMIN }, select: { id: true } });
        if (role) {
          await prisma.userRoleAssignment.create({
            data: { userId: appUser.id, roleId: role.id },
          });
        }
        await prisma.systemSetting.upsert({
          where: { id: "default-settings" },
          update: {
            companyName: input.name.trim(),
            companyLegalName: input.companyLegalName?.trim() || input.name.trim(),
            companyAppTitle: input.appTitle?.trim() || input.name.trim(),
            companyTagline: input.companyTagline?.trim() || "Payroll & Attendance Management",
            companySlug: slug,
            companyCode: input.companyCode.trim().toUpperCase(),
            registrationNumber: input.registrationNumber?.trim() || null,
            taxIdentificationNumber: input.taxIdentificationNumber?.trim() || null,
            payrollContactEmail: input.payrollContactEmail?.trim() || null,
            payrollContactPhone: input.payrollContactPhone?.trim() || null,
            addressLine1: input.addressLine1?.trim() || null,
            addressLine2: input.addressLine2?.trim() || null,
            city: input.city?.trim() || null,
            state: input.state?.trim() || null,
            postalCode: input.postalCode?.trim() || null,
            country: input.country?.trim() || "India",
            currencyCode: input.currencyCode?.trim().toUpperCase() || "INR",
            companyLogoUrl: input.companyLogoUrl?.trim() || null,
            organizationTimezone: input.organizationTimezone?.trim() || "Asia/Kolkata",
            advancesEnabled: input.advancesEnabled ?? true,
            attendanceMode: AttendanceMode.MANUAL,
            salaryStructureMode:
              input.salaryStructureMode === "DISABLED"
                ? SalaryStructureMode.DISABLED
                : input.salaryStructureMode === "REQUIRED"
                  ? SalaryStructureMode.REQUIRED
                  : SalaryStructureMode.OPTIONAL,
            setupCompletedAt: new Date(),
          },
          create: {
            id: "default-settings",
            companyName: input.name.trim(),
            companyLegalName: input.companyLegalName?.trim() || input.name.trim(),
            companyAppTitle: input.appTitle?.trim() || input.name.trim(),
            companyTagline: input.companyTagline?.trim() || "Payroll & Attendance Management",
            companySlug: slug,
            companyCode: input.companyCode.trim().toUpperCase(),
            registrationNumber: input.registrationNumber?.trim() || null,
            taxIdentificationNumber: input.taxIdentificationNumber?.trim() || null,
            payrollContactEmail: input.payrollContactEmail?.trim() || null,
            payrollContactPhone: input.payrollContactPhone?.trim() || null,
            addressLine1: input.addressLine1?.trim() || null,
            addressLine2: input.addressLine2?.trim() || null,
            city: input.city?.trim() || null,
            state: input.state?.trim() || null,
            postalCode: input.postalCode?.trim() || null,
            country: input.country?.trim() || "India",
            currencyCode: input.currencyCode?.trim().toUpperCase() || "INR",
            companyLogoUrl: input.companyLogoUrl?.trim() || null,
            organizationTimezone: input.organizationTimezone?.trim() || "Asia/Kolkata",
            advancesEnabled: input.advancesEnabled ?? true,
            attendanceMode: AttendanceMode.MANUAL,
            salaryStructureMode:
              input.salaryStructureMode === "DISABLED"
                ? SalaryStructureMode.DISABLED
                : input.salaryStructureMode === "REQUIRED"
                  ? SalaryStructureMode.REQUIRED
                  : SalaryStructureMode.OPTIONAL,
            setupCompletedAt: new Date(),
          },
        });
      });
      await controlPool.query(
        "UPDATE platform_companies SET status = 'ACTIVE', updated_at = NOW() WHERE id = $1",
        [id],
      );
      if (owner?.platformUserId) {
        await this.assignPlatformAdmin(owner.platformUserId, company.id);
      }
      return this.getBySlug(slug, true);
    } catch (error) {
      await controlPool.query(
        "UPDATE platform_companies SET status = 'FAILED', updated_at = NOW(), metadata = jsonb_build_object('error', $2::text) WHERE id = $1",
        [id, error instanceof Error ? error.message : "Provisioning failed"],
      );
      throw error;
    }
  }

  static async setStatus(slug: string, status: "ACTIVE" | "INACTIVE", actorId?: string) {
    await this.ensureReady();
    const company = await this.getBySlug(slug, true);
    await this.assertPlatformAdminCanManage(actorId, company.id);
    if (
      status === "ACTIVE" &&
      company.validUntil &&
      new Date(company.validUntil).getTime() <= Date.now()
    ) {
      throw new AppError("Renew the company validity before activating it", 409);
    }
    await controlPool.query(
      `UPDATE platform_companies
       SET status = $2, deactivated_at = CASE WHEN $2 = 'INACTIVE' THEN NOW() ELSE NULL END, updated_at = NOW()
       WHERE id = $1`,
      [company.id, status],
    );
    return this.getBySlug(slug, true);
  }

  static async updateProfile(
    slug: string,
    input: {
      name?: string;
      appTitle?: string | null;
      companyCode?: string;
      companyLegalName?: string | null;
      country?: string;
      currencyCode?: string;
      companyTagline?: string | null;
      registrationNumber?: string | null;
      taxIdentificationNumber?: string | null;
      payrollContactEmail?: string | null;
      payrollContactPhone?: string | null;
      addressLine1?: string | null;
      addressLine2?: string | null;
      city?: string | null;
      state?: string | null;
      postalCode?: string | null;
      companyLogoUrl?: string | null;
      organizationTimezone?: string;
      advancesEnabled?: boolean;
      salaryStructureMode?: "DISABLED" | "OPTIONAL" | "REQUIRED";
    },
    actorId?: string,
  ) {
    const company = await this.getBySlug(slug, true);
    await this.assertPlatformAdminCanManage(actorId, company.id);
    const profile = {
      ...company.metadata,
      ...input,
      ...(input.companyCode && { companyCode: input.companyCode.trim().toUpperCase() }),
      ...(input.currencyCode && { currencyCode: input.currencyCode.trim().toUpperCase() }),
    };
    await runWithTenant(company, async () => {
      await prisma.systemSetting.update({
        where: { id: "default-settings" },
        data: {
          ...(input.name !== undefined && { companyName: input.name.trim() }),
          ...(input.companyLegalName !== undefined && { companyLegalName: input.companyLegalName?.trim() || null }),
          ...(input.appTitle !== undefined && { companyAppTitle: input.appTitle?.trim() || input.name?.trim() || company.name }),
          ...(input.companyTagline !== undefined && { companyTagline: input.companyTagline?.trim() || null }),
          ...(input.companyCode !== undefined && { companyCode: input.companyCode.trim().toUpperCase() }),
          ...(input.registrationNumber !== undefined && { registrationNumber: input.registrationNumber?.trim() || null }),
          ...(input.taxIdentificationNumber !== undefined && { taxIdentificationNumber: input.taxIdentificationNumber?.trim() || null }),
          ...(input.payrollContactEmail !== undefined && { payrollContactEmail: input.payrollContactEmail?.trim() || null }),
          ...(input.payrollContactPhone !== undefined && { payrollContactPhone: input.payrollContactPhone?.trim() || null }),
          ...(input.addressLine1 !== undefined && { addressLine1: input.addressLine1?.trim() || null }),
          ...(input.addressLine2 !== undefined && { addressLine2: input.addressLine2?.trim() || null }),
          ...(input.city !== undefined && { city: input.city?.trim() || null }),
          ...(input.state !== undefined && { state: input.state?.trim() || null }),
          ...(input.postalCode !== undefined && { postalCode: input.postalCode?.trim() || null }),
          ...(input.country !== undefined && { country: input.country.trim() }),
          ...(input.currencyCode !== undefined && { currencyCode: input.currencyCode.trim().toUpperCase() }),
          ...(input.companyLogoUrl !== undefined && { companyLogoUrl: input.companyLogoUrl?.trim() || null }),
          ...(input.organizationTimezone !== undefined && { organizationTimezone: input.organizationTimezone.trim() }),
          ...(input.advancesEnabled !== undefined && { advancesEnabled: input.advancesEnabled }),
          ...(input.salaryStructureMode !== undefined && {
            salaryStructureMode:
              input.salaryStructureMode === "DISABLED" ? SalaryStructureMode.DISABLED
                : input.salaryStructureMode === "REQUIRED" ? SalaryStructureMode.REQUIRED
                  : SalaryStructureMode.OPTIONAL,
          }),
        },
      });
    });
    await controlPool.query(
      `UPDATE platform_companies
       SET name = COALESCE($2, name), app_title = COALESCE($3, app_title),
           metadata = $4::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [
        company.id,
        input.name?.trim() || null,
        input.appTitle?.trim() || input.name?.trim() || null,
        JSON.stringify(profile),
      ],
    );
    return this.getBySlug(slug, true);
  }
}
