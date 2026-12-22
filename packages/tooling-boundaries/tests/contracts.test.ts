// Black-box tests of C6 through the `boundaries` CLI. Which rule each fixture trips is
// proved by the fixture runner (cli.test.ts); fixtures cannot hold symlinks, so the
// refusal to read through one is proved here.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const TEMPORAL = "packages/contracts/temporal";

function c6(root: string): { status: number | null; stdout: string } {
  const run = spawnSync(process.execPath, [CLI, "check", "--only", "C6", "--root", root], { encoding: "utf8" });
  return { status: run.status, stdout: `${run.stdout}${run.stderr}` };
}

// Why: a declaration read through a symlink could come from outside the repo, where no
// review sees it; C6 must refuse it rather than trust it.
test("C6 refuses a symlinked declaration and a symlinked declarations folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c6-"));
  const outside = mkdtempSync(join(tmpdir(), "boundaries-c6-outside-"));
  try {
    cpSync(join(PACKAGE, "fixtures/clean"), dir, { recursive: true });
    const declaration = join(dir, TEMPORAL, "activities/flow.greet.v1.yaml");
    renameSync(declaration, join(outside, "flow.greet.v1.yaml"));
    symlinkSync(join(outside, "flow.greet.v1.yaml"), declaration);
    const file = c6(dir);
    assert.equal(file.status, 1);
    assert.match(
      file.stdout,
      /^C6 contracts-unreadable packages\/contracts\/temporal\/activities\/flow\.greet\.v1\.yaml: is a symlink/m,
    );

    rmSync(join(dir, TEMPORAL), { recursive: true });
    cpSync(join(PACKAGE, "fixtures/clean", TEMPORAL), join(outside, "temporal"), { recursive: true });
    symlinkSync(join(outside, "temporal"), join(dir, TEMPORAL));
    const folder = c6(dir);
    assert.equal(folder.status, 1);
    assert.match(folder.stdout, /^C6 contracts-unreadable packages\/contracts\/temporal: is a symlink/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

function catalogueFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "boundaries-c6-"));
  cpSync(join(PACKAGE, "fixtures/clean"), root, { recursive: true });
  const declarations = ["activities/flow.greet.v1.yaml", "signals/flow.poke.v1.yaml"].map((path): unknown =>
    parse(readFileSync(join(root, TEMPORAL, path), "utf8")),
  );
  const documents = join(root, "packages/contracts/documents");
  mkdirSync(documents);
  writeFileSync(join(documents, "catalogue.json"), JSON.stringify({ version: 1, declarations }));
  return root;
}

// Why: matching charters can be checked from published data alone, and pending names grant no rights.
test("C6 reports conformance by feature and lists pending names separately", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, TEMPORAL), { recursive: true });
  const run = c6(root);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /^C6 flow passed$/m);
  assert.match(run.stdout, /^C6 session passed$/m);
  assert.match(
    run.stdout,
    /^C6 pending: lease.granted, pipeline.projectStatus, recovery.rebuildProjection, releases.selfTest, session.probe, usage.recordSpend$/m,
  );
});

// Why: a broken catalogue must never silently switch the gate back to source declarations.
test("C6 rejects a malformed catalogue even with valid YAML", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "packages/contracts/documents/catalogue.json"), '{"version":1,"declarations":[{}]}');
  const run = c6(root);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^C6 contracts-unreadable packages\/contracts\/documents\/catalogue.json:/m);
});

// Why: a missing reverse call belongs to the caller even when the finding points at the catalogue.
test("C6 attributes a catalogue caller mismatch to its feature", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "packages/contracts/documents/catalogue.json");
  writeFileSync(file, readFileSync(file, "utf8").replace("flow.FlowWorkflow", "flow.OtherWorkflow"));
  const run = c6(root);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^C6 flow failed: caller-not-authorized, undeclared-caller$/m);
  assert.match(run.stdout, /^C6 session passed$/m);
});

// Why: a keys file alone proves no URN.
test("C6 rejects missing settings references", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  mkdirSync(join(contracts, "settings"));
  writeFileSync(join(contracts, "settings/keys.yaml"), "keys: []");
  const input = join(contracts, "schemas/flow/Greeting.schema.yaml");
  const id = "urn:factory:settings:SettingsApplyPoint:1";
  writeFileSync(input, `${readFileSync(input, "utf8")}  point: { $ref: "${id}" }\n`);
  const missing = c6(root);
  assert.equal(missing.status, 1, missing.stdout);
  assert.match(missing.stdout, /C6 open-input .*SettingsApplyPoint:1, which no schema declares/);
});

// Why: an authored input may reference a closed object that exists only as generated data.
test("C6 follows generated settings schemas", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  const generated = join(contracts, "generated/schemas/settings");
  mkdirSync(generated, { recursive: true });
  const input = join(contracts, "schemas/flow/Greeting.schema.yaml");
  const id = "urn:fixture:settings:Values:1";
  writeFileSync(input, `${readFileSync(input, "utf8")}  values: { $ref: "${id}" }\n`);
  writeFileSync(
    join(generated, "Values.schema.json"),
    JSON.stringify({
      $id: id,
      type: "object",
      additionalProperties: false,
      properties: { enabled: { type: "boolean" } },
    }),
  );
  const resolved = c6(root);
  assert.equal(resolved.status, 0, resolved.stdout);
});

// Why: deleting all published documents must not turn a generated package into a source-only workspace.
test("C6 requires the catalogue when the contracts generator is present", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  rmSync(join(contracts, "documents"), { recursive: true });
  mkdirSync(join(contracts, "scripts"));
  writeFileSync(join(contracts, "scripts/cli.ts"), "export {};");
  const run = c6(root);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^C6 contracts-unreadable packages\/contracts\/documents/m);
});
