export const getValidTimezone = (value: string | undefined, fallback: string) => {
  const timezone = value || fallback;

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return timezone;
  } catch {
    throw new Error(`Invalid IANA timezone: ${timezone}`);
  }
};

export const APP_TIMEZONE = getValidTimezone(process.env.APP_TIMEZONE, "UTC");

const organizationTimezones = new Map<string, string>();
const currentScope = (scope?: string) => scope || getTenantContext()?.slug || "default";

export const getOrganizationTimezone = (scope?: string) =>
  organizationTimezones.get(currentScope(scope)) || APP_TIMEZONE;

export const setOrganizationTimezone = (timezone: string | undefined, scope?: string) => {
  const applied = getValidTimezone(timezone, APP_TIMEZONE);
  organizationTimezones.set(currentScope(scope), applied);
  return applied;
};

export const getConfiguredTimezone = (value: string | undefined) =>
  getValidTimezone(value, getOrganizationTimezone());
import { getTenantContext } from "./tenant-context";
