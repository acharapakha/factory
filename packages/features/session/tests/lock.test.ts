import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { holdHost, hostClean } from "../src/activities/host/index.ts";

// Why: two processes that work with one run would remove each other's container. A killed one can't give a lock back.
test("one process at a time holds a host folder, and a killed one holds it no longer", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "lock-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const code = `const { holdHost } = await import(${JSON.stringify(new URL("../src/activities/host/lock.ts", import.meta.url).href)});
await holdHost(${JSON.stringify(root)}, "a runner");
globalThis.gc();
console.log("held");
setInterval(() => {}, 1000);`;
  const other = spawn(process.execPath, ["--expose-gc", "--input-type=module", "-e", code], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => other.kill("SIGKILL"));
  await once(other.stdout, "data");
  assert.deepEqual(await holdHost(root, "the clean-up"), { heldBy: `a runner (process ${other.pid})` });

  const waiting = holdHost(root, "another runner", 10_000);
  other.kill("SIGKILL");
  const lock = await waiting;
  assert.ok("release" in lock);
  assert.deepEqual(await holdHost(root, "the clean-up"), { heldBy: `another runner (process ${process.pid})` });
  lock.release();
  assert.ok("release" in (await holdHost(root, "the clean-up")));
  // The lock's own files are no rest of a run.
  assert.ok(await hostClean(root));
});
