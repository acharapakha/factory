import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findProgram } from "@acharapakha/factory-platform/host-program";

// Why: a broken or foreign file early in PATH would hide the program that works, or start one that others can change.
test("the first program in PATH that this user can start and others can't change is taken", (t) => {
  const root = mkdtempSync(join(tmpdir(), "find-program-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (folder: string, mode: number) => {
    mkdirSync(join(root, folder));
    writeFileSync(join(root, folder, "tool"), "#!/bin/sh\n");
    chmodSync(join(root, folder, "tool"), mode);
    return join(root, folder);
  };
  // The second one may be started by the group alone, which doesn't help its owner.
  const folders = [put("plain", 0o600), put("group", 0o610), put("open", 0o777), put("good", 0o700)];
  assert.equal(findProgram("tool", { PATH: folders.join(":") }), join(root, "good", "tool"));
});
