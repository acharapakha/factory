// Black-box tests of `sim scenarios`: a process over a temporary workspace holding the fixture
// machines (staged) and one scenario, judged by its exit code and the trace it prints.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FIXTURES, sim, withWorkspace } from "./harness.ts";

const SCENARIO = join(FIXTURES, "scenarios/turn.json");

function setUp(root: string, scenario: string): void {
  const machines = join(root, "packages/tooling-sim/machines/domain-runs");
  mkdirSync(machines, { recursive: true });
  for (const name of ["run", "logical_turn"]) {
    cpSync(join(FIXTURES, "machines", `${name}.machine.json`), join(machines, `${name}.machine.json`));
  }
  const scenarios = join(root, "packages/tooling-sim/scenarios");
  mkdirSync(scenarios, { recursive: true });
  writeFileSync(join(scenarios, "turn.json"), scenario);
}

// Why: the scenario run is how a cross-machine flow is proved; it must step each instance as the
// statechart tool does, accept a rejection the scenario expects, and pass when everything holds.
test("a scenario whose steps all hold passes and prints its trace", async () => {
  await withWorkspace((root) => {
    setUp(root, readFileSync(SCENARIO, "utf8"));
    const run = sim("scenarios", "--root", root);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(
      run.stdout,
      / {2}run\(run\): idle --admit_requested\[input_available_not_paused=true\]--> admitting\n/,
    );
    assert.match(run.stdout, / {2}lt\(logical_turn\): REJECTED in committed on commit \(by design\)/);
    assert.match(run.stdout, / {2}ASSERT run=in_turn: ok/);
    assert.match(run.stdout, /\| run \| 74\/74 \| — \| `sandbox_ready` in `requested` rejected \|/);
    assert.match(run.stdout, /sim scenarios passed: 1 scenarios, 4 steps, 2 machines\n$/);
  });
});

// Why: a step that ends in another state than the scenario expects is a broken flow; the run
// must fail and say where, or a regression in a machine file passes unnoticed.
test("a step that ends in an unexpected state fails the run", async () => {
  await withWorkspace((root) => {
    setUp(root, readFileSync(SCENARIO, "utf8").replace('"expect": "in_turn"', '"expect": "idle"'));
    const run = sim("scenarios", "--root", root);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /admitting --turn_reserved--> in_turn {3}!! expected idle/);
    assert.match(run.stdout, /sim scenarios failed .*: scenarios T01\n$/);
  });
});

// Why: a misspelt key would otherwise be ignored and the step would silently test less.
test("a scenario with an unknown key fails before any step runs", async () => {
  await withWorkspace((root) => {
    setUp(root, readFileSync(SCENARIO, "utf8").replace('"expect": "admitting"', '"expcet": "admitting"'));
    const run = sim("scenarios", "--root", root);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /turn\.json: scenario-file: steps\[0\]: unknown key "expcet"/);
  });
});
