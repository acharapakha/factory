import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { parseDocument } from "yaml";
import { directory, instanceProject } from "./directory.ts";
import { migrations } from "./migrations/index.ts";

export const services = [
  "factory_app",
  "factory_ingress",
  "factory_proxy",
  "factory_supervisor",
  "factory_remediation_svc",
] as const;
export type Service = (typeof services)[number];

export interface Table {
  readonly scope: "global" | "tenant" | "installation";
  readonly owner?: string;
  readonly readers?: readonly string[];
  readonly nullable?: readonly string[];
  readonly unique?: readonly { columns: readonly string[]; nullsNotDistinct?: boolean }[];
  readonly indexes?: readonly {
    columns: readonly string[];
    unique?: boolean;
    where?: { column: string; equals: number | boolean };
  }[];
  readonly foreignKeys?: readonly { table: string; columns: readonly string[]; target: readonly string[] }[];
  readonly rights?: readonly {
    feature: string;
    select?: readonly string[];
    insert?: readonly string[];
    update?: readonly string[];
  }[];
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
    value &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).every((key) => fields.includes(key)),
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
  if ((name === "command_receipts" || name === "command_channels") && privilege === "UPDATE") return false;
  if (kind === "column")
    return !!detail && (privilege === "UPDATE" || privilege === "SELECT" || privilege === "INSERT");
  return (kind === "table" || kind === "view") && detail === "" && (privilege === "SELECT" || privilege === "INSERT");
}

function validateFacts(step: Expansion, known: Map<string, Table>, routines: Map<string, string>) {
  const facts = step.facts ?? [];
  const identity = (name: string, args: string) => JSON.stringify([name, args]);
  for (const [kind, schema, name, args, result] of facts) {
    if (kind !== "routine") continue;
    requireValid(schema === "public" && name && identifier(name) && args !== undefined && result);
    routines.set(identity(name, args), result);
  }
  for (const fact of facts) {
    const [kind, subject, schema, name, args, role, op] = fact;
    if (kind === "grant" && name && migrations.some((m) => Object.hasOwn(m.tables, name))) {
      requireValid(subject !== "table" && subject !== "view");
      if (subject === "column") {
        const table = known.get(name);
        requireValid(table && args && Object.hasOwn(table.columns, args));
        requireValid(op === "SELECT" || table.rights?.some((right) => right.insert || right.update));
      }
    }
    if (kind === "replace_check") {
      const table = subject ? known.get(subject) : undefined;
      const checks = table?.checks;
      requireValid(fact.length === 4 && subject && table && checks && schema && name && checks.includes(schema));
      // A later step may replace the same check again, starting from this one.
      known.set(subject, { ...table, checks: checks.map((check) => (check === schema ? name : check)) });
      continue;
    }
    if (kind === "index") {
      const index = /^CREATE INDEX [a-z][a-z0-9_]* ON public\.([a-z][a-z0-9_]*) USING btree \(project_id[,)]/.exec(
        schema ?? "",
      );
      requireValid(fact.length === 3 && subject && known.has(subject) && index?.[1] === subject);
      continue;
    }
    if (kind === "routine") {
      requireValid(fact.length === 6);
      continue;
    }
    if (kind === "trigger") {
      requireValid(
        fact.length === 4 &&
          subject &&
          known.has(subject) &&
          schema &&
          identifier(schema) &&
          name &&
          routines.get(identity(name, "")) === "trigger",
      );
      continue;
    }
    if (
      kind === "grant" &&
      subject === "function" &&
      schema === "public" &&
      role === "factory_app" &&
      op === "EXECUTE" &&
      fact.length === 7 &&
      name &&
      args !== undefined &&
      routines.has(identity(name, args)) &&
      routines.get(identity(name, args)) !== "trigger"
    )
      continue;
    requireValid(permitted(fact));
  }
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
  const approved: [string, object][] = Object.entries(registered).map(([name, { scope, columns, key }]) => [
    name,
    { owner: "platform", scope, columns, key },
  ]);
  for (const step of migrations)
    for (const [name, table] of Object.entries(step.tables)) {
      approved.push([
        name,
        { owner: table.owner ?? "platform", scope: table.scope, ...(table.readers ? { readers: table.readers } : {}) },
      ]);
    }
  const co_writes = {
    activity: "session.commitTurn",
    owner: "messaging",
    tables: ["deliveries", "messages", "staged_messages", "asks", "spawn_intents"],
  };
  // Spawns are still reserved in the checkpoint exception.
  approved.push(["spawn_intents", { owner: "messaging", scope: "tenant" }]);
  requireValid(isDeepStrictEqual(doc.toJS({ maxAliasCount: 0 }), { tables: Object.fromEntries(approved), co_writes }));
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
  closed(table, [
    "scope",
    "owner",
    "readers",
    "columns",
    "key",
    "references",
    "checks",
    "nullable",
    "unique",
    "indexes",
    "foreignKeys",
    "rights",
  ]);
  for (const list of [
    table.key,
    table.readers,
    table.nullable,
    table.unique,
    table.indexes,
    table.foreignKeys,
    table.rights,
    table.checks,
  ]) {
    requireValid(list === undefined || Array.isArray(list));
  }
  requireValid(Array.isArray(table.key));
  // Only the two bounded identifiers in the exact routing FK can cross the scope boundary.
  const routing = name === "run_tokens" && table.scope === "global";
  if (routing)
    requireValid(
      !table.rights?.length && table.foreignKeys?.length === 1 && table.foreignKeys[0]?.table === "attempts",
    );
  const tenant = table.scope === "tenant" || table.scope === "installation";
  requireValid(tenant || table.scope === "global");
  requireValid(!known.has(identifier(name)) && table.key.length > 0 && new Set(table.key).size === table.key.length);
  requireValid(table.key.every((k) => Object.hasOwn(table.columns, k)));
  if (tenant) {
    requireValid(
      table.columns.project_id === "uuid" && table.key[0] === "project_id" && known.get("projects")?.scope === "global",
    );
  } else requireValid(!Object.hasOwn(table.columns, "project_id"));
  const sql: string[] = [];
  const facts: string[][] = [["table", name, tenant ? "tenant" : "global"]];
  const columns = (list: readonly string[], scoped = true) => {
    requireValid(
      Array.isArray(list) &&
        list.length &&
        new Set(list).size === list.length &&
        list.every((k) => Object.hasOwn(table.columns, identifier(k))),
    );
    requireValid(!scoped || !tenant || list[0] === "project_id");
    return list.join(", ");
  };
  if (table.nullable?.length) {
    columns(table.nullable, false);
    requireValid(table.nullable.every((k) => !table.key.includes(k)));
  }
  const fields = Object.entries(table.columns).map(([field, type]) => {
    identifier(field);
    const text = typeof type === "string" && /^varchar\([1-9][0-9]{0,3}\)$/.test(type);
    requireValid(
      ["uuid", "integer", "smallint", "digest", "instant", "bigint", "boolean"].includes(type) ||
        (tenant && (text || type === "jsonb")) ||
        (routing && (field === "run_id" || field === "attempt_id") && type === "varchar(128)"),
    );
    const physical = text
      ? `${type.replace("varchar", "character varying")} COLLATE "C"`
      : ({ digest: "bytea", instant: "timestamp(3) with time zone" }[type] ?? type);
    const nullable = table.nullable?.includes(field);
    facts.push(["column", name, field, physical + (nullable ? " NULL" : "")]);
    let guard = "";
    if (type === "digest") guard = `(octet_length(${field}) = 32)`;
    if (type === "bigint")
      guard = `((${field} >= '-9007199254740991'::bigint) AND (${field} <= '9007199254740991'::bigint))`;
    if (guard) facts.push(["check", name, guard]);
    return `${field} ${physical}${nullable ? "" : " NOT NULL"}${guard ? ` CHECK ${guard}` : ""}`;
  });
  const primary = columns(table.key);
  fields.push(`PRIMARY KEY (${primary})`);
  facts.push(
    ["primary", name, primary],
    ["index", name, `CREATE UNIQUE INDEX ${name}_pkey ON public.${name} USING btree (${primary})`],
  );
  for (const [i, key] of (table.unique ?? []).entries()) {
    closed(key, ["columns", "nullsNotDistinct"]);
    requireValid(key.nullsNotDistinct === undefined || typeof key.nullsNotDistinct === "boolean");
    const keys = columns(key.columns);
    const index = `${name}_u${i}`;
    const nulls = key.nullsNotDistinct ? " NULLS NOT DISTINCT" : "";
    fields.push(`CONSTRAINT ${index} UNIQUE${nulls} (${keys})`);
    facts.push(
      ["unique", name, keys],
      ["index", name, `CREATE UNIQUE INDEX ${index} ON public.${name} USING btree (${keys})${nulls}`],
    );
  }
  const reference = (parent: string, fieldsHere: readonly string[], targetKey = known.get(parent)?.key) => {
    const target = known.get(identifier(parent));
    requireValid(
      target &&
        targetKey &&
        [target.key, ...(target.unique ?? []).map((u) => u.columns)].some((k) => isDeepStrictEqual(k, targetKey)) &&
        fieldsHere.length === targetKey.length &&
        fieldsHere.every((field, i) => {
          const other = targetKey[i];
          return (
            other !== undefined && Object.hasOwn(table.columns, field) && table.columns[field] === target.columns[other]
          );
        }),
    );
    const keys = columns(fieldsHere);
    const parentKeys = targetKey.join(", ");
    fields.push(`FOREIGN KEY (${keys}) REFERENCES public.${parent} (${parentKeys})`);
    facts.push(["foreign", name, keys, parent, parentKeys]);
  };
  if (tenant) reference("projects", ["project_id"]);
  for (const [parent, keys] of Object.entries(table.references ?? {})) {
    requireValid(known.get(parent)?.scope === table.scope && (!tenant || keys[0] === "project_id"));
    reference(parent, keys);
  }
  for (const fk of table.foreignKeys ?? []) {
    closed(fk, ["table", "columns", "target"]);
    const binding =
      routing &&
      fk.table === "attempts" &&
      isDeepStrictEqual(fk.columns, ["bound_project_id", "run_id", "generation", "attempt_id"]) &&
      isDeepStrictEqual(fk.target, ["project_id", "run_id", "generation", "attempt_id"]);
    requireValid((binding || known.get(fk.table)?.scope === table.scope) && Array.isArray(fk.target));
    reference(fk.table, fk.columns, fk.target);
  }
  const checks = [...(table.checks ?? [])];
  if (table.scope === "installation") checks.push(`(project_id = '${instanceProject}'::uuid)`);
  for (const check of checks) {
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
  for (const [i, index] of (table.indexes ?? []).entries()) {
    closed(index, ["columns", "where", "unique"]);
    requireValid(index.unique === undefined || typeof index.unique === "boolean");
    const keys = columns(index.columns);
    const where = index.where;
    let predicate = "";
    if (where !== undefined) {
      closed(where, ["column", "equals"]);
      const field = identifier(where.column);
      const type = table.columns[field];
      const value = where.equals;
      requireValid(
        typeof value === "boolean"
          ? type === "boolean"
          : Number.isSafeInteger(value) && (type === "integer" || type === "smallint"),
      );
      predicate = ` WHERE (${field} = ${value})`;
    }
    const ddl = `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${name}_i${i} ON public.${name} USING btree (${keys})${predicate}`;
    sql.push(ddl);
    facts.push(["index", name, ddl]);
  }
  const owner = table.owner ?? "platform";
  for (const feature of [owner, ...(table.readers ?? [])])
    requireValid(typeof feature === "string" && /^[a-z][a-z0-9-]*$/.test(feature));
  const granted = new Set<string>();
  for (const right of table.rights ?? []) {
    closed(right, ["feature", "select", "insert", "update"]);
    requireValid(right.select || right.insert || right.update);
    requireValid(right.feature === owner || table.readers?.includes(right.feature));
    for (const op of ["select", "insert", "update"] as const) {
      const list = right[op];
      if (list === undefined) continue;
      requireValid(op === "select" || right.feature === owner);
      columns(list, false);
      const fresh = list.filter((field) => !granted.has(`${op}.${field}`));
      if (!fresh.length) continue;
      for (const field of fresh) granted.add(`${op}.${field}`);
      const fields = fresh.join(", ");
      sql.push(`GRANT ${op} (${fields}) ON public.${name} TO factory_app`);
      for (const field of fresh)
        facts.push(["grant", "column", "public", name, field, "factory_app", op.toUpperCase()]);
    }
  }
  known.set(name, table);
  return { sql, facts };
}

export function compile(additions: readonly Expansion[] = []) {
  const known = new Map<string, Table>();
  const routines = new Map<string, string>();
  return [initial(), directory, ...migrations, ...additions].map((step) => {
    closed(step, ["tables", "batches", "sql", "facts"]);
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
    validateFacts(step, known, routines);
    const sql = [...created.flatMap((c) => c.sql), ...(step.sql ?? [])];
    const facts = [...created.flatMap((c) => c.facts), ...structuredClone(step.facts ?? [])];
    const checksum = createHash("sha256")
      .update(JSON.stringify([sql, facts, batches]))
      .digest("hex");
    return { sql, facts, batches, checksum };
  });
}
export type Steps = ReturnType<typeof compile>;
