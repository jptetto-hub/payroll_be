import { getTenantContext, runWithTenant } from "../config/tenant-context";
import { PlatformCompanyService } from "../modules/platform/platform-company.service";

export const requireTenantSlugForJob = () => {
  const tenant = getTenantContext();
  if (!tenant?.slug) {
    throw new Error("Tenant context is required before enqueueing a background job");
  }
  return tenant.slug;
};

export const runJobWithTenant = async <T>(
  tenantSlug: unknown,
  callback: () => Promise<T>,
) => {
  if (typeof tenantSlug !== "string" || !tenantSlug.trim()) {
    throw new Error("Background job rejected because tenantSlug is missing");
  }
  const company = await PlatformCompanyService.getBySlug(tenantSlug);
  return runWithTenant(company, callback);
};

export const assertCurrentTenantActive = async () => {
  const tenantSlug = requireTenantSlugForJob();
  await PlatformCompanyService.getBySlug(tenantSlug);
};
