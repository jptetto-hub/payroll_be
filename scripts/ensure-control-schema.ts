import { controlPool, ensureControlSchema } from "../src/config/control-db";

const run = async () => {
  await ensureControlSchema();
  console.log("Control database schema is current");
};

run()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await controlPool.end();
  });
