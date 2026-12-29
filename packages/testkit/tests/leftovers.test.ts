import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import "../src/leftovers.ts";

function alive(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function until(holds: () => boolean) {
  for (let i = 0; i < 200 && !holds(); i++) await pause(50);
  return holds();
}

// Why: a killed run can't clean up, and its programs would keep their ports and memory for days.
for (const killed of ["the test's process", "only the runner", "the launcher, then the test's process"])
  test(`nothing that a test started is left once a kill ends ${killed}`, async () => {
    const folder = mkdtempSync(join(tmpdir(), "leftovers-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, "pids");
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const runner = spawn(process.execPath, ["--test", join(import.meta.dirname, "fixtures/leaves-programs.ts")], {
      env: { ...env, PIDS: file },
      stdio: "ignore",
    });
    let pids: number[] = [];
    onTestFinished(() => {
      runner.kill("SIGKILL");
      for (const pid of pids.filter(alive)) process.kill(pid, "SIGKILL");
    });
    if (!(await until(() => existsSync(file) && readFileSync(file, "utf8").endsWith("]")))) expect.unreachable();
    const started: number[] = JSON.parse(readFileSync(file, "utf8"));
    // Zero would be this test's own group.
    if (!(started.length === 4 && started.every((pid) => pid > 1 && alive(pid)))) expect.unreachable();
    pids = started;
    const [own, launcher, helper] = pids;
    if (!(own && launcher)) expect.unreachable();
    if (killed === "only the runner") runner.kill("SIGKILL");
    else {
      if (killed.startsWith("the launcher")) process.kill(launcher, "SIGKILL");
      process.kill(own, "SIGKILL");
    }
    // The test saw this launcher end, so its group is no longer the test's to stop.
    const ends = pids.filter((pid) => pid !== helper || !killed.startsWith("the launcher"));
    if (!(await until(() => !ends.some(alive)))) expect.unreachable(`left: ${ends.filter(alive)}`);
  });
