import { controlPool } from "../src/config/control-db";
import { PlatformCompanyService, migrateTenantDatabase } from "../src/modules/platform/platform-company.service";

async function main() {
  await PlatformCompanyService.ensureReady();
  const companies = await PlatformCompanyService.list(true);
  let failed = 0;
  for (const company of companies) {
    await controlPool.query(
      `INSERT INTO tenant_schema_versions (company_id, migration_status, checked_at)
       VALUES ($1, 'RUNNING', NOW()) ON CONFLICT (company_id) DO UPDATE
       SET migration_status = 'RUNNING', checked_at = NOW(), error_message = NULL`,
      [company.id],
    );
    try {
      await migrateTenantDatabase(company.databaseUrl);
      await controlPool.query(
        `UPDATE tenant_schema_versions SET migration_status = 'CURRENT', checked_at = NOW(), error_message = NULL WHERE company_id = $1`,
        [company.id],
      );
      console.log(`migrated ${company.slug}`);
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "Migration failed";
      await controlPool.query(
        `UPDATE tenant_schema_versions SET migration_status = 'FAILED', checked_at = NOW(), error_message = $2 WHERE company_id = $1`,
        [company.id, message],
      );
      console.error(`failed ${company.slug}: ${message}`);
    }
  }
  if (failed) throw new Error(`${failed} tenant migration(s) failed`);
}

main().finally(() => controlPool.end());
