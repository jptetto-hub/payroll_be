import { logger } from "./logger";
import { redis } from "./redis";
import { setOrganizationTimezone } from "./timezone";

const ORGANIZATION_TIMEZONE_CHANNEL = "settings:organization-timezone";

export const publishOrganizationTimezone = async (timezone: string, companySlug?: string) => {
  await redis.publish(
    ORGANIZATION_TIMEZONE_CHANNEL,
    JSON.stringify({ timezone, companySlug: companySlug || null }),
  );
};

export const startOrganizationTimezoneSubscriber = async () => {
  const subscriber = redis.duplicate();

  subscriber.on("error", (error) => {
    logger.error({ error }, "Organization timezone Redis subscriber failed");
  });

  await subscriber.subscribe(ORGANIZATION_TIMEZONE_CHANNEL);
  subscriber.on("message", (_channel, payload) => {
    try {
      const parsed = JSON.parse(payload) as { timezone?: string; companySlug?: string | null };
      const appliedTimezone = setOrganizationTimezone(parsed.timezone, parsed.companySlug || undefined);
      logger.info({ timezone: appliedTimezone, companySlug: parsed.companySlug }, "Organization timezone updated from Redis");
    } catch (error) {
      logger.error({ error, payload }, "Ignored invalid organization timezone from Redis");
    }
  });

  return subscriber;
};
