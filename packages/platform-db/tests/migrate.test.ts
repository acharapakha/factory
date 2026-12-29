import { describe, expect, it } from "bun:test";
import { readiness } from "../src/index.ts";
import { migrationPlan } from "../src/migrate.ts";

describe("migrate", () => {
  // A database identifier cannot double as a connection string or redirect a service login.
  it("readiness starts closed and refuses invalid connection settings", async () => {
    const gate = readiness("factory_app");
    expect(gate.open).toBe(false);
    expect(
      await gate.selfCheck({ host: "", port: 5432, database: "factory", password: { revealText: () => "canary" } }),
    ).toBe(false);
    expect(gate.open).toBe(false);
  });

  // A machine table may not acquire a free-form content field, even through a domain.
  it("refuses unrestricted global columns before connecting", () => {
    for (const type of ["text", "jsonb", "varchar", "bytea", "payload_domain"]) {
      expect(() =>
        migrationPlan([{ tables: { events: { scope: "global", columns: { id: "uuid", value: type }, key: ["id"] } } }]),
      ).toThrow(/Invalid migration/);
    }
  });

  // Row security cannot repair a foreign key or uniqueness check that crosses projects.
  it("refuses a local key or reference without a leading project", () => {
    const columns = { project_id: "uuid", id: "uuid" };
    const items = { scope: "tenant", columns, key: ["project_id", "id"] } as const;
    expect(() => migrationPlan([{ tables: { items } }])).not.toThrow();
    for (const bad of [
      { key: ["id"] },
      { columns: { ...columns, project_id: "integer" } },
      { references: { items: ["id"] } },
    ]) {
      expect(() => migrationPlan([{ tables: { items: { ...items, ...bad } } }])).toThrow(/Invalid migration/);
    }
  });

  // An interrupted batch must never turn into permission to serve a partially copied schema.
  it("classifies only a complete ordered history as ready", () => {
    const plan = migrationPlan([]);
    const complete = plan.checksums.map((checksum, index) => ({
      sequence: index + 1,
      checksum,
      phase: 1,
      status: 1,
      reader_min: 1,
      reader_max: 1,
    }));
    expect(plan.inspect([])).toBe("expand");
    expect(plan.inspect(complete.slice(0, 1))).toBe("expand");
    expect(plan.inspect(complete)).toBe("ready");
    for (const bad of [
      { checksum: "0".repeat(64) },
      { sequence: 9 },
      { phase: 0 },
      { status: 0 },
      { reader_max: 2 },
      { reader_min: null },
    ]) {
      expect(plan.inspect([{ ...complete[0], ...bad }, ...complete.slice(1)])).toBe("stopped");
    }
    // A newer version is named only when its history goes on from this one. Any other history is not explained.
    const unknown = { ...complete[0], sequence: complete.length + 1, checksum: "f".repeat(64) };
    expect(plan.inspect([...complete, unknown])).toBe("RECOVERY_PLAN_REQUIRED");
    expect(plan.inspect([{ ...complete[0], checksum: "0".repeat(64) }, ...complete.slice(1), unknown])).toBe("stopped");
  });

  // A mistaken manifest must not approve a wider role just because its grants match the live catalog.
  it("rejects declarations that lift the service role floors", () => {
    const plan = (grant: string[]) => migrationPlan([{ tables: {}, facts: [["grant", ...grant]] }]);
    for (const grant of [
      ["table", "public", "turns", "", "factory_app", "DELETE"],
      ["table", "public", "turns", "", "factory_app", "UPDATE"],
      ["table", "public", "turns", "", "factory_proxy", "INSERT"],
      ["table", "public", "turns", "", "public", "SELECT"],
      ["function", "public", "tombstone", "", "factory_app", "EXECUTE"],
      ["function", "auth", "lookup_run_token", "bytea", "factory_ingress", "EXECUTE"],
      ["function", "public", "lookup_run_token", "bytea", "factory_app", "EXECUTE"],
      ["schema", "", "auth", "", "factory_app", "CREATE"],
      ["table", "public", "auth", "", "factory_app", "USAGE"],
      ["table", "public", "turns.project_id", "", "factory_app", "UPDATE"],
      ["schema_migrations.phase", "factory_app", "UPDATE"],
      ["table", "public", "schema_migrations", "", "factory_app", "INSERT"],
      ["column", "public", "command_receipts", "receipt", "factory_app", "UPDATE"],
      ["column", "public", "command_channels", "channel", "factory_app", "UPDATE"],
      ["column", "public", "schema_migrations", "phase", "factory_app", "UPDATE"],
      ["column", "public", "schema_migrations", "phase", "factory_app", "INSERT"],
      ["column", "public", "schema_migrations", "phase", "factory_app", "SELECT"],
      ["table", "public", "migration_progress", "", "factory_app", "SELECT"],
      ["table", "public", "migration_progress", "", "factory_app", "INSERT"],
      ["column", "public", "migration_progress", "copied", "factory_app", "UPDATE"],
      ["column", "public", "migration_progress", "copied", "factory_app", "SELECT"],
    ])
      expect(() => plan(grant), grant.join(" ")).toThrow(/Invalid migration/);
    expect(() => plan(["table", "public", "schema_migrations", "", "factory_proxy", "SELECT"])).not.toThrow();
    expect(() => plan(["column", "public", "turns", "project_id", "factory_app", "UPDATE"])).not.toThrow();
    expect(() => plan(["function", "public", "tombstone", "", "factory_remediation_svc", "EXECUTE"])).not.toThrow();
  });

  // A machine payload or unrecognized migration directive must not disappear during compilation.
  it("rejects undeclared fields in migration definitions", () => {
    const events = { scope: "global", columns: { id: "uuid" }, key: ["id"], payload: "private-canary" } as const;
    expect(() => migrationPlan([{ tables: { events } }])).toThrow(/Invalid migration/);
    const unknown = { tables: {}, contract: "drop" };
    expect(() => migrationPlan([unknown])).toThrow(/Invalid migration/);
  });

  // Both callers need the lookup. A registry edit that omits one cannot redefine readiness.
  it("requires both lookup grants even when a migration forgets one", () => {
    const grants = ["factory_app", "factory_proxy"].flatMap((role) => [
      ["grant", "schema", "", "auth", "", role, "USAGE"],
      ["grant", "function", "auth", "lookup_run_token", "bytea", role, "EXECUTE"],
    ]);
    const lookup = ["function", "auth", "lookup_run_token", "bytea", "boolean", "SELECT false"];
    expect(() => migrationPlan([{ tables: {}, facts: [lookup, ...grants] }])).not.toThrow();
    for (const wrong of [
      ["function", "public", "lookup_run_token", "bytea", "boolean", "SELECT false"],
      ["function", "auth", "lookup_run_token", "uuid", "boolean", "SELECT false"],
    ]) {
      expect(() => migrationPlan([{ tables: {}, facts: [wrong, ...grants] }])).toThrow(/Invalid migration/);
    }
    for (const missing of grants) {
      expect(() => migrationPlan([{ tables: {}, facts: [lookup, ...grants.filter((g) => g !== missing)] }])).toThrow(
        /Invalid migration/,
      );
    }
  });

  // Compatible expansions must preserve the checksums already installed by the migrator.
  it("compiles scoped keys, nullable data, indexes and column rights after the directory", () => {
    const parent = {
      scope: "installation",
      columns: {
        project_id: "uuid",
        id: "uuid",
        alias: "varchar(128)",
        active: "boolean",
        amount: "bigint",
        body: "jsonb",
      },
      key: ["project_id", "id"],
      nullable: ["alias"],
      unique: [{ columns: ["project_id", "alias"], nullsNotDistinct: true }],
      indexes: [{ columns: ["project_id", "amount"], where: { column: "active", equals: true } }],
      rights: [{ feature: "platform", select: ["amount"], update: ["amount"] }],
    } as const;
    const child = {
      scope: "installation",
      columns: { project_id: "uuid", alias: "varchar(128)" },
      key: ["project_id", "alias"],
      foreignKeys: [{ table: "parent", columns: ["project_id", "alias"], target: ["project_id", "alias"] }],
    } as const;
    const plan = migrationPlan([{ tables: { parent, child } }]);
    expect(plan.checksums.slice(0, 2)).toStrictEqual([
      "571f7100a48cd0f5511b8e31fda354fa2d4cb6555561c649af06c50e058cc066",
      "f71eb9a86a02c9f8a90b8e0f46df851edf087a917289d489585547dc905c226e",
    ]);
    expect(plan.checksums).not.toStrictEqual(
      migrationPlan([{ tables: { parent: { ...parent, nullable: [] }, child } }]).checksums,
    );
  });

  // A typo must never silently remove a tenant constraint or widen a grant.
  it("rejects unscoped indexes, invalid rights and unbounded fields", () => {
    const base = { scope: "tenant", columns: { project_id: "uuid", id: "uuid" }, key: ["project_id", "id"] } as const;
    for (const bad of [
      { nullable: ["id"] },
      { unique: [{ columns: ["id"] }] },
      { indexes: [{ columns: ["id"] }] },
      { indexes: [{ columns: base.key, where: { column: "id", equals: true } }] },
      { rights: [{ feature: "other", select: ["id"] }] },
      { rights: [{ feature: "platform", delete: ["id"] }] },
      { columns: { ...base.columns, x: "varchar(0)" } },
    ]) {
      expect(() => migrationPlan([{ tables: { thing: { ...base, ...bad } } }])).toThrow(/Invalid migration/);
    }
  });

  // A second grant must not undo the protections on the content graph.
  it("registered tables reject blanket service grants and reader writes", () => {
    for (const kind of ["table", "view"]) {
      expect(() =>
        migrationPlan([
          {
            tables: {},
            facts: [["grant", kind, "public", "ledger_entries", "", "factory_app", "SELECT"]],
          },
        ]),
      ).toThrow(/Invalid migration/);
    }
    const table = {
      owner: "pipeline",
      readers: ["session"],
      scope: "tenant",
      columns: { project_id: "uuid", id: "uuid" },
      key: ["project_id", "id"],
    } as const;
    const plan = (rights: { feature: string; select?: string[]; update?: string[] }[]) =>
      migrationPlan([{ tables: { sample: { ...table, rights } } }]);
    expect(() =>
      plan([
        { feature: "pipeline", update: ["id"] },
        { feature: "session", select: ["id"] },
      ]),
    ).not.toThrow();
    expect(() => plan([{ feature: "session", update: ["id"] }])).toThrow(/Invalid migration/);
    expect(() => plan([{ feature: "other", select: ["id"] }])).toThrow(/Invalid migration/);
  });

  // An extension has its own checksum. It cannot retroactively change the installed prefix.
  it("later steps can extend earlier tables and replace a routine by identity", () => {
    const base = migrationPlan().checksums;
    const extend = (...facts: string[][]) => migrationPlan([{ tables: {}, facts }]);
    const plan = extend(
      ["index", "outbox", "CREATE INDEX due ON public.outbox USING btree (project_id, next_try)"],
      ["grant", "column", "public", "ledger_entries", "body", "factory_app", "SELECT"],
      ["trigger", "content_nodes", "also_check", "labels_monotonic"],
      ["routine", "public", "append_content", "jsonb", "text", "begin return 'changed'; end;"],
    );
    expect(plan.checksums.slice(0, -1)).toStrictEqual(base);
    for (const fact of [
      ["index", "outbox", "CREATE INDEX due ON public.outbox USING btree (next_try)"],
      ["trigger", "content_nodes", "also_check", "append_content"],
      ["grant", "function", "public", "labels_monotonic", "", "factory_app", "EXECUTE"],
    ])
      expect(() => extend(fact)).toThrow(/Invalid migration/);
  });

  // A column grant could bypass the append routines just as a table grant would.
  it("later migrations cannot write protected columns", () => {
    const grant = (table: string, field: string, op: string) =>
      migrationPlan([{ tables: {}, facts: [["grant", "column", "public", table, field, "factory_app", op]] }]);
    for (const [table, column] of Object.entries({
      content_nodes: "labels",
      label_heads: "last_id",
      context_label_events: "labels",
      provenance_records: "record",
      entry_inputs: "input_labels",
      artifacts: "storage_ref",
      ledger_entries: "body",
    })) {
      for (const op of ["INSERT", "UPDATE"])
        expect(() => grant(table, column, op), `${op} ${table}.${column}`).toThrow(/Invalid migration/);
    }
    expect(() => grant("ledger_entries", "missing", "SELECT")).toThrow(/Invalid migration/);
  });
});
