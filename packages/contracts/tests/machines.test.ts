// Black-box tests for the enum-to-machine check through the contracts CLI.
// Each test copies only the mapped schemas and machine files into a temporary tree so the real
// package stays untouched.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const PACKAGES = resolve(PACKAGE, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");

const MAPPED_SCHEMAS = [
  "effects/ReceiptState.schema.yaml",
  "effects/OperationState.schema.yaml",
  "messaging/TurnState.schema.yaml",
  "messaging/DeliveryState.schema.yaml",
  "messaging/StagedRequest.schema.yaml",
  "commands/CommandDisposition.schema.yaml",
  "inventory/ContractLifecycleState.schema.yaml",
] as const;

const MAPPED_MACHINES = [
  "effect_step.machine.json",
  "effect_operation.machine.json",
  "logical_turn.machine.json",
  "delivery.machine.json",
  "staged_message.machine.json",
  "command_receipt.machine.json",
  "contract_lifecycle.machine.json",
] as const;

function findMachineSource(filename: string): string {
  const local = join(PACKAGE, "machines", filename);
  if (existsSync(local)) return local;
  for (const pkg of readdirSync(PACKAGES).sort()) {
    const direct = join(PACKAGES, pkg, "machines", filename);
    if (existsSync(direct)) return direct;
    const nested = join(PACKAGES, pkg, "machines");
    if (!existsSync(nested)) continue;
    for (const entry of readdirSync(nested).sort()) {
      const candidate = join(nested, entry, filename);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error(`machine source not found: ${filename}`);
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
  const r = spawnSync(process.execPath, [CLI, ...args, "--json"], { encoding: "utf8" });
  assert.equal(r.stderr, "", `unexpected stderr: ${r.stderr}`);
  const parsed: { findings: { check: string; rule: string; file: string; what: string }[] } = JSON.parse(r.stdout);
  return { code: r.status, findings: parsed.findings };
}

function withMachinesTree(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-machines-"));
  try {
    mkdirSync(join(dir, "machines"), { recursive: true });
    for (const rel of MAPPED_SCHEMAS) {
      const dst = join(dir, "schemas", rel);
      mkdirSync(resolve(dst, ".."), { recursive: true });
      cpSync(join(PACKAGE, "schemas", rel), dst);
    }
    for (const file of MAPPED_MACHINES) {
      cpSync(findMachineSource(file), join(dir, "machines", file));
    }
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
  withMachinesTree((dir) => {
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
  withMachinesTree((dir) => {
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
  withMachinesTree((dir) => {
    rmSync(join(dir, "machines", "contract_lifecycle.machine.json"));

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.equal(r.findings[0]?.check, "machines");
    assert.equal(r.findings[0]?.rule, "missing-machine");
  });
});

// Why: renaming or deleting a mapped state schema must fail closed instead of silently dropping
// its machine drift check.
test("machines check fails when a mapped schema is missing or renamed", () => {
  withMachinesTree((dir) => {
    const schemaPath = join(dir, "schemas", "messaging", "DeliveryState.schema.yaml");
    const text = readFileSync(schemaPath, "utf8");
    writeFileSync(schemaPath, text.replace("DeliveryState:1", "DeliveryStateRenamed:1"));

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.ok(
      r.findings.some((f) => f.check === "machines" && f.rule === "missing-schema" && f.file.includes("DeliveryState")),
      `expected missing-schema finding, got ${JSON.stringify(r.findings)}`,
    );
  });
});

// Why: marking a state-machine enum open causes the generated validator to accept arbitrary states
// like "zombie" even when the authored enum list still matches the machine.
test("machines check rejects a mapped state enum marked open with x-factory-open", () => {
  withMachinesTree((dir) => {
    const schemaPath = join(dir, "schemas", "messaging", "TurnState.schema.yaml");
    writeFileSync(schemaPath, `${readFileSync(schemaPath, "utf8")}x-factory-open: true\n`);

    const r = findingsOf(["check", "--root", dir, "--only", "machines"]);
    assert.equal(r.code, 1);
    assert.ok(
      r.findings.some((f) => f.check === "machines" && f.rule === "open-enum" && f.file.includes("TurnState")),
      `expected open-enum finding, got ${JSON.stringify(r.findings)}`,
    );
  });
});
