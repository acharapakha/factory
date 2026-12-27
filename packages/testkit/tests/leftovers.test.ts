import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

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
  test(`nothing that a test started is left once a kill ends ${killed}`, async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "leftovers-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, "pids");
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const runner = spawn(process.execPath, ["--test", join(import.meta.dirname, "fixtures/leaves-programs.ts")], {
      env: { ...env, PIDS: file },
      stdio: "ignore",
    });
    let pids: number[] = [];
    t.after(() => {
      runner.kill("SIGKILL");
      for (const pid of pids.filter(alive)) process.kill(pid, "SIGKILL");
    });
    const read = () => (existsSync(file) ? readFileSync(file, "utf8").split(" ").map(Number) : []);
    assert.ok(await until(() => read().length === 3));
    pids = read();
    assert.ok(pids.every(alive));
    const [own = 0, launcher = 0] = pids;
    if (killed === "only the runner") runner.kill("SIGKILL");
    else {
      if (killed.startsWith("the launcher")) process.kill(launcher, "SIGKILL");
      process.kill(own, "SIGKILL");
    }
    assert.ok(await until(() => !pids.some(alive)), `left: ${pids.filter(alive)}`);
  });
