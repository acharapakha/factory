// Exercise C2 on the same workspace the fixture runner starts from.
import { afterEach, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  discover,
  FIXTURES_DIR,
  REGISTRY,
  type Rule,
  runGate,
  scaffold,
  writeGenerated,
} from "@acharapakha/factory-tooling/boundaries";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function tree(): string {
  const root = mkdtempSync(join(tmpdir(), "boundaries-c2-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(FIXTURES_DIR, "clean"), root, { recursive: true });
  return root;
}

function edit(root: string, file: string, before: string, after: string): void {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(before)) expect.unreachable(before);
  writeFileSync(path, text.replace(before, after));
}

function generate(root: string): void {
  const units = discover(root);
  if (!units.ok) throw new Error(units.error);
  writeGenerated(root, units.value);
}

async function refused(root: string, rule: Rule = "tables-drift"): Promise<void> {
  const [outcome] = (await runGate(root, ["C2"])).outcomes;
  if (outcome?.kind !== "failed") expect.unreachable(JSON.stringify(outcome));
  expect([...new Set(outcome.findings.map((f) => f.rule))]).toStrictEqual([rule]);
}

function bindings(root: string): void {
  const create = (kind: string, name: string, ...args: string[]) => {
    const result = scaffold(root, {
      kind,
      name,
      purpose: "A fixture unit.",
      entries: args.filter((arg) => arg !== "--entry"),
    });
    if (!result.ok) throw new Error(result.error);
    generate(root);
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

describe("registry", () => {
  // Why: an ignored typo, duplicate or unresolvable grant could silently change the effective rights.
  for (const [why, row] of [
    ["unknown field", "scope: tenant, owner: platform, reader: [session]"],
    ["unknown owner", "scope: tenant, owner: missing"],
    ["unknown reader", "scope: global, owner: platform, readers: [missing]"],
    ["unknown append caller", "scope: tenant, owner: platform, appends: { appendAudit: [missing] }"],
    ["invalid scope", "scope: system, owner: platform"],
    ["duplicate table", "scope: tenant, owner: platform }\n  audit: { scope: global, owner: platform"],
  ] as const) {
    it(`C2 rejects a registry error (${why})`, async () => {
      const root = tree();
      edit(root, REGISTRY, "tables:", `tables:\n  audit: { ${row} }`);
      await refused(root);
    });
  }

  // Why: registration alone does not let a feature select another owner's rows or call its append.
  for (const right of ["reads: [runs]", "appends: [outbox]"]) {
    it(`C2 rejects an unauthorized ${right}`, async () => {
      const root = tree();
      edit(root, "packages/features/messaging/CHARTER.md", "tables:", `tables:\n  ${right}`);
      await refused(root);
    });
  }

  // Why: even matching edits to both declarations must not turn a second activity into the checkpoint.
  it("C2 refuses to move the checkpoint to a different activity", async () => {
    const root = tree();
    for (const file of [REGISTRY, "packages/features/session/CHARTER.md"])
      edit(root, file, "session.commitTurn", "session.cancelTurn");
    generate(root);
    await refused(root, "cowrite-table-drift");
  });

  // Why: delegated rights depend on the registry, the actual port and the feature's own rights.
  it("C2 allows fenced leases, named appends and message reads only within the declared binding", async () => {
    const root = tree();
    bindings(root);
    const control = await runGate(root, ["C1", "C2"]);
    expect(control.state, JSON.stringify(control)).toBe("passed");
    const original = readFileSync(join(root, REGISTRY), "utf8");
    for (const [_why, before, after] of [
      ["unknown grant field", "port: comms", "port: comms, write: true"],
      ["unregistered connector", "connector: lease-postgres", "connector: missing"],
      ["wrong port", "port: lease-store", "port: comms"],
      ["another feature's table", "feature: resources", "feature: session"],
      ["another append function", "append:enqueue", "append:publish"],
      ["machine access", "scope: tenant\n    owner: resources", "scope: global\n    owner: resources"],
      ["CLI mutation", "operations: [read]", "operations: [fenced_write]"],
      ["unfenced write", "operations: [fenced_write]", "operations: [write]"],
    ] as const) {
      await (async () => {
        edit(root, REGISTRY, before, after);
        await refused(root);
        writeFileSync(join(root, REGISTRY), original);
      })();
    }
    await (async () => {
      const file = "packages/connectors/lease-postgres/CHARTER.md";
      edit(root, file, "implements_port: lease-store", "implements_port: comms");
      generate(root);
      await refused(root);
      edit(root, file, "implements_port: comms", "implements_port: lease-store");
      generate(root);
    })();
    await (async () => {
      edit(root, "packages/features/resources/CHARTER.md", ", appends: [outbox]", "");
      await refused(root);
    })();
  });

  // Why: the checkpoint runs in a tenant transaction. Matching owner names cannot admit global tables.
  it("C2 refuses a global table in the checkpoint", async () => {
    const root = tree();
    edit(root, REGISTRY, "asks: { scope: tenant", "asks: { scope: global");
    await refused(root, "cowrite-table-drift");
  });

  // Why: the activity name must point to the version the checkpoint actually implements.
  it("C2 refuses a checkpoint implemented only at another version", async () => {
    const root = tree();
    edit(root, "packages/features/session/CHARTER.md", "flow.greet.v1", "flow.greet.v1, session.commitTurn.v2");
    await refused(root, "cowrite-table-drift");
  });

  // Why: the provisional marker changes publication status, not the checkpoint version.
  it("C2 accepts a provisional checkpoint at the registered version", async () => {
    const root = tree();
    edit(root, "packages/features/session/CHARTER.md", "flow.greet.v1", "flow.greet.v1, session.commitTurn.v1 (p)");
    const run = await runGate(root, ["C1", "C2"]);
    expect(run.state, JSON.stringify(run)).toBe("passed");
  });

  it("C2 refuses another checkpoint version in host activities", async () => {
    const root = tree();
    edit(
      root,
      "packages/features/session/CHARTER.md",
      "activities:",
      "host_activities: { implements: [session.commitTurn.v2] }\nactivities:",
    );
    await refused(root, "cowrite-table-drift");
  });

  // Why: a missing registry is optional before any feature declares tables. A link is still present.
  it("C2 reports a dangling registry symlink even without table declarations", async () => {
    const root = tree();
    for (const feature of ["session", "messaging"]) {
      const file = join(root, "packages/features", feature, "CHARTER.md");
      writeFileSync(file, readFileSync(file, "utf8").replace(/tables:\n(?: {2}.*\n)+/, ""));
    }
    generate(root);
    rmSync(join(root, REGISTRY));
    const control = await runGate(root, ["C1", "C2"]);
    expect(control.state, JSON.stringify(control)).toBe("passed");
    symlinkSync("absent.yaml", join(root, REGISTRY));
    await refused(root);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
