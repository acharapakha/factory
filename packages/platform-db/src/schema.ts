import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { parseDocument } from "yaml";
import { directory } from "./directory.ts";

export const services = [
  "factory_app",
  "factory_ingress",
  "factory_proxy",
  "factory_supervisor",
  "factory_remediation_svc",
] as const;
export type Service = (typeof services)[number];

export interface Table {
  readonly scope: "global" | "tenant";
  readonly columns: Readonly<Record<string, string>>;
  readonly key: readonly string[];
  readonly references?: Readonly<Record<string, readonly string[]>>;
  /** Conditions as PostgreSQL prints them, because the catalog check compares that text. */
  readonly checks?: readonly string[];
}

// Reviewed code in the migration entry. No runtime configuration supplies statements or catalog facts.
export interface Expansion {
  readonly tables: Readonly<Record<string, Table>>;
  readonly sql?: readonly string[];
  readonly facts?: readonly (readonly string[])[];
  readonly batches?: readonly { readonly project: string; readonly revision: number; readonly sql: string }[];
}

const history = {
  scope: "global",
  columns: {
    sequence: "integer",
    checksum: "digest",
    phase: "smallint",
    reader_min: "integer",
    reader_max: "integer",
    status: "smallint",
  },
  key: ["sequence"],
} as const;

const progress = {
  scope: "tenant",
  columns: {
    project_id: "uuid",
    sequence: "integer",
    batch_id: "integer",
    revision: "integer",
    copied: "integer",
    expected: "integer",
    mismatches: "integer",
  },
  key: ["project_id", "sequence", "batch_id"],
} as const;

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error("Invalid migration");
}

function closed(value: object, fields: string[]) {
  requireValid(
    Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).every((key) => fields.includes(key)),
  );
}

// A manifest describes a subset of service authority. It cannot grant membership,
// database creation, blanket updates, or permission to run arbitrary routines.
// Grant detail is the column name or function identity arguments, empty for other kinds.
function permitted([fact, kind, schema, name, detail, role, privilege, ...rest]: readonly string[]) {
  if (fact !== "grant") return fact === "schema" || fact === "function" || fact === "view";
  if (!name || detail === undefined || rest.length || !services.some((service) => role === service)) return false;
  const caller = role === "factory_app" || role === "factory_proxy";
  if (kind === "schema") {
    return schema === "" && name === "auth" && detail === "" && privilege === "USAGE" && caller;
  }
  if (kind === "function") {
    return (
      privilege === "EXECUTE" &&
      (name === "lookup_run_token" ? schema === "auth" && caller : !!schema && role === "factory_remediation_svc")
    );
  }
  if (schema !== "public" || name === "migration_progress") return false;
  if (name === "schema_migrations") return kind === "table" && detail === "" && privilege === "SELECT";
  if (role !== "factory_app" || name.includes(".")) return false;
  if (kind === "column")
    return !!detail && (privilege === "UPDATE" || privilege === "SELECT" || privilege === "INSERT");
  return (kind === "table" || kind === "view") && detail === "" && (privilege === "SELECT" || privilege === "INSERT");
}

function validateFacts(facts: readonly (readonly string[])[]) {
  requireValid(facts.every(permitted));
  for (const [kind, schema, name, args] of facts) {
    if (kind !== "function" || name !== "lookup_run_token") continue;
    requireValid(schema === "auth");
    for (const role of ["factory_app", "factory_proxy"]) {
      requireValid(facts.some((f) => isDeepStrictEqual(f, ["grant", "schema", "", schema, "", role, "USAGE"])));
      requireValid(facts.some((f) => isDeepStrictEqual(f, ["grant", "function", schema, name, args, role, "EXECUTE"])));
    }
  }
}

const registered = { schema_migrations: history, ...directory.tables };

function initial(): Expansion {
  const doc = parseDocument(readFileSync(new URL("../schema/tables.yaml", import.meta.url), "utf8"), {
    stringKeys: true,
  });
  requireValid(!doc.errors.length && !doc.warnings.length);
  const approved = Object.entries(registered).map(([name, { scope, columns, key }]) => [
    name,
    { owner: "platform", scope, columns, key },
  ]);
  requireValid(isDeepStrictEqual(doc.toJS({ maxAliasCount: 0 }), { tables: Object.fromEntries(approved) }));
  return {
    tables: { schema_migrations: history },
    sql: [
      "alter default privileges revoke execute on functions from public",
      `grant select on public.schema_migrations to ${services.join(", ")}`,
    ],
    facts: services.map((role) => ["grant", "table", "public", "schema_migrations", "", role, "SELECT"]),
  };
}

function identifier(name: string) {
  requireValid(typeof name === "string" && /^[a-z][a-z0-9_]{0,46}$/.test(name));
  return name;
}

const scope = "project_id = NULLIF(current_setting('app.project_id', true), '')::uuid";

function createTable(name: string, table: Table, known: Map<string, Table>) {
  closed(table, ["scope", "columns", "key", "references", "checks"]);
  requireValid(Array.isArray(table.key));
  const tenant = table.scope === "tenant";
  requireValid(tenant || table.scope === "global");
  requireValid(!known.has(identifier(name)) && table.key.length > 0 && new Set(table.key).size === table.key.length);
  requireValid(table.key.every((k) => Object.hasOwn(table.columns, k)));
  if (tenant) {
    requireValid(
      table.columns.project_id === "uuid" && table.key[0] === "project_id" && known.get("projects")?.scope === "global",
    );
  } else requireValid(!Object.hasOwn(table.columns, "project_id"));
  const sql: string[] = [];
  const facts: string[][] = [["table", name, table.scope]];
  const fields = Object.entries(table.columns).map(([field, type]) => {
    identifier(field);
    requireValid(["uuid", "integer", "smallint", "digest", "instant"].includes(type));
    const physical = { digest: "bytea", instant: "timestamp(3) with time zone" }[type] ?? type;
    facts.push(["column", name, field, physical]);
    if (type === "digest") facts.push(["check", name, `(octet_length(${field}) = 32)`]);
    return `${field} ${physical} NOT NULL${type === "digest" ? ` CHECK (octet_length(${field}) = 32)` : ""}`;
  });
  const primary = table.key.join(", ");
  fields.push(`PRIMARY KEY (${primary})`);
  facts.push(
    ["primary", name, primary],
    ["index", name, `CREATE UNIQUE INDEX ${name}_pkey ON public.${name} USING btree (${primary})`],
  );
  const reference = (parent: string, fieldsHere: readonly string[]) => {
    const target = known.get(identifier(parent));
    requireValid(
      target &&
        fieldsHere.length === target.key.length &&
        fieldsHere.every((field, i) => {
          const other = target.key[i];
          return (
            other !== undefined && Object.hasOwn(table.columns, field) && table.columns[field] === target.columns[other]
          );
        }),
    );
    const keys = fieldsHere.join(", ");
    const parentKeys = target.key.join(", ");
    fields.push(`FOREIGN KEY (${keys}) REFERENCES public.${parent} (${parentKeys})`);
    facts.push(["foreign", name, keys, parent, parentKeys]);
  };
  if (tenant) reference("projects", ["project_id"]);
  for (const [parent, keys] of Object.entries(table.references ?? {})) {
    requireValid(known.get(parent)?.scope === table.scope && (!tenant || keys[0] === "project_id"));
    reference(parent, keys);
  }
  for (const check of table.checks ?? []) {
    fields.push(`CHECK ${check}`);
    facts.push(["check", name, check]);
  }
  sql.push(`CREATE TABLE public.${name} (${fields.join(", ")})`);
  if (tenant) {
    sql.push(
      `ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY`,
      `ALTER TABLE public.${name} FORCE ROW LEVEL SECURITY`,
      `CREATE POLICY project_scope ON public.${name} USING (${scope}) WITH CHECK (${scope})`,
    );
    facts.push(["policy", name]);
  }
  known.set(name, table);
  return { sql, facts };
}

export function compile(additions: readonly Expansion[]) {
  const known = new Map<string, Table>();
  return [initial(), directory, ...additions].map((step) => {
    closed(step, ["tables", "batches", "sql", "facts"]);
    validateFacts(step.facts ?? []);
    const batches = structuredClone(step.batches ?? []);
    for (const batch of batches) {
      closed(batch, ["project", "revision", "sql"]);
      requireValid(
        /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(batch.project) &&
          Number.isSafeInteger(batch.revision) &&
          batch.revision >= 0,
      );
    }
    const tables = Object.entries(step.tables);
    if (batches.length && !known.has("migration_progress")) tables.push(["migration_progress", progress]);
    const created = tables.map(([name, table]) => createTable(name, table, known));
    const sql = [...created.flatMap((c) => c.sql), ...(step.sql ?? [])];
    const facts = [...created.flatMap((c) => c.facts), ...structuredClone(step.facts ?? [])];
    const checksum = createHash("sha256")
      .update(JSON.stringify([sql, facts, batches]))
      .digest("hex");
    return { sql, facts, batches, checksum };
  });
}
export type Steps = ReturnType<typeof compile>;
