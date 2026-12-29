import { describe, expect, it, spyOn } from "bun:test";
import { channel } from "node:diagnostics_channel";
import { EventEmitter } from "node:events";
import { runInNewContext } from "node:vm";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";

const guard = Promise.withResolvers<Call>();
standInFor({
  sh(call) {
    expect(call.args).toEqual(["-c", expect.any(String)]);
    expect(call.cwd).toBe("/");
    expect(call.env).toEqual({ PATH: "/usr/bin:/bin" });
    guard.resolve(call);
    return new Promise(() => {});
  },
});

let nextPid = 100_000;
function startLauncher() {
  const launcher = Object.assign(new EventEmitter(), { pid: ++nextPid });
  channel("child_process").publish({ process: launcher });
  launcher.emit("spawn");
  return launcher;
}

async function loadLeftovers() {
  const originalContext = process.env.NODE_TEST_CONTEXT;
  const interval = globalThis.setInterval;
  const ticks: (() => void)[] = [];
  try {
    Object.defineProperty(globalThis, "setInterval", {
      value(tick: () => void) {
        ticks.push(tick);
        return { unref() {} };
      },
    });
    process.env.NODE_TEST_CONTEXT = "child";
    const { endsWithTest } = await import("../src/leftovers.ts");
    return { endsWithTest, ticks, parent: process.ppid };
  } finally {
    globalThis.setInterval = interval;
    if (originalContext === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = originalContext;
  }
}

const { endsWithTest, ticks: runnerTicks, parent } = await loadLeftovers();

function endRunner() {
  const originalParent = Object.getOwnPropertyDescriptor(process, "ppid");
  const kill = spyOn(process, "kill").mockReturnValue(true);
  try {
    expect(runnerTicks).toHaveLength(1);
    Object.defineProperty(process, "ppid", { configurable: true, get: () => parent });
    for (const tick of runnerTicks) tick();
    expect(kill).not.toHaveBeenCalled();
    Object.defineProperty(process, "ppid", { configurable: true, get: () => 1 });
    for (const tick of runnerTicks) tick();
    expect(kill.mock.calls).toEqual([[process.pid, "SIGKILL"]]);
  } finally {
    kill.mockRestore();
    if (originalParent) Object.defineProperty(process, "ppid", originalParent);
  }
}

function expectDetachedProgramToEnd() {
  const pid = process.pid + 1;
  let ownerAlive = true;
  const signals: [number, number | string][] = [];
  const ticks: (() => void)[] = [];
  runInNewContext(endsWithTest, {
    process: {
      pid,
      kill(target: number, signal: number | string) {
        signals.push([target, signal]);
        if (target === process.pid && signal === 0 && !ownerAlive) throw new Error("ESRCH");
      },
    },
    setInterval(tick: () => void) {
      ticks.push(tick);
      return { unref() {} };
    },
  });
  expect(ticks).toHaveLength(1);
  for (const tick of ticks) tick();
  expect(signals).toEqual([[process.pid, 0]]);
  ownerAlive = false;
  for (const tick of ticks) tick();
  expect(signals).toEqual([
    [process.pid, 0],
    [process.pid, 0],
    [pid, "SIGKILL"],
  ]);
}

describe("leftovers", () => {
  // Why: a killed run can't clean up, and its programs would keep their ports and memory for days.
  for (const killed of ["the test's process", "only the runner", "the launcher, then the test's process"])
    it(`nothing that a test started is left once a kill ends ${killed}`, async () => {
      const launcher = startLauncher();
      const call = await guard.promise;
      expect(launcher.pid).toBeGreaterThan(1);
      const registration = `+ ${launcher.pid}\n`;
      expect(call.input.endsWith(registration)).toBe(true);
      if (killed === "only the runner") endRunner();
      if (killed.startsWith("the launcher")) {
        launcher.emit("exit", null, "SIGKILL");
        expect(call.input.endsWith(`${registration}- ${launcher.pid}\n`)).toBe(true);
      } else {
        expect(call.input).not.toContain(`- ${launcher.pid}\n`);
      }
      expectDetachedProgramToEnd();
    });
});
