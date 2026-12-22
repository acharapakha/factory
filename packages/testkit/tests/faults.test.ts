import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { FAULT_POINTS, type FaultPointName, faultPoint, startFaults } from "@acharapakha/factory-testkit";

const saved = { NODE_ENV: process.env.NODE_ENV, FACTORY_FAULTS: process.env.FACTORY_FAULTS };

function setEnv(nodeEnv: string | undefined, faults: string | undefined): void {
  if (nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnv;
  if (faults === undefined) delete process.env.FACTORY_FAULTS;
  else process.env.FACTORY_FAULTS = faults;
}

afterEach(() => {
  setEnv(undefined, undefined);
  startFaults();
  setEnv(saved.NODE_ENV, saved.FACTORY_FAULTS);
});

const point: FaultPointName = "commit-turn.before-commit";

// Why: a misspelt point would otherwise arm nothing, and a crash fixture would pass without ever crashing.
test("start fails when FACTORY_FAULTS names no registered point", () => {
  for (const value of ["commit-turn.before-comit", "", `${point},${point}`]) {
    setEnv("test", value);
    assert.throws(() => startFaults({ onTrigger: () => undefined }), /FACTORY_FAULTS/);
  }
});

// Why: fault injection must be impossible in production; any environment other than test refuses to arm.
test("start refuses FACTORY_FAULTS outside NODE_ENV=test, and nothing triggers", () => {
  for (const nodeEnv of ["production", "Production", undefined, "development"]) {
    setEnv(nodeEnv, point);
    const fired: string[] = [];
    assert.throws(() => startFaults({ onTrigger: (name) => fired.push(name) }), /NODE_ENV/);
    faultPoint(point);
    assert.deepEqual(fired, [], `NODE_ENV=${String(nodeEnv)}`);
  }
});

// Why: a point armed under test must not fire once the process is switched to production.
test("an armed point does not trigger once NODE_ENV becomes production", () => {
  setEnv("test", point);
  const fired: string[] = [];
  startFaults({ onTrigger: (name) => fired.push(name) });
  process.env.NODE_ENV = "production";
  faultPoint(point);
  assert.deepEqual(fired, []);
});

// Why: the crash suite kills the process at the named point exactly once; other points stay inert.
test("a registered point triggers once, and only that point", () => {
  setEnv("test", point);
  const fired: string[] = [];
  startFaults({ onTrigger: (name) => fired.push(name) });
  for (const name of FAULT_POINTS) faultPoint(name);
  faultPoint(point);
  assert.deepEqual(fired, [point]);
});

// Why: without FACTORY_FAULTS, every point is a no-op, so production code may call them freely.
test("with FACTORY_FAULTS unset, start succeeds and no point triggers", () => {
  setEnv("production", undefined);
  const fired: string[] = [];
  startFaults({ onTrigger: (name) => fired.push(name) });
  for (const name of FAULT_POINTS) faultPoint(name);
  assert.deepEqual(fired, []);
});

// Why: the default action is what the crash suite relies on: the process dies by SIGKILL at the point.
test("by default, the triggered point kills the process with SIGKILL", () => {
  const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const script = [
    'import { faultPoint, startFaults } from "@acharapakha/factory-testkit";',
    "startFaults();",
    'console.log("armed");',
    `faultPoint(${JSON.stringify(point)});`,
    'console.log("survived");',
  ].join("\n");
  const run = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: packageDir,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "test", FACTORY_FAULTS: point },
  });
  assert.equal(run.signal, "SIGKILL", run.stderr);
  assert.equal(run.stdout, "armed\n");
});
