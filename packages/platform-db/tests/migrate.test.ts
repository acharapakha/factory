import assert from "node:assert/strict";
import { test } from "node:test";
import { readiness } from "../src/index.ts";
import { migrationPlan } from "../src/migrate.ts";

// A database identifier cannot double as a connection string or redirect a service login.
test("readiness starts closed and refuses invalid connection settings", async () => {
  const gate = readiness("factory_app");
  assert.equal(gate.open, false);
  assert.equal(
    await gate.selfCheck({ host: "", port: 5432, database: "factory", password: { revealText: () => "canary" } }),
    false,
  );
  assert.equal(gate.open, false);
});

// A machine table may not acquire a free-form content field, even through a domain.
test("refuses unrestricted global columns before connecting", () => {
  for (const type of ["text", "jsonb", "varchar", "bytea", "payload_domain"]) {
    assert.throws(
      () =>
        migrationPlan([{ tables: { events: { scope: "global", columns: { id: "uuid", value: type }, key: ["id"] } } }]),
      /Invalid migration/,
    );
  }
});

// Row security cannot repair a foreign key or uniqueness check that crosses projects.
test("refuses a local key or reference without a leading project", () => {
  const columns = { project_id: "uuid", id: "uuid" };
  const items = { scope: "tenant", columns, key: ["project_id", "id"] } as const;
  assert.doesNotThrow(() => migrationPlan([{ tables: { items } }]));
  for (const bad of [
    { key: ["id"] },
    { columns: { ...columns, project_id: "integer" } },
    { references: { items: ["id"] } },
  ]) {
    assert.throws(() => migrationPlan([{ tables: { items: { ...items, ...bad } } }]), /Invalid migration/);
  }
});

// An interrupted batch must never turn into permission to serve a partially copied schema.
test("classifies only a complete ordered history as ready", () => {
  const plan = migrationPlan([]);
  const complete = plan.checksums.map((checksum, index) => ({
    sequence: index + 1,
    checksum,
    phase: 1,
    status: 1,
    reader_min: 1,
    reader_max: 1,
  }));
  assert.equal(plan.inspect([]), "expand");
  assert.equal(plan.inspect(complete.slice(0, 1)), "expand");
  assert.equal(plan.inspect(complete), "ready");
  for (const bad of [
    { checksum: "0".repeat(64) },
    { sequence: 9 },
    { phase: 0 },
    { status: 0 },
    { reader_max: 2 },
    { reader_min: null },
  ]) {
    assert.equal(plan.inspect([{ ...complete[0], ...bad }, ...complete.slice(1)]), "stopped");
  }
  assert.equal(plan.inspect([...complete, ...complete.slice(0, 1)]), "RECOVERY_PLAN_REQUIRED");
});

// A mistaken manifest must not approve a wider role just because its grants match the live catalog.
test("rejects declarations that lift the service role floors", () => {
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
    ["column", "public", "schema_migrations", "phase", "factory_app", "UPDATE"],
    ["column", "public", "schema_migrations", "phase", "factory_app", "INSERT"],
    ["column", "public", "schema_migrations", "phase", "factory_app", "SELECT"],
    ["table", "public", "migration_progress", "", "factory_app", "SELECT"],
    ["table", "public", "migration_progress", "", "factory_app", "INSERT"],
    ["column", "public", "migration_progress", "copied", "factory_app", "UPDATE"],
    ["column", "public", "migration_progress", "copied", "factory_app", "SELECT"],
  ])
    assert.throws(() => plan(grant), /Invalid migration/, grant.join(" "));
  assert.doesNotThrow(() => plan(["table", "public", "schema_migrations", "", "factory_proxy", "SELECT"]));
  assert.doesNotThrow(() => plan(["column", "public", "turns", "project_id", "factory_app", "UPDATE"]));
  assert.doesNotThrow(() => plan(["function", "public", "tombstone", "", "factory_remediation_svc", "EXECUTE"]));
});

// A machine payload or unrecognized migration directive must not disappear during compilation.
test("rejects undeclared fields in migration definitions", () => {
  const events = { scope: "global", columns: { id: "uuid" }, key: ["id"], payload: "private-canary" } as const;
  assert.throws(() => migrationPlan([{ tables: { events } }]), /Invalid migration/);
  const unknown = { tables: {}, contract: "drop" };
  assert.throws(() => migrationPlan([unknown]), /Invalid migration/);
});

// Both callers need the lookup. A registry edit that omits one cannot redefine readiness.
test("requires both lookup grants even when a migration forgets one", () => {
  const grants = ["factory_app", "factory_proxy"].flatMap((role) => [
    ["grant", "schema", "", "auth", "", role, "USAGE"],
    ["grant", "function", "auth", "lookup_run_token", "bytea", role, "EXECUTE"],
  ]);
  const lookup = ["function", "auth", "lookup_run_token", "bytea", "boolean", "SELECT false"];
  assert.doesNotThrow(() => migrationPlan([{ tables: {}, facts: [lookup, ...grants] }]));
  for (const wrong of [
    ["function", "public", "lookup_run_token", "bytea", "boolean", "SELECT false"],
    ["function", "auth", "lookup_run_token", "uuid", "boolean", "SELECT false"],
  ]) {
    assert.throws(() => migrationPlan([{ tables: {}, facts: [wrong, ...grants] }]), /Invalid migration/);
  }
  for (const missing of grants) {
    assert.throws(
      () => migrationPlan([{ tables: {}, facts: [lookup, ...grants.filter((g) => g !== missing)] }]),
      /Invalid migration/,
    );
  }
});
