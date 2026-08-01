import app from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { initSentry } from "./config/sentry";
import { startOrganizationTimezoneSubscriber } from "./config/timezone-sync";
import { PlatformCompanyService } from "./modules/platform/platform-company.service";

initSentry();

const startServer = async () => {
  try {
    await PlatformCompanyService.ensureReady();
    await startOrganizationTimezoneSubscriber();
  } catch (error) {
    logger.warn({ error }, "Platform initialization or timezone subscriber failed");
  }

  app.listen(env.port, () => {
    logger.info({ port: env.port }, "Server started");
  });
};

void startServer();
