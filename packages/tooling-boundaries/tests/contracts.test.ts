// Black-box tests of C6 through the `boundaries` CLI. Which rule each fixture trips is
// proved by the fixture runner (cli.test.ts); fixtures cannot hold symlinks, so the
// refusal to read through one is proved here.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { writeFixtureCatalogue } from "./catalogue.ts";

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
  writeFixtureCatalogue(root);
  return root;
}

const OBLIGATIONS = "packages/tooling-boundaries/pending.yaml";

// No feature is a valid starting point only when every missing side is accounted for.
test("C6 checks all three sides before the first feature and counts only listed gaps", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of readdirSync(join(root, "packages")))
    if (folder.startsWith("feature-")) rmSync(join(root, "packages", folder), { recursive: true });
  const missing = c6(root);
  assert.equal(missing.status, 1, missing.stdout);
  assert.match(missing.stdout, /^C6 wrong-implementer .*flow\.greet\.v1/m);
  assert.match(missing.stdout, /^C6 undeclared-caller .*flow\.poke\.v1.*messaging\.dispatcher/m);
  assert.match(missing.stdout, /^C6 receiver-mismatch .*flow\.poke\.v1.*flow\.FlowWorkflow/m);

  writeFileSync(
    join(root, OBLIGATIONS),
    `session:
  implementer: [flow.greet.v1]
flow:
  implementer: [flow.poke.v1]
  caller: [flow.greet.v1]
  receiver: [flow.poke.v1]
messaging:
  caller: [flow.poke.v1]
`,
  );
  const run = c6(root);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /^C6 pending obligations: 5$/m);
  const json = spawnSync(process.execPath, [CLI, "check", "--only", "C6", "--root", root, "--json"], {
    encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(json.stdout).conformance.pendingObligations, [
    "flow caller flow.greet.v1",
    "flow implementer flow.poke.v1",
    "flow receiver flow.poke.v1",
    "messaging caller flow.poke.v1",
    "session implementer flow.greet.v1",
  ]);
  assert.match(run.stdout, /^C6 pending: flow\.future$/m);
});

test("C6 rejects each completed side and duplicate keys in the pending list", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, OBLIGATIONS);
  writeFileSync(file, "flow: { caller: [flow.greet.v1], receiver: [flow.poke.v1] }\n");
  const stale = c6(root);
  assert.equal(stale.status, 1, stale.stdout);
  assert.match(stale.stdout, /^C6 stale-obligation .*flow caller flow\.greet\.v1/m);
  assert.match(stale.stdout, /^C6 stale-obligation .*flow receiver flow\.poke\.v1/m);
  writeFileSync(file, "flow: { caller: [flow.greet.v1], caller: [flow.poke.v1] }\n");
  assert.match(c6(root).stdout, /^C6 contracts-unreadable .*pending\.yaml/m);
  writeFileSync(file, "flow: { !!unknown caller: [flow.greet.v1] }\n");
  assert.match(c6(root).stdout, /^C6 contracts-unreadable .*pending\.yaml/m);
  renameSync(file, join(root, "saved"));
  symlinkSync(join(root, "saved"), file);
  assert.match(c6(root).stdout, /^C6 contracts-unreadable .*pending\.yaml: is a symlink/m);
});

// A dispatcher cannot call an activity, even if its feature has yet to be built.
test("C6 rejects an impossible pending dispatch", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, TEMPORAL), { recursive: true });
  const file = join(root, "packages/contracts/documents/catalogue.json");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace('["flow.FlowWorkflow"]', '["flow.FlowWorkflow","review.dispatcher"]'),
  );
  writeFileSync(join(root, OBLIGATIONS), "review: { caller: [flow.greet.v1] }\n");
  const run = c6(root);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^C6 undeclared-caller .*review\.dispatcher/m);
});

// Why: matching charters can be checked from published data alone, and pending names grant no rights.
test("C6 reports conformance by feature and lists pending names separately", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, TEMPORAL), { recursive: true });
  const run = c6(root);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /^C6 flow passed$/m);
  assert.match(run.stdout, /^C6 session passed$/m);
  assert.match(run.stdout, /^C6 pending: flow\.future$/m);
});

// Why: a broken catalogue must never silently switch the gate back to source declarations.
test("C6 rejects a malformed catalogue even with valid YAML", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    join(root, "packages/contracts/documents/catalogue.json"),
    '{"version":1,"pending":[],"declarations":[{}]}',
  );
  const run = c6(root);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^C6 contracts-unreadable packages\/contracts\/documents\/catalogue.json:/m);
});

// Why: a missing reverse call belongs to the caller even when the finding points at the catalogue.
test("C6 attributes a catalogue caller mismatch to its feature", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(join(root, TEMPORAL), { recursive: true });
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

// Each generated schema gets its own input so the gate reports every unreadable shape in one run.
test("C6 follows every generated settings schema and checks published map values", (t) => {
  const root = mkdtempSync(join(tmpdir(), "boundaries-settings-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: ['apps/*', 'packages/*']");
  const contracts = join(root, "packages/contracts");
  mkdirSync(join(contracts, "documents"), { recursive: true });
  const source = join(PACKAGE, "../contracts");
  for (const part of ["package.json", "schemas", "generated/schemas/settings"])
    cpSync(join(source, part), join(contracts, part), { recursive: true });
  const generated = join(contracts, "generated/schemas/settings");
  const files = readdirSync(generated);
  assert.ok(files.includes("SettingsWriteCommand.schema.json"));
  const declarations = files.map((file) => {
    const { $id, title } = JSON.parse(readFileSync(join(generated, file), "utf8")) as { $id: string; title: string };
    const input = `urn:fixture:flow:${title}Input:1`;
    writeFileSync(
      join(contracts, `schemas/${title}Input.schema.yaml`),
      JSON.stringify({
        $id: input,
        type: "object",
        additionalProperties: false,
        properties: { value: { $ref: $id } },
      }),
    );
    return {
      id: `flow.${title}.v1`,
      kind: "activity",
      execution: "control",
      owner: "flow",
      callers: ["flow.FlowWorkflow"],
      input,
    };
  });
  writeFileSync(join(contracts, "documents/catalogue.json"), JSON.stringify({ version: 1, declarations, pending: [] }));
  mkdirSync(join(root, "packages/tooling-boundaries"));
  const ids = declarations.map(({ id }) => id);
  writeFileSync(join(root, OBLIGATIONS), JSON.stringify({ flow: { implementer: ids, caller: ids } }));
  const run = c6(root);
  assert.equal(run.status, 0, run.stdout);
  // One branch that leaves the value open must keep the whole answer open.
  const effective = join(generated, "EffectiveSettings.schema.json");
  const closed = readFileSync(effective, "utf8");
  const answer = JSON.parse(closed) as { oneOf: { properties: { value: unknown } }[] };
  assert.ok(answer.oneOf[0]);
  answer.oneOf[0].properties.value = {};
  writeFileSync(effective, JSON.stringify(answer));
  assert.match(c6(root).stdout, /^C6 open-input .*flow\.EffectiveSettings\.v1.*property value that accepts any value/m);
  writeFileSync(effective, closed);
  const values = join(generated, "SettingsValues.schema.json");
  const data = JSON.parse(readFileSync(values, "utf8")) as {
    properties: Record<string, { patternProperties?: Record<string, unknown> }>;
  };
  const patterns = Object.values(data.properties).find((p) => p.patternProperties)?.patternProperties;
  assert.ok(patterns);
  for (const pattern of Object.keys(patterns)) patterns[pattern] = {};
  writeFileSync(values, JSON.stringify(data));
  assert.match(c6(root).stdout, /^C6 open-input .*flow\.SettingsValues\.v1.*map whose values/m);
});

test("C6 refuses an absent contracts unit even without feature charters", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of readdirSync(join(root, "packages")))
    if (folder === "contracts" || folder.startsWith("feature-"))
      rmSync(join(root, "packages", folder), { recursive: true });
  const run = c6(root);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^C6 contracts-unreadable packages\/contracts:/m);
});

test("workspace discovery refuses a linked contracts unit or a charter without its manifest", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  renameSync(contracts, join(root, "saved"));
  symlinkSync(join(root, "saved"), contracts);
  assert.match(c6(root).stdout, /^C6 unavailable: packages\/contracts is a symlink/m);
  rmSync(contracts);
  renameSync(join(root, "saved"), contracts);
  rmSync(join(contracts, "package.json"));
  assert.match(c6(root).stdout, /^C6 unavailable: packages\/contracts has a CHARTER.md but no package.json/m);
});

test("C6 requires the catalogue even after the generator folder is gone", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  cpSync(join(PACKAGE, "../contracts/package.json"), join(contracts, "package.json"));
  rmSync(join(contracts, "documents"), { recursive: true });
  const run = c6(root);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^C6 contracts-unreadable packages\/contracts\/documents/m);
});

test("C6 requires explicit opt-in from a source-only fixture", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const contracts = join(root, "packages/contracts");
  rmSync(join(contracts, "documents"), { recursive: true });
  assert.equal(c6(root).status, 0);
  writeFileSync(join(contracts, "package.json"), JSON.stringify({ name: "@fixture/contracts" }));
  assert.equal(c6(root).status, 1);
  writeFileSync(join(contracts, "package.json"), JSON.stringify({ name: "contracts", sourceOnlyFixture: true }));
  assert.equal(c6(root).status, 1);
});

test("C6 rejects a catalogue that omits an edited caller", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, TEMPORAL, "activities/flow.greet.v1.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace("flow.FlowWorkflow", "flow.OtherWorkflow"));
  const run = c6(root);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^C6 contracts-unreadable .*catalogue.*stale/m);
});

test("C6 marks both feature charters when their caller families collide", (t) => {
  const root = catalogueFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["a-1", "a1"]) {
    const dir = join(root, "packages", `feature-${name}`);
    mkdirSync(dir);
    writeFileSync(join(dir, "package.json"), "{}");
    const charter = readFileSync(join(root, "packages/feature-pipeline/CHARTER.md"), "utf8");
    writeFileSync(join(dir, "CHARTER.md"), charter.replaceAll("pipeline", name));
  }
  const run = c6(root);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^C6 a-1 failed: contracts-unreadable$/m);
  assert.match(run.stdout, /^C6 a1 failed: contracts-unreadable$/m);
});
