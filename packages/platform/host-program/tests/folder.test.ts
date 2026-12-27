// What the connectors' own tests can't show of the folder: they meet the rest through their ports.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRunFolder, HostProblem, openTurn, removeFolder } from "@acharapakha/factory-platform/host-program";

// Why: whatever goes wrong with the rest, the run token must not stay on the disk.
test("the file with the token goes before the rest is tried", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "host-program-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const tokenFile = join(folder, "token");
  writeFileSync(tokenFile, "token");
  // No system takes this path, so its removal fails before it touches anything.
  await assert.rejects(
    removeFolder({ root: `${folder}\0`, tokenFile }),
    (error) => error instanceof HostProblem && error.reason === "run_folder_left_behind",
  );
  assert.equal(existsSync(tokenFile), false);
});

// A close may be repeated after the owner has made the folder removable again.
test("a turn retries folder removal once for concurrent closes", async (t) => {
  const parent = mkdtempSync(join(tmpdir(), "host-program-"));
  const root = join(parent, "turn");
  t.after(() => {
    chmodSync(parent, 0o700);
    rmSync(parent, { recursive: true, force: true });
  });
  const handle = openTurn({
    async prepare(_, keep) {
      const folder = await createRunFolder(root, {});
      keep(folder);
      chmodSync(parent, 0o500);
      return { command: { path: "/usr/bin/true", args: [], env: {}, cwd: folder.cwd }, program: null };
    },
    format: () => "",
    async *read(reading) {
      reading.started();
      yield* reading.running.output;
      reading.finished();
      return { type: "turn.completed", stopReason: "end" } as const;
    },
  });
  const events = handle.turn({ sequence: 1, batch: "", objective: { text: "go" }, messages: [], possiblySeen: false });
  assert.deepEqual((await events.next()).value, {
    type: "error",
    errorClass: "fatal",
    detail: "run_folder_left_behind",
  });
  await assert.rejects(handle.close(), { reason: "run_folder_left_behind" });
  chmodSync(parent, 0o700);
  const retry = handle.close();
  const concurrent = handle.close();
  await Promise.all([retry, concurrent]);
  assert.equal(retry, concurrent);
  assert.ok(!existsSync(root));
  mkdirSync(root);
  await handle.close();
  assert.ok(existsSync(root));
});
