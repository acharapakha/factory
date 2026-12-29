import { describe, expect, it } from "bun:test";
import { FAULT_POINTS, type FaultPointName } from "@acharapakha/factory-platform/fault-hook";
import { faultStarter } from "@acharapakha/factory-testkit";

interface Outcome {
  readonly lines: readonly string[];
  readonly signal: NodeJS.Signals | null;
}

function runScenario(env: NodeJS.ProcessEnv, steps: readonly string[]): Outcome {
  const lines: string[] = [];
  const scenarioEnv = { ...env };
  let hit: (name: FaultPointName) => void = () => {};
  const killed = new Error("SIGKILL");
  const scenarioPid = 123;
  const start = faultStarter(
    scenarioEnv,
    (handler) => {
      hit = handler;
    },
    {
      pid: scenarioPid,
      kill(pid, signal) {
        expect(pid).toBe(scenarioPid);
        expect(signal).toBe("SIGKILL");
        throw killed;
      },
    },
  );

  try {
    for (const step of steps) {
      if (step === "start" || step === "start-kill") {
        try {
          if (step === "start") start({ onTrigger: (name) => lines.push(`fired ${name}`) });
          else start();
          lines.push("started");
        } catch (error) {
          lines.push(`refused: ${error instanceof Error ? error.message : String(error)}`);
        }
      } else if (step === "hit-all") {
        for (const point of FAULT_POINTS) hit(point);
      } else if (step.startsWith("hit:")) {
        const point = FAULT_POINTS.find((name) => name === step.slice(4));
        if (point === undefined) throw new Error(`Unknown point in ${step}`);
        hit(point);
      } else if (step.startsWith("env:")) {
        const value = step.slice(4);
        if (value === "-") delete scenarioEnv.NODE_ENV;
        else scenarioEnv.NODE_ENV = value;
      } else throw new Error(`Unknown step ${step}`);
    }
    lines.push("exited");
    return { lines, signal: null };
  } catch (error) {
    if (error !== killed) throw error;
    return { lines, signal: "SIGKILL" };
  }
}

const refusedFor = (outcome: Outcome, pattern: RegExp): void => {
  expect(outcome.lines[0] ?? "").toMatch(/^refused: /);
  expect(outcome.lines[0] ?? "").toMatch(pattern);
};

describe("faults", () => {
  // Why: the crash suite arms each point by name; each must trigger once, on first reach, and no other point may.
  it("each registered point, once armed, triggers once and alone", () => {
    const outcomes = FAULT_POINTS.map((point) =>
      runScenario({ NODE_ENV: "test", FACTORY_FAULTS: point }, ["start", "hit-all", "hit-all"]),
    );
    outcomes.forEach((outcome, i) => {
      expect(outcome.lines).toStrictEqual(["started", `fired ${FAULT_POINTS[i]}`, "exited"]);
    });
  });

  // Why: a misspelt or decorated name would arm nothing and a crash fixture would pass without crashing.
  it("start fails when FACTORY_FAULTS is not exactly one registered name", () => {
    const values = [
      "commit-turn.before-comit",
      "",
      " commit-turn.before-commit",
      "commit-turn.before-commit\n",
      "COMMIT-TURN.BEFORE-COMMIT",
      "commit-turn.before-commit,commit-turn.after-commit",
    ];
    const outcomes = values.map((value) =>
      runScenario({ NODE_ENV: "test", FACTORY_FAULTS: value }, ["start", "hit-all"]),
    );
    for (const outcome of outcomes) {
      refusedFor(outcome, /names no registered fault point/);
      expect(outcome.lines.slice(1)).toStrictEqual(["exited"]);
    }
  });

  // Why: outside NODE_ENV=test, exactly, a set FACTORY_FAULTS refuses the start and arms nothing.
  it("start refuses FACTORY_FAULTS unless NODE_ENV is exactly test", () => {
    const nodeEnvs: readonly (string | undefined)[] = [
      "production",
      "Production",
      "TEST",
      " test",
      "test ",
      "development",
      undefined,
    ];
    const outcomes = nodeEnvs.map((nodeEnv) =>
      runScenario(
        nodeEnv === undefined
          ? { FACTORY_FAULTS: "commit-turn.before-commit" }
          : { NODE_ENV: nodeEnv, FACTORY_FAULTS: "commit-turn.before-commit" },
        ["start", "env:test", "hit-all"],
      ),
    );
    for (const outcome of outcomes) {
      refusedFor(outcome, /NODE_ENV/);
      expect(outcome.lines.slice(1)).toStrictEqual(["exited"]);
    }
  });

  // Why: a point reached while NODE_ENV is not test disarms for good, so switching back cannot revive it.
  it("an armed point reached outside NODE_ENV=test never triggers, even after test returns", () => {
    for (const away of ["production", "-"]) {
      const outcome = runScenario({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
        "start",
        `env:${away}`,
        "hit:commit-turn.before-commit",
        "env:test",
        "hit:commit-turn.before-commit",
      ]);
      expect(outcome.lines, `away=${away}`).toStrictEqual(["started", "exited"]);
    }
  });

  // Why: start runs once per process; a second call must not re-arm a consumed point.
  it("a second start is refused and does not re-arm", () => {
    const outcome = runScenario({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
      "start",
      "hit:commit-turn.before-commit",
      "start",
      "hit:commit-turn.before-commit",
    ]);
    expect(outcome.lines[0]).toBe("started");
    expect(outcome.lines[1]).toBe("fired commit-turn.before-commit");
    expect(outcome.lines[2] ?? "").toMatch(/^refused: .*once/);
    expect(outcome.lines[3]).toBe("exited");
  });

  // Why: with FACTORY_FAULTS unset, start succeeds in any environment and every point stays inert.
  it("with FACTORY_FAULTS unset, start succeeds and nothing triggers", () => {
    const outcome = runScenario({ NODE_ENV: "production" }, ["start", "hit-all"]);
    expect(outcome.lines).toStrictEqual(["started", "exited"]);
  });

  // Why: the crash suite relies on the default action: the process dies by SIGKILL at the point.
  it("by default, the triggered point kills the process with SIGKILL", () => {
    const outcome = runScenario({ NODE_ENV: "test", FACTORY_FAULTS: "commit-turn.before-commit" }, [
      "start-kill",
      "hit:commit-turn.after-commit",
      "hit:commit-turn.before-commit",
    ]);
    expect(outcome).toStrictEqual({ lines: ["started"], signal: "SIGKILL" });
  });
});
