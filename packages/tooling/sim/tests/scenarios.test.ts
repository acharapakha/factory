// Black-box tests of `sim scenarios`: a process over a temporary workspace holding the fixture
// machines (staged) and one scenario, judged by its exit code and the trace it prints.

import { describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES, sim, withWorkspace } from "./harness.ts";

const SCENARIO = join(FIXTURES, "scenarios/turn.json");

const ROWS = join(FIXTURES, "rows");

/** Stages the named fixture machines from `from` and writes one scenario. */
function setUp(
  root: string,
  scenario: string,
  from = join(FIXTURES, "machines"),
  names = ["run", "logical_turn"],
): void {
  const machines = join(root, "packages/tooling/sim/machines/domain-runs");
  mkdirSync(machines, { recursive: true });
  for (const name of names) {
    cpSync(join(from, `${name}.machine.json`), join(machines, `${name}.machine.json`));
  }
  const scenarios = join(root, "packages/tooling/sim/scenarios");
  mkdirSync(scenarios, { recursive: true });
  writeFileSync(join(scenarios, "turn.json"), scenario);
}

const rowsScenario = (): string => readFileSync(join(ROWS, "rows.json"), "utf8");
const setUpRows = (root: string, scenario: string): void => setUp(root, scenario, ROWS, ["gate", "call", "grant"]);

describe("scenarios", () => {
  // Why: the scenario run is how a cross-machine flow is proved; it must step each instance as the
  // statechart tool does, accept a rejection the scenario expects, and pass when everything holds.
  it("a scenario whose steps all hold passes and prints its trace", async () => {
    await withWorkspace(async (root) => {
      setUp(root, readFileSync(SCENARIO, "utf8"));
      const run = await sim("scenarios", "--root", root);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout).toMatch(
        / {2}run\(run\): idle --admit_requested\[input_available_not_paused=true\]--> admitting\n/,
      );
      expect(run.stdout).toMatch(/ {2}lt\(logical_turn\): REJECTED in committed on commit \(by design\)/);
      expect(run.stdout).toMatch(/ {2}ASSERT run=in_turn: ok/);
      expect(run.stdout).toMatch(/\| run \| 74\/74 \| — \| `sandbox_ready` in `requested` rejected \|/);
      expect(run.stdout).toMatch(/sim scenarios passed: 1 scenarios, 4 steps, 2 machines\n$/);
    });
  });

  // Why: a step that ends in another state than the scenario expects is a broken flow; the run
  // must fail and say where, or a regression in a machine file passes unnoticed.
  it("a step that ends in an unexpected state fails the run", async () => {
    await withWorkspace(async (root) => {
      setUp(root, readFileSync(SCENARIO, "utf8").replace('"expect": "in_turn"', '"expect": "idle"'));
      const run = await sim("scenarios", "--root", root);
      expect(run.status).toBe(1);
      expect(run.stdout).toMatch(/admitting --turn_reserved--> in_turn {3}!! expected idle/);
      expect(run.stdout).toMatch(/sim scenarios failed .*: scenarios T01\n$/);
    });
  });

  // Why: a misspelt key would otherwise be ignored and the step would silently test less.
  it("a scenario with an unknown key fails before any step runs", async () => {
    await withWorkspace(async (root) => {
      setUp(root, readFileSync(SCENARIO, "utf8").replace('"expect": "admitting"', '"expcet": "admitting"'));
      const run = await sim("scenarios", "--root", root);
      expect(run.status).toBe(1);
      expect(run.stdout).toMatch(/turn\.json: scenario-file: steps\[0\]: unknown key "expcet"/);
    });
  });

  // Why: effect scenarios derive the final-check events and the invocation rows instead of writing
  // them by hand; if the derivation drifts, a scenario would prove a flow the machines do not have.
  it("a final check fires its derived receipt and a bound call writes and consumes its row", async () => {
    await withWorkspace(async (root) => {
      setUpRows(root, rowsScenario());
      const run = await sim("scenarios", "--root", root);
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout).toMatch(
        /# FinalCheck result=allowed → receipt final_check_allowed \(derived\) \[approvalValid from apr=approved, row apr\/push=none\]\n {2}gate\(gate\): open --final_check_allowed--> allowed\n/,
      );
      expect(run.stdout).toMatch(/row apr\/push: none → reserved\n/);
      expect(run.stdout).toMatch(/row apr\/push: reserved → consumed\n {2}ASSERT row apr\/push=consumed: ok/);
      expect(run.stdout).toMatch(/apr\(grant\): approved --step_consumed\[scopes_remain=false\]--> spent/);
      expect(run.stdout).toMatch(/NEGATIVE CHECK \(row apr\/push dropped at step result\): 2 failure\(s\) — ok/);
    });
  });

  // Why: a negative rerun that still passes means the scenario does not depend on the row it claims
  // to; the run must fail rather than report a proof it does not have.
  it("a negative rerun that still passes fails the run", async () => {
    await withWorkspace(async (root) => {
      setUpRows(root, rowsScenario().replace('"dropRow": "apr/push"', '"dropRow": "apr/other"'));
      const run = await sim("scenarios", "--root", root);
      expect(run.status).toBe(1);
      expect(run.stdout).toMatch(/0 failure\(s\) — FAILED: the scenario passes without the row/);
      expect(run.stdout).toMatch(/sim scenarios failed .*: scenarios T02\n$/);
    });
  });

  // Why: an expected rejection must be the tool's "does not accept"; any other failure (an unknown
  // event, a bad argument) is a broken step, not the rejection the scenario claims.
  it("a rejection the tool reports for another reason fails the run", async () => {
    await withWorkspace(async (root) => {
      setUp(
        root,
        readFileSync(SCENARIO, "utf8").replace(
          '{ "i": "lt", "e": "commit", "reject": true }',
          '{ "i": "lt", "e": "no_such_event", "reject": true }',
        ),
      );
      const run = await sim("scenarios", "--root", root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/lt\(logical_turn\): !! UNEXPECTED: step 1: unknown event "no_such_event"/);
    });
  });

  // Why: two guarded transitions can share source, event and target; coverage counts each by its
  // transition id, or a scenario seems to cover a guard it never took.
  it("coverage counts transitions that share source, event and target separately", async () => {
    await withWorkspace(async (root) => {
      const pair = {
        initial: "open",
        states: ["open", "shut"],
        final: ["shut"],
        events: ["close"],
        transitions: [
          { from: "open", event: "close", to: "shut", guard: "forced" },
          { from: "open", event: "close", to: "shut", guard: "asked" },
        ],
      };
      const scenario = {
        id: "T03",
        source: "test",
        title: "Closing when asked",
        instances: { d: { m: "pair" } },
        steps: [{ i: "d", e: "close", g: { forced: false, asked: true }, expect: "shut" }],
        mustHold: [],
      };
      setUp(root, JSON.stringify(scenario), ROWS, []);
      writeFileSync(join(root, "packages/tooling/sim/machines/domain-runs/pair.machine.json"), JSON.stringify(pair));
      const run = await sim("scenarios", "--root", root);
      expect(run.status, run.stdout).toBe(0);
      expect(run.stdout).toMatch(/\| pair \| 1\/2 \|\n/);
    });
  });

  // Why: only the simulator's own rejection of this event in this state proves the step; a message
  // that merely contains the words (here, in an unknown event's name) is a different failure.
  it("an expected rejection must name the step's state and event", async () => {
    await withWorkspace(async (root) => {
      const tricky = '{ "i": "lt", "e": "x does not accept y", "reject": true }';
      setUp(root, readFileSync(SCENARIO, "utf8").replace('{ "i": "lt", "e": "commit", "reject": true }', tricky));
      const run = await sim("scenarios", "--root", root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/lt\(logical_turn\): !! UNEXPECTED: step 1: unknown event "x does not accept y"/);
    });
  });
});
