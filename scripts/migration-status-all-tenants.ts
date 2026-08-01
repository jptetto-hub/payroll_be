import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { controlPool } from "../src/config/control-db";
import { PlatformCompanyService } from "../src/modules/platform/platform-company.service";

const execFileAsync = promisify(execFile);

const outputText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

async function main() {
  await PlatformCompanyService.ensureReady();

  const requestedSlug = process.env.COMPANY_SLUG?.trim().toLowerCase();
  const registeredCompanies = await PlatformCompanyService.list(true);
  const companies = requestedSlug
    ? registeredCompanies.filter((company) => company.slug === requestedSlug)
    : registeredCompanies;

  if (requestedSlug && companies.length === 0) {
    throw new Error(`Company '${requestedSlug}' is not registered in payroll_control`);
  }

  if (companies.length === 0) {
    console.log("No company databases are registered in payroll_control.");
    return;
  }

  let failed = 0;
  const prismaExecutable = process.platform === "win32" ? "npx.cmd" : "npx";
  const backendDirectory = path.resolve(__dirname, "..");

  for (const company of companies) {
    console.log(`\n=== ${company.name} (${company.slug}) ===`);

    try {
      const result = await execFileAsync(
        prismaExecutable,
        ["prisma", "migrate", "status"],
        {
          cwd: backendDirectory,
          env: {
            ...process.env,
            DATABASE_URL: company.databaseUrl,
            READ_DATABASE_URL: company.databaseUrl,
            PRISMA_CONFIG_USE_ENV_ONLY: "true",
          },
          timeout: 120_000,
          maxBuffer: 2 * 1024 * 1024,
        },
      );

      const stdout = outputText(result.stdout);
      const stderr = outputText(result.stderr);
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
    } catch (error: any) {
      failed += 1;
      const stdout = outputText(error?.stdout);
      const stderr = outputText(error?.stderr);
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
      if (!stdout && !stderr) {
        console.error(error instanceof Error ? error.message : "Migration status failed");
      }
    }
  }

  if (failed > 0) {
    throw new Error(`${failed} company migration status check(s) require attention`);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await controlPool.end();
  });
