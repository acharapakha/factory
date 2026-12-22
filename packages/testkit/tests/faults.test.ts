import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { FAULT_POINTS } from "@acharapakha/factory-platform/fault-hook";

const scenario = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "scenario.ts");
const run = promisify(execFile);

interface Outcome {
  readonly lines: readonly string[];
  readonly signal: NodeJS.Signals | null;
}

/** Runs the scenario steps in a fresh process: start is once per process, so each case needs one. */
async function inProcess(
  env: { NODE_ENV?: string; FACTORY_FAULTS?: string },
  steps: readonly string[],
): Promise<Outcome> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.NODE_ENV;
  delete childEnv.FACTORY_FAULTS;
  Object.assign(childEnv, env);
  try {
    const { stdout } = await run(process.execPath, [scenario, ...steps], { env: childEnv });
    return { lines: stdout.trim().split("\n"), signal: null };
  } catch (error) {
    if (error instanceof Error && "signal" in error && "stdout" in error && typeof error.stdout === "string") {
      const signal = error.signal === "SIGKILL" ? "SIGKILL" : null;
      if (signal !== null) return { lines: error.stdout.trim().split("\n"), signal };
    }
    throw error;
  }
}

const refusedFor = (outcome: Outcome, pattern: RegExp): void => {
  assert.match(outcome.lines[0] ?? "", /^refused: /);
  assert.match(outcome.lines[0] ?? "", pattern);
};

// Why: the crash suite arms each point by name; each must trigger once, on first reach, and no other point may.
test("each registered point, once armed, triggers once and alone", async () => {
  const outcomes = await Promise.all(
    FAULT_POINTS.map((point) =>
      inProcess({ NODE_ENV: "test", FACTORY_FAULTS: point }, ["start", "hit-all", "hit-all"]),
    ),
  );
  outcomes.forEach((outcome, i) => {
    assert.deepEqual(outcome.lines, ["started", `fired ${FAULT_POINTS[i]}`, "exited"]);
  });
});

// Why: a misspelt or decorated name would arm nothing and a crash fixture would pass without crashing.
test("start fails when FACTORY_FAULTS is not exactly one registered name", async () => {
  const values = [
    "commit-turn.before-comit",
    "",
    " commit-turn.before-commit",
    "commit-turn.before-commit\n",
    "COMMIT-TURN.BEFORE-COMMIT",
    "commit-turn.before-commit,commit-turn.after-commit",
  ];
  const outcomes = await Promise.all(
    values.map((value) => inProcess({ NODE_ENV: "test", FACTORY_FAULTS: value }, ["start", "hit-all"])),
  );
  for (const outcome of outcomes) {
    refusedFor(outcome, /names no registered fault point/);
    assert.deepEqual(outcome.lines.slice(1), ["exited"]);
  }
});

// Why: outside NODE_ENV=test, exactly, a set FACTORY_FAULTS refuses the start and arms nothing.
test("start refuses FACTORY_FAULTS unless NODE_ENV is exactly test", async () => {
  const nodeEnvs: readonly (string | undefined)[] = [
    "production",
    "Production",
    "TEST",
    " test",
    "test ",
    "development",
    undefined,
  ];
  const outcomes = await Promise.all(
    nodeEnvs.map((nodeEnv) =>
      inProcess(
        nodeEnv === undefined
          ? { FACTORY_FAULTS: "commit-turn.before-commit" }
          : { NODE_ENV: nodeEnv, FACTORY_FAULTS: "commit-turn.before-commit" },
        ["start", "env:test", "hit-all"],
      ),
    ),
  );
  for (const outcome of outcomes) {
    refusedFor(outcome, /NODE_ENV/);
    assert.deepEqual(outcome.lines.slice(1), ["exited"]);
  }
});

// Why: a point reached while NODE_ENV is not test disarms for good, so switching back cannot revive it.
test("an armed point reached outside NODE_ENV=test never triggers, even after test returns", async () => {
  for (const away of ["production", "-"]) {
    const outcome = await inProcess({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
      "start",
      `env:${away}`,
      "hit:commit-turn.before-commit",
      "env:test",
      "hit:commit-turn.before-commit",
    ]);
    assert.deepEqual(outcome.lines, ["started", "exited"], `away=${away}`);
  }
});

// Why: start runs once per process; a second call must not re-arm a consumed point.
test("a second start is refused and does not re-arm", async () => {
  const outcome = await inProcess({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
    "start",
    "hit:commit-turn.before-commit",
    "start",
    "hit:commit-turn.before-commit",
  ]);
  assert.equal(outcome.lines[0], "started");
  assert.equal(outcome.lines[1], "fired commit-turn.before-commit");
  assert.match(outcome.lines[2] ?? "", /^refused: .*once/);
  assert.equal(outcome.lines[3], "exited");
});

// Why: with FACTORY_FAULTS unset, start succeeds in any environment and every point stays inert.
test("with FACTORY_FAULTS unset, start succeeds and nothing triggers", async () => {
  const outcome = await inProcess({ NODE_ENV: "production" }, ["start", "hit-all"]);
  assert.deepEqual(outcome.lines, ["started", "exited"]);
});

// Why: the crash suite relies on the default action: the process dies by SIGKILL at the point.
test("by default, the triggered point kills the process with SIGKILL", async () => {
  const outcome = await inProcess({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
    "start-kill",
    "hit:commit-turn.after-commit",
    "hit:commit-turn.before-commit",
  ]);
  assert.deepEqual(outcome, { lines: ["started"], signal: "SIGKILL" });
});
