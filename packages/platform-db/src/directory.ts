import type { Expansion, Table } from "./schema.ts";

/** The reserved project that holds content no ordinary project owns. */
export const instanceProject = "00000000-0000-4000-8000-000000000000";

// Setup holds this lock across steps. A single operator change holds it for its transaction.
export const setupLock = 761478834;

// Global tables hold no text, so every enum is stored as its number.
export const projectKind = { standard: 1, evaluation: 2, instance: 3 } as const;
export const lifecycle = { provisioning: 1, active: 2, suspended: 3, archived: 4, provisioning_failed: 5 } as const;
export const live = 1;
export const grantKind = { owner: 1, member: 2, operator: 3 } as const;
export const auditReason = { incident: 1, history: 2 } as const;
export const auditOutcome = { intent: 1, completed: 2, failed: 3 } as const;

const upTo = (column: string, last: number) => `((${column} >= 1) AND (${column} <= ${last}))`;

const tables = {
  projects: {
    scope: "global",
    columns: { id: "uuid", kind: "smallint", lifecycle: "smallint", version: "integer" },
    key: ["id"],
    checks: [
      upTo("kind", projectKind.instance),
      upTo("lifecycle", lifecycle.provisioning_failed),
      `((kind = ${projectKind.instance}) = (id = '${instanceProject}'::uuid))`,
    ],
  },
  principals: {
    scope: "global",
    columns: { id: "digest", state: "smallint", revision: "integer" },
    key: ["id"],
    checks: [upTo("state", 2)],
  },
  project_grants: {
    scope: "global",
    columns: {
      principal_id: "digest",
      target_project_id: "uuid",
      grant_kind: "smallint",
      state: "smallint",
      revision: "integer",
    },
    key: ["principal_id", "target_project_id", "grant_kind"],
    references: { principals: ["principal_id"], projects: ["target_project_id"] },
    checks: [upTo("grant_kind", grantKind.operator), upTo("state", 2)],
  },
  connector_bindings: {
    scope: "global",
    columns: {
      connector_instance_id: "digest",
      target_project_id: "uuid",
      state: "smallint",
      revision: "integer",
    },
    key: ["connector_instance_id"],
    references: { principals: ["connector_instance_id"], projects: ["target_project_id"] },
    checks: [upTo("state", 2)],
  },
  admin_audit: {
    scope: "global",
    columns: {
      id: "uuid",
      correlation_id: "uuid",
      principal_id: "digest",
      action: "smallint",
      reason: "smallint",
      target_project_id: "uuid",
      outcome: "smallint",
      observed_at: "instant",
    },
    key: ["id"],
    references: { principals: ["principal_id"], projects: ["target_project_id"] },
    checks: ["(action = 1)", upTo("reason", auditReason.history), upTo("outcome", auditOutcome.failed)],
  },
} as const satisfies Record<string, Table>;

// Holding a row share lock needs UPDATE on one column. The counter is the one column whose change
// can only take access away.
const counters = {
  projects: "version",
  principals: "revision",
  project_grants: "revision",
  connector_bindings: "revision",
};

export const directory: Expansion = {
  tables,
  sql: [
    `insert into public.projects values ('${instanceProject}', ${projectKind.instance}, ${lifecycle.active}, 1)`,
    ...Object.entries(counters).map(
      ([table, counter]) => `grant select, update(${counter}) on public.${table} to factory_app`,
    ),
    "grant insert on public.admin_audit to factory_app",
  ],
  facts: [
    ...Object.entries(counters).flatMap(([table, counter]) => [
      ["grant", "table", "public", table, "", "factory_app", "SELECT"],
      ["grant", "column", "public", table, counter, "factory_app", "UPDATE"],
    ]),
    ["grant", "table", "public", "admin_audit", "", "factory_app", "INSERT"],
  ],
};
