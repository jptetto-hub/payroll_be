import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const collectionPath = path.join(
  backendRoot,
  "postman",
  "payroll-attendance.postman_collection.json",
);
const appPath = path.join(backendRoot, "src", "app.ts");
const collection = JSON.parse(fs.readFileSync(collectionPath, "utf8"));

const authHeader = {
  key: "Authorization",
  value: "Bearer {{token}}",
  type: "text",
};
const jsonHeader = {
  key: "Content-Type",
  value: "application/json",
  type: "text",
};

function request(name, method, url, body, description = "") {
  return {
    name,
    request: {
      method,
      header: [
        authHeader,
        ...(body === undefined ? [] : [jsonHeader]),
      ],
      url: `{{baseUrl}}${url}`,
      description,
      ...(body === undefined
        ? {}
        : {
            body: {
              mode: "raw",
              raw: JSON.stringify(body, null, 2),
              options: { raw: { language: "json" } },
            },
          }),
    },
    response: [],
  };
}

const latestChanges = {
  name: "16 Latest Platform Changes",
  description:
    "Curated requests for profile editing, organization hierarchy, date preferences, scheduler scope, retention, and Cloudflare R2 backup operations.",
  item: [
    request("Update My Profile", "PATCH", "/api/auth/me", {
      name: "Employee Name",
      phone: "9876543210",
      email: "employee@example.com",
      address: "Coimbatore",
      profileImage: "https://example.com/profile.jpg",
    }),
    request(
      "Get Date Selection Mode",
      "GET",
      "/api/settings/date-selection-mode",
    ),
    request("Update Enterprise Settings", "PATCH", "/api/settings", {
      dateSelectionMode: "DEFAULT",
      auditLogRetentionDays: 15,
      schedulerRetentionDays: 15,
      retentionAutoCleanupEnabled: true,
      backupAutoEnabled: true,
      remoteBackupDeleteEnabled: false,
      dailyBackupRetention: 10,
      weeklyBackupRetention: 6,
      monthlyBackupRetention: 4,
    }),
    request(
      "List Departments",
      "GET",
      "/api/organization/departments?includeInactive=true",
    ),
    request("Create Department", "POST", "/api/organization/departments", {
      name: "Production",
      description: "Manufacturing and shop-floor operations",
    }),
    request(
      "Update Department",
      "PATCH",
      "/api/organization/departments/{{departmentId}}",
      {
        name: "Production",
        description: "Updated department description",
        isActive: true,
      },
    ),
    request(
      "Deactivate Department",
      "DELETE",
      "/api/organization/departments/{{departmentId}}",
    ),
    request(
      "List Designations by Department",
      "GET",
      "/api/organization/designations?departmentId={{departmentId}}&includeInactive=true",
    ),
    request("Create Designation", "POST", "/api/organization/designations", {
      departmentId: "{{departmentId}}",
      parentDesignationId: null,
      name: "Machine Operator",
      description: "Operates assigned production machinery",
    }),
    request(
      "Update Designation",
      "PATCH",
      "/api/organization/designations/{{designationId}}",
      {
        departmentId: "{{departmentId}}",
        parentDesignationId: null,
        name: "Senior Machine Operator",
        isActive: true,
      },
    ),
    request(
      "Deactivate Designation",
      "DELETE",
      "/api/organization/designations/{{designationId}}",
    ),
    request("Run Manual Payroll Scheduler", "POST", "/api/scheduler/run-payroll", {
      payrollType: "BOTH",
    }),
    request("List Cloud Backups", "GET", "/api/maintenance/backups"),
    request("Create Missing Daily Backup", "POST", "/api/maintenance/backups", {
      backupType: "daily",
    }),
    request("Create Missing Full Backup", "POST", "/api/maintenance/backups", {
      backupType: "full",
    }),
    request(
      "Get Backup Operation",
      "GET",
      "/api/maintenance/backups/operations/{{backupOperationId}}",
    ),
    request(
      "Restore Backup",
      "POST",
      "/api/maintenance/backups/restore",
      {
        objectKey: "{{backupObjectKey}}",
        confirmation: "RESTORE_DATABASE",
      },
    ),
    request(
      "Delete Remote Backup",
      "DELETE",
      "/api/maintenance/backups/object",
      {
        objectKey: "{{backupObjectKey}}",
        confirmation: "DELETE_BACKUP",
      },
    ),
    request(
      "Preview Backup Retention Cleanup",
      "POST",
      "/api/maintenance/backups/cleanup",
      { dryRun: true },
    ),
    request(
      "Run Configured Audit and Scheduler Cleanup",
      "POST",
      "/api/maintenance/cleanup",
      {},
    ),
  ],
};

function routeMounts() {
  const appSource = fs.readFileSync(appPath, "utf8");
  const imports = [];
  const importPattern =
    /import\s+(\w+Routes)\s+from\s+"\.\/modules\/([^"]+\.routes)";/g;
  for (const match of appSource.matchAll(importPattern)) {
    imports.push({ variable: match[1], relativePath: match[2] });
  }

  const useBlocks = [...appSource.matchAll(/app\.use\(([\s\S]*?)\);/g)].map(
    (match) => match[1],
  );

  return imports.flatMap((entry) => {
    const block = useBlocks.find((candidate) =>
      new RegExp(`\\b${entry.variable}\\b`).test(candidate),
    );
    const base = block?.match(/["'](\/api\/[^"']+)["']/)?.[1];
    return base ? [{ ...entry, base }] : [];
  });
}

function normalizePostmanPath(value) {
  return value
    .replace(/:([A-Za-z][A-Za-z0-9_]*)/g, "{{$1}}")
    .replace(/\/+/g, "/");
}

function sourceRoutes(relativePath) {
  const source = fs.readFileSync(
    path.join(backendRoot, "src", "modules", `${relativePath}.ts`),
    "utf8",
  );
  const routes = [];

  for (const match of source.matchAll(
    /router\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/g,
  )) {
    routes.push({ method: match[1].toUpperCase(), path: match[2] });
  }

  for (const match of source.matchAll(
    /router\.route\(\s*["']([^"']+)["']\s*\)([\s\S]*?);/g,
  )) {
    for (const method of match[2].matchAll(
      /\.(get|post|put|patch|delete)\s*\(/g,
    )) {
      routes.push({ method: method[1].toUpperCase(), path: match[1] });
    }
  }

  return routes.filter(
    (route, index) =>
      routes.findIndex(
        (candidate) =>
          candidate.method === route.method && candidate.path === route.path,
      ) === index,
  );
}

const generatedGroups = routeMounts()
  .map((mount) => {
    const moduleName = mount.relativePath.split("/")[0];
    const routes = sourceRoutes(mount.relativePath)
      .map((route) => ({
        ...route,
        url: normalizePostmanPath(
          `${mount.base}${route.path === "/" ? "" : route.path}`,
        ),
      }))
      .sort((left, right) =>
        `${left.url}-${left.method}`.localeCompare(
          `${right.url}-${right.method}`,
        ),
      );

    return {
      name: `${moduleName} (${routes.length})`,
      item: routes.map((route) =>
        request(
          `${route.method} ${route.url}`,
          route.method,
          route.url,
          ["POST", "PUT", "PATCH", "DELETE"].includes(route.method)
            ? {}
            : undefined,
          "Generated from the current Express route source. Use the curated folders for populated example bodies.",
        ),
      ),
    };
  })
  .sort((left, right) => left.name.localeCompare(right.name));

const directHealthRoutes = [
  request("GET /health", "GET", "/health"),
  request("GET /api/health/db", "GET", "/api/health/db"),
  request("GET /api/health/redis", "GET", "/api/health/redis"),
];
const completeIndex = {
  name: "17 Complete API Route Index",
  description:
    "Generated from every mounted Express router so all current GET, POST, PUT, PATCH, and DELETE endpoints remain discoverable.",
  item: [
    { name: `health (${directHealthRoutes.length})`, item: directHealthRoutes },
    ...generatedGroups,
  ],
};

collection.info.description =
  "Complete backend Postman collection for payroll-attendance-app. Refreshed from current route source on 2026-07-24.";
collection.item = collection.item.filter(
  (folder) =>
    folder.name !== latestChanges.name && folder.name !== completeIndex.name,
);
collection.item.push(latestChanges, completeIndex);

const requiredVariables = {
  departmentId: "",
  designationId: "",
  backupOperationId: "",
  backupObjectKey: "",
  id: "",
};
const variables = new Map(
  (collection.variable ?? []).map((variable) => [variable.key, variable]),
);
for (const [key, value] of Object.entries(requiredVariables)) {
  if (!variables.has(key)) {
    variables.set(key, { key, value });
  }
}
collection.variable = [...variables.values()];

fs.writeFileSync(
  collectionPath,
  `${JSON.stringify(collection, null, 2)}\n`,
  "utf8",
);

const indexedRequests = generatedGroups.reduce(
  (total, group) => total + group.item.length,
  directHealthRoutes.length,
);
console.log(
  `Updated Postman collection with ${latestChanges.item.length} curated requests and ${indexedRequests} indexed routes.`,
);
