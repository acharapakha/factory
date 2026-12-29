// Black-box tests of `scripts/check-connector.ts`, run as a user runs it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";

const SCRIPT = join(import.meta.dirname, "../scripts/check-connector.ts");
const FIXTURES = join(import.meta.dirname, "fixtures");
const temporary = mkdtempSync(join(tmpdir(), "check-connector-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

function check(kind: string, folder: string, flags: string[] = [], variables: NodeJS.ProcessEnv = {}) {
  // Without the test runner's variable, the script's own report is plain text, as in a shell.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawnSync(process.execPath, [...flags, SCRIPT, kind, folder], {
    encoding: "utf8",
    env: { ...env, ...variables },
  });
  return { status: run.status, output: run.stdout + run.stderr };
}

function connector(source?: string): string {
  const folder = mkdtempSync(join(temporary, "connector-"));
  if (source !== undefined) writeFileSync(join(folder, "conformance.ts"), source);
  const id = JSON.stringify(basename(folder));
  writeFileSync(join(folder, "index.ts"), `export const connector = { id: ${id}, title: "Tracker", open() {} };\n`);
  return folder;
}

test("a connector that passes ends with 0", () => {
  const run = check("work-source", join(FIXTURES, "connector-passing"));
  assert.equal(run.status, 0, run.output);
});

test("a fault ends with 1 and names its case", () => {
  const run = check("work-source", join(FIXTURES, "connector-faulty"));
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, /✖ .*listQueue gives/);
});

test("a work-source without a plain connector export is refused before the suite", () => {
  const stub = JSON.stringify(join(FIXTURES, "work-source-stub.ts"));
  const folder = connector(`export { openInMemoryWorkSource as open } from ${stub};\n`);
  for (const entry of [
    "export const open = () => {};",
    "export const connector = { id: 'tracker', title: 'Tracker' };",
    "export const connector = new (class { id = 'tracker'; title = 'Tracker'; open() {} })();",
  ]) {
    writeFileSync(join(folder, "index.ts"), entry);
    const run = check("work-source", folder);
    assert.equal(run.status, 1, run.output);
    assert.equal(
      run.output,
      `${join(folder, "index.ts")} must export a plain object \`connector\` with id, title and open.\n`,
    );
  }
});

test("a work-source with a different connector id is refused before the suite", () => {
  const stub = JSON.stringify(join(FIXTURES, "work-source-stub.ts"));
  const folder = connector(`export { openInMemoryWorkSource as open } from ${stub};\n`);
  const file = join(folder, "index.ts");
  writeFileSync(file, "export const connector = { id: 'another-tracker', title: 'Tracker', open() {} };");
  const run = check("work-source", folder);
  assert.equal(run.status, 1, run.output);
  assert.equal(run.output, `${file} must use the folder name as its connector id.\n`);
});

test("a worker runtime is checked against its own suite", () => {
  const standIn = JSON.stringify(join(FIXTURES, "stand-in.ts"));
  const folder = connector(
    `import { openStandIn } from ${standIn};\nexport const open = async () => openStandIn("lines");\n`,
  );
  rmSync(join(folder, "index.ts"));
  const run = check("worker-runtime", folder);
  assert.equal(run.status, 0, run.output);
});

test("an unknown kind is refused with the known ones", () => {
  const run = check("code-host", join(FIXTURES, "connector-passing"));
  assert.equal(run.status, 1);
  assert.match(run.output, /known kinds are: work-source, worker-runtime\./);
});

test("a missing or unloadable conformance.ts is one sentence", () => {
  const missing = check("work-source", connector());
  assert.equal(missing.status, 1);
  assert.match(missing.output, /^There is no conformance\.ts in .*\.\n$/);

  const unloadable = check("work-source", connector('import "left-pad";\n'));
  assert.equal(unloadable.status, 1);
  assert.match(unloadable.output, /^Could not load .*: Cannot find package 'left-pad' imported from .*\n$/);

  const lines = check("work-source", connector('throw new Error("first line\\n  second line");\n'));
  assert.equal(lines.status, 1);
  assert.match(lines.output, /^Could not load .*: first line second line\n$/);
});

test("a connector can't read another file, not even through a link", () => {
  const other = join(temporary, "other.txt");
  writeFileSync(other, "not for the connector");
  const reader = connector(
    `import { readFileSync } from "node:fs";\nreadFileSync(${JSON.stringify(other)});\nexport const open = () => {};\n`,
  );
  const read = check("work-source", reader);
  assert.equal(read.status, 1);
  assert.match(read.output, /Could not load .*restricted/);

  symlinkSync(other, join(reader, "link"));
  const linked = check("work-source", reader);
  assert.equal(linked.status, 1);
  assert.match(linked.output, /link is a symbolic link/);
});

test("a caller's own --permission doesn't stand in for the locked process", () => {
  const stub = JSON.stringify(join(FIXTURES, "work-source-stub.ts"));
  const reader = connector(
    'if (process.env.CALLER_VARIABLE !== undefined) throw new Error("the variable is visible");\n' +
      `export { openInMemoryWorkSource as open } from ${stub};\n`,
  );
  const flags = ["--permission", "--allow-fs-read=*"];
  const variable = { CALLER_VARIABLE: "not for the connector" };

  const run = check("work-source", reader, [...flags, "--allow-child-process"], variable);
  assert.equal(run.status, 0, run.output);

  const forbidden = check("work-source", reader, flags, variable);
  assert.equal(forbidden.status, 1, forbidden.output);
  assert.match(forbidden.output, /^Node's permissions don't let this script start its locked process\.\n$/);
});

test("a folder whose path holds a * is refused", () => {
  const folder = join(connector(), "any*");
  mkdirSync(folder);
  writeFileSync(join(folder, "conformance.ts"), "export const open = () => {};\n");

  const run = check("work-source", folder);
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, /^.*any\* can't be locked: .*\.\n$/);
});

test("a connector with a package in its own node_modules is refused", () => {
  const folder = connector('import "left-pad";\nexport const open = () => {};\n');
  const installed = join(folder, "node_modules", "left-pad");
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, "index.js"), "");

  const run = check("work-source", folder);
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, /^.*node_modules can't be there: .*\.\n$/);
});
