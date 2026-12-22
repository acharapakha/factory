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
  const projects = { scope: "global", columns: { id: "uuid" }, key: ["id"] } as const;
  const items = { scope: "tenant", columns, key: ["project_id", "id"] } as const;
  assert.doesNotThrow(() => migrationPlan([{ tables: { projects, items } }]));
  for (const bad of [
    { key: ["id"] },
    { columns: { ...columns, project_id: "integer" } },
    { references: { items: ["id"] } },
  ]) {
    assert.throws(() => migrationPlan([{ tables: { projects, items: { ...items, ...bad } } }]), /Invalid migration/);
  }
});

// An interrupted batch must never turn into permission to serve a partially copied schema.
test("classifies only a complete ordered history as ready", () => {
  const plan = migrationPlan([]);
  const record = { sequence: 1, checksum: plan.checksums[0], phase: 1, status: 1, reader_min: 1, reader_max: 1 };
  assert.equal(plan.inspect([]), "expand");
  assert.equal(plan.inspect([record]), "ready");
  for (const bad of [
    { checksum: "0".repeat(64) },
    { sequence: 2 },
    { phase: 0 },
    { status: 0 },
    { reader_max: 2 },
    { reader_min: null },
  ]) {
    assert.equal(plan.inspect([{ ...record, ...bad }]), "stopped");
  }
  assert.equal(plan.inspect([record, record]), "RECOVERY_PLAN_REQUIRED");
});

// A mistaken manifest must not approve a wider role just because its grants match the live catalog.
test("rejects declarations that lift the service role floors", () => {
  for (const grant of [
    ["turns", "factory_app", "DELETE"],
    ["turns", "factory_app", "UPDATE"],
    ["turns", "factory_proxy", "INSERT"],
    ["turns", "public", "SELECT"],
    ["tombstone", "factory_app", "EXECUTE"],
    ["lookup_run_token", "factory_ingress", "EXECUTE"],
    ["auth", "factory_app", "CREATE"],
  ])
    assert.throws(() => migrationPlan([{ tables: {}, facts: [["grant", ...grant]] }]), /Invalid migration/);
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
    ["grant", "auth", role, "USAGE"],
    ["grant", "lookup_run_token", role, "EXECUTE"],
  ]);
  const lookup = ["function", "auth", "lookup_run_token", "bytea", "boolean", "SELECT false"];
  assert.doesNotThrow(() => migrationPlan([{ tables: {}, facts: [lookup, ...grants] }]));
  for (const missing of grants) {
    assert.throws(
      () => migrationPlan([{ tables: {}, facts: [lookup, ...grants.filter((g) => g !== missing)] }]),
      /Invalid migration/,
    );
  }
});
