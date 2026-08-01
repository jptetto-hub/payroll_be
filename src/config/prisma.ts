import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "./env";
import { getTenantContext } from "./tenant-context";
import { logger } from "./logger";

const prismaLogConfig =
  process.env.ENABLE_PRISMA_QUERY_LOG === "true"
    ? [
        { emit: "event", level: "query" },
        { emit: "stdout", level: "error" },
        { emit: "stdout", level: "warn" },
      ]
    : [
        { emit: "stdout", level: "error" },
        { emit: "stdout", level: "warn" },
      ];

const adapterUrl = (connectionString: string | undefined) => {
  if (!connectionString) return connectionString;
  const url = new URL(connectionString);
  if (
    url.searchParams.get("sslmode") === "require" &&
    !url.searchParams.has("uselibpqcompat")
  ) {
    url.searchParams.set("uselibpqcompat", "true");
  }
  return url.toString();
};

const createClient = (connectionString: string | undefined, max: number) => {
  if (!connectionString) {
    throw new Error("A tenant DATABASE_URL is required for this operation");
  }

  const adapter = new PrismaPg({
    connectionString: adapterUrl(connectionString),
    max,
    connectionTimeoutMillis: Number(
      process.env.DATABASE_POOL_CONNECTION_TIMEOUT_MS || 10_000,
    ),
    idleTimeoutMillis: Number(
      process.env.DATABASE_POOL_IDLE_TIMEOUT_MS || 30_000,
    ),
  });

  return new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: Number(process.env.PRISMA_TRANSACTION_MAX_WAIT_MS || 30_000),
      timeout: Number(process.env.PRISMA_TRANSACTION_TIMEOUT_MS || 60_000),
    },
    log: prismaLogConfig as any,
  });
};

const primaryClients = new Map<string, PrismaClient>();
const readClients = new Map<string, PrismaClient>();

const clientKey = (databaseUrl: string) => {
  try {
    const url = new URL(databaseUrl);
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return databaseUrl;
  }
};

const getClient = (read: boolean) => {
  const context = getTenantContext();
  const databaseUrl = read
    ? context?.readDatabaseUrl || env.readDatabaseUrl
    : context?.databaseUrl || env.databaseUrl;
  const clients = read ? readClients : primaryClients;
  const key = clientKey(databaseUrl || "");
  const existing = clients.get(key);
  if (existing) return existing;

  const client = createClient(
    databaseUrl,
    Number(
      process.env[read ? "READ_DATABASE_POOL_MAX" : "DATABASE_POOL_MAX"] ||
        (read ? 1 : 2),
    ),
  );
  clients.set(key, client);
  return client;
};

const proxyClient = (read: boolean) =>
  new Proxy({} as PrismaClient, {
    get(_target, property) {
      const client = getClient(read) as any;
      const value = client[property];
      return typeof value === "function" ? value.bind(client) : value;
    },
  });

export const prisma = proxyClient(false);
export const readPrisma = proxyClient(true);

export const disconnectTenantClients = async () => {
  await Promise.all(
    [...primaryClients.values(), ...readClients.values()].map((client) =>
      client.$disconnect(),
    ),
  );
  primaryClients.clear();
  readClients.clear();
};

if (process.env.ENABLE_PRISMA_QUERY_LOG === "true") {
  logger.info("Dynamic tenant Prisma clients enabled");
}

export type PrismaClientLike = PrismaClient;
