// Exercise C2 on the same workspace the fixture runner starts from.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { FIXTURES_DIR, REGISTRY, runGate } from "../src/index.ts";

function tree(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "boundaries-c2-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(FIXTURES_DIR, "clean"), root, { recursive: true });
  return root;
}

function edit(root: string, file: string, before: string, after: string): void {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(before), before);
  writeFileSync(path, text.replace(before, after));
}

function generate(root: string): void {
  execFileSync(process.execPath, [join(import.meta.dirname, "../src/cli.ts"), "generate", "--root", root]);
}

async function refused(root: string, rule = "tables-drift"): Promise<void> {
  const [outcome] = (await runGate(root, ["C2"])).outcomes;
  assert.equal(outcome?.kind, "failed", JSON.stringify(outcome));
  assert.deepEqual([...new Set(outcome.findings.map((f) => f.rule))], [rule]);
}

// Why: an ignored typo, duplicate or unresolvable grant could silently change the effective rights.
for (const [why, row] of [
  ["unknown field", "scope: tenant, owner: platform, reader: [session]"],
  ["unknown owner", "scope: tenant, owner: missing"],
  ["unknown reader", "scope: global, owner: platform, readers: [missing]"],
  ["unknown append caller", "scope: tenant, owner: platform, appends: { appendAudit: [missing] }"],
  ["invalid scope", "scope: system, owner: platform"],
  ["duplicate table", "scope: tenant, owner: platform }\n  audit: { scope: global, owner: platform"],
] as const) {
  test(`C2 rejects a registry error (${why})`, async (t) => {
    const root = tree(t);
    edit(root, REGISTRY, "tables:", `tables:\n  audit: { ${row} }`);
    await refused(root);
  });
}

// Why: registration alone does not let a feature select another owner's rows or call its append.
for (const right of ["reads: [runs]", "appends: [outbox]"]) {
  test(`C2 rejects an unauthorized ${right}`, async (t) => {
    const root = tree(t);
    edit(root, "packages/features/messaging/CHARTER.md", "tables:", `tables:\n  ${right}`);
    await refused(root);
  });
}

// Why: even matching edits to both declarations must not turn a second activity into the checkpoint.
test("C2 refuses to move the checkpoint to a different activity", async (t) => {
  const root = tree(t);
  for (const file of [REGISTRY, "packages/features/session/CHARTER.md"])
    edit(root, file, "session.commitTurn", "session.cancelTurn");
  generate(root);
  await refused(root, "cowrite-table-drift");
});

function bindings(root: string): void {
  const create = (...args: string[]): void => {
    execFileSync(process.execPath, [
      join(import.meta.dirname, "../src/cli.ts"),
      "new",
      ...args,
      "--purpose",
      "A fixture unit.",
      "--root",
      root,
    ]);
  };
  create("ports", "ports", "--entry", "lease-store", "--entry", "comms");
  create("connector", "lease-postgres");
  create("connector", "comms-cli");
  edit(root, "packages/connectors/lease-postgres/CHARTER.md", "external: []", "implements_port: lease-store");
  edit(root, "packages/connectors/comms-cli/CHARTER.md", "external: []", "implements_port: comms");
  create("feature", "resources", "--entry", "activities");
  edit(root, "packages/features/resources/CHARTER.md", "external: []", "tables: { owns: [leases], appends: [outbox] }");
  edit(root, REGISTRY, "enqueue: [session]", "enqueue: [session, resources]");
  edit(
    root,
    REGISTRY,
    "outbox: {",
    "outbox: { grants: [{ connector: lease-postgres, port: lease-store, feature: resources, operations: ['append:enqueue'] }],",
  );
  edit(
    root,
    REGISTRY,
    "tables:",
    `tables:
  leases:
    scope: tenant
    owner: resources
    grants:
      - { connector: lease-postgres, port: lease-store, feature: resources, operations: [fenced_write] }`,
  );
  edit(
    root,
    REGISTRY,
    "deliveries: {",
    "deliveries: { grants: [{ connector: comms-cli, port: comms, feature: messaging, operations: [read] }],",
  );
}

// Why: delegated rights depend on the registry, the actual port and the feature's own rights.
test("C2 allows fenced leases, named appends and message reads only within the declared binding", async (t) => {
  const root = tree(t);
  bindings(root);
  const control = await runGate(root, ["C1", "C2"]);
  assert.equal(control.state, "passed", JSON.stringify(control));
  const original = readFileSync(join(root, REGISTRY), "utf8");
  for (const [why, before, after] of [
    ["unknown grant field", "port: comms", "port: comms, write: true"],
    ["unregistered connector", "connector: lease-postgres", "connector: missing"],
    ["wrong port", "port: lease-store", "port: comms"],
    ["another feature's table", "feature: resources", "feature: session"],
    ["another append function", "append:enqueue", "append:publish"],
    ["machine access", "scope: tenant\n    owner: resources", "scope: global\n    owner: resources"],
    ["CLI mutation", "operations: [read]", "operations: [fenced_write]"],
    ["unfenced write", "operations: [fenced_write]", "operations: [write]"],
  ] as const) {
    await t.test(`refuses ${why}`, async () => {
      edit(root, REGISTRY, before, after);
      await refused(root);
      writeFileSync(join(root, REGISTRY), original);
    });
  }
  await t.test("refuses an implementation that changed ports", async () => {
    const file = "packages/connectors/lease-postgres/CHARTER.md";
    edit(root, file, "implements_port: lease-store", "implements_port: comms");
    generate(root);
    await refused(root);
    edit(root, file, "implements_port: comms", "implements_port: lease-store");
    generate(root);
  });
  await t.test("refuses an append after the feature drops the right", async () => {
    edit(root, "packages/features/resources/CHARTER.md", ", appends: [outbox]", "");
    await refused(root);
  });
});

// Why: the checkpoint runs in a tenant transaction. Matching owner names cannot admit global tables.
test("C2 refuses a global table in the checkpoint", async (t) => {
  const root = tree(t);
  edit(root, REGISTRY, "asks: { scope: tenant", "asks: { scope: global");
  await refused(root, "cowrite-table-drift");
});

// Why: the activity name must point to the version the checkpoint actually implements.
test("C2 refuses a checkpoint implemented only at another version", async (t) => {
  const root = tree(t);
  edit(root, "packages/features/session/CHARTER.md", "flow.greet.v1", "flow.greet.v1, session.commitTurn.v2");
  await refused(root, "cowrite-table-drift");
});

// Why: the provisional marker changes publication status, not the checkpoint version.
test("C2 accepts a provisional checkpoint at the registered version", async (t) => {
  const root = tree(t);
  edit(root, "packages/features/session/CHARTER.md", "flow.greet.v1", "flow.greet.v1, session.commitTurn.v1 (p)");
  const run = await runGate(root, ["C1", "C2"]);
  assert.equal(run.state, "passed", JSON.stringify(run));
});

test("C2 refuses another checkpoint version in host activities", async (t) => {
  const root = tree(t);
  edit(
    root,
    "packages/features/session/CHARTER.md",
    "activities:",
    "host_activities: { implements: [session.commitTurn.v2] }\nactivities:",
  );
  await refused(root, "cowrite-table-drift");
});

// Why: a missing registry is optional before any feature declares tables. A link is still present.
test("C2 reports a dangling registry symlink even without table declarations", async (t) => {
  const root = tree(t);
  for (const feature of ["session", "messaging"]) {
    const file = join(root, "packages/features", feature, "CHARTER.md");
    writeFileSync(file, readFileSync(file, "utf8").replace(/tables:\n(?: {2}.*\n)+/, ""));
  }
  generate(root);
  rmSync(join(root, REGISTRY));
  const control = await runGate(root, ["C1", "C2"]);
  assert.equal(control.state, "passed", JSON.stringify(control));
  symlinkSync("absent.yaml", join(root, REGISTRY));
  await refused(root);
});
