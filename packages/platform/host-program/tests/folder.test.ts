// What the connectors' own tests can't show of the folder: they meet the rest through their ports.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { HostProblem, removeFolder } from "@acharapakha/factory-platform/host-program";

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
