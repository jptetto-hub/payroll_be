import { AsyncLocalStorage } from "node:async_hooks";

export interface TenantContext {
  id: string;
  slug: string;
  name: string;
  databaseUrl: string;
  readDatabaseUrl: string;
  status: "ACTIVE" | "INACTIVE" | "PROVISIONING" | "FAILED";
}

const storage = new AsyncLocalStorage<TenantContext>();

export const runWithTenant = <T>(context: TenantContext, callback: () => T) =>
  storage.run(context, callback);

export const getTenantContext = () => storage.getStore();
