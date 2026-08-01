import { randomUUID } from "node:crypto";
import type { TenantIntegration } from "@prisma/client";
import { decryptPlatformSecret } from "../../shared/security/platform-secret.util";
import { AppError } from "../../shared/utils/app-error";

const allowedHosts = () =>
  (process.env.INTEGRATION_ALLOWED_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

const assertEndpointAllowed = (rawUrl: string) => {
  const url = new URL(rawUrl);
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new AppError("Production integrations require an HTTPS endpoint", 409);
  }
  const allowlist = allowedHosts();
  const host = url.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost";
  const permitted = allowlist.some((entry) => host === entry);
  if (!permitted && !(process.env.NODE_ENV !== "production" && isLoopback)) {
    throw new AppError(
      "Integration endpoint is not in INTEGRATION_ALLOWED_HOSTS",
      409,
    );
  }
  return url;
};

export class IntegrationAdapterService {
  static async push(
    integration: TenantIntegration,
    payload: unknown,
    idempotencyKey: string = randomUUID(),
  ) {
    const config = integration.config as any;
    const endpoint = assertEndpointAllowed(String(config.endpointUrl || ""));
    if (!integration.secretEncrypted) {
      throw new AppError("Integration credential has not been configured", 409);
    }
    const secret = decryptPlatformSecret(integration.secretEncrypted);
    const reserved = new Set([
      "authorization",
      "content-length",
      "content-type",
      "host",
      "idempotency-key",
      "x-organization-id",
      "x-payroll-integration",
    ]);
    const additionalHeaders = Object.fromEntries(
      Object.entries(config.additionalHeaders || {}).map(([name, value]) => {
        if (
          reserved.has(name.trim().toLowerCase()) ||
          !/^[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(name) ||
          /[\r\n]/.test(String(value))
        ) {
          throw new AppError(`Integration header ${name} is reserved or invalid`, 409);
        }
        return [name, String(value)];
      }),
    );
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Number(process.env.INTEGRATION_REQUEST_TIMEOUT_MS || 20_000),
    );
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          ...additionalHeaders,
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
          "Idempotency-Key": idempotencyKey,
          "X-Payroll-Integration": integration.provider,
          ...(config.organizationId
            ? { "X-Organization-Id": String(config.organizationId) }
            : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = (await response.text()).slice(0, 1_000_000);
      let body: unknown = text;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        // Keep the bounded response text for provider diagnostics.
      }
      if (!response.ok) {
        throw new AppError(
          `Provider rejected the request (${response.status})`,
          502,
          [body],
        );
      }
      return {
        status: response.status,
        providerRequestId:
          response.headers.get("x-request-id") ||
          response.headers.get("x-correlation-id") ||
          null,
        body,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new AppError("Integration provider timed out", 504);
      }
      throw new AppError("Integration provider could not be reached", 502);
    } finally {
      clearTimeout(timeout);
    }
  }
}
