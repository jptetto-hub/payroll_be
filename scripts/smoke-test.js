/* eslint-disable no-console */

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:5003";

async function request(path) {
  const response = await fetch(`${BASE_URL}${path}`);
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
}

async function main() {
  const routes = ["/health", "/api/health", "/api/health/db", "/api/health/redis"];
  let failed = false;
  for (const route of routes) {
    const response = await request(route);
    const pass = response.status === 200;
    console.log(`${pass ? "PASS" : "FAIL"} GET ${route} - ${response.status}`);
    failed ||= !pass;
  }

  const protectedResponse = await request("/api/auth/me");
  const protectedPass = [401, 403].includes(protectedResponse.status);
  console.log(`${protectedPass ? "PASS" : "FAIL"} protected route rejects anonymous access - ${protectedResponse.status}`);
  failed ||= !protectedPass;
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
