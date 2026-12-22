// Black-box tests for the enum-to-machine check through the contracts CLI.
// Each test copies only what it needs into a temporary tree so the real package stays untouched.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");

interface CliResult {
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
}

function run(args: readonly string[]): CliResult {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function findingsOf(args: readonly string[]): {
  readonly code: number | null;
  readonly findings: readonly {
    readonly check: string;
    readonly rule: string;
    readonly file: string;
    readonly what: string;
  }[];
} {
  const r = run([...args, "--json"]);
  assert.equal(r.err, "", `unexpected stderr: ${r.err}`);
  const parsed: { findings: { check: string; rule: string; file: string; what: string }[] } = JSON.parse(r.out);
  return { code: r.code, findings: parsed.findings };
}

function withMinimalTree(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-machines-"));
  try {
    mkdirSync(join(dir, "schemas", "inventory"), { recursive: true });
    mkdirSync(join(dir, "machines"), { recursive: true });
    cpSync(
      join(PACKAGE, "schemas", "inventory", "ContractLifecycleState.schema.yaml"),
      join(dir, "schemas", "inventory", "ContractLifecycleState.schema.yaml"),
    );
    cpSync(
      join(PACKAGE, "machines", "contract_lifecycle.machine.json"),
      join(dir, "machines", "contract_lifecycle.machine.json"),
    );
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the real package's state enums must agree with the repo's authoritative machine files.
test("machines check passes on this package with no findings", () => {
  const r = findingsOf(["check", "--only", "machines"]);
  assert.equal(r.code, 0);
  assert.deepEqual(r.findings, []);
});

// Why: adding an undeclared state to a contract enum must fail the machines check so wire enums
// cannot drift from the state machine that owns them.
test("machines check rejects a schema enum that drifts from its machine file", () => {
  withMinimalTree((dir) => {
    const schemaPath = join(dir, "schemas", "inventory", "ContractLifecycleState.schema.yaml");
    const text = readFileSync(schemaPath, "utf8");
    writeFileSync(schemaPath, text.replace("retired]", "retired, archived]"));

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.equal(r.findings.length, 1);
    assert.equal(r.findings[0]?.check, "machines");
    assert.equal(r.findings[0]?.rule, "state-mismatch");
    assert.match(r.findings[0]?.what ?? "", /archived/);
  });
});

// Why: removing a state from a machine file (or adding one to the machine without updating the
// schema) must fail the machines check.
test("machines check rejects a machine file whose states diverge from the schema enum", () => {
  withMinimalTree((dir) => {
    const machinePath = join(dir, "machines", "contract_lifecycle.machine.json");
    const machine: { states: string[] } = JSON.parse(readFileSync(machinePath, "utf8"));
    machine.states.push("zombie");
    writeFileSync(machinePath, JSON.stringify(machine, null, 2));

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.equal(r.findings[0]?.rule, "state-mismatch");
    assert.match(r.findings[0]?.what ?? "", /zombie/);
  });
});

// Why: a missing machine file must fail closed rather than silently skipping the comparison.
test("machines check fails closed when a mapped machine file is missing", () => {
  withMinimalTree((dir) => {
    rmSync(join(dir, "machines", "contract_lifecycle.machine.json"));

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.equal(r.findings[0]?.check, "machines");
    assert.equal(r.findings[0]?.rule, "missing-machine");
  });
});
