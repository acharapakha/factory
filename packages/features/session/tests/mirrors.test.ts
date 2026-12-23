import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { removeMirrors } from "../src/activities/host/index.ts";

// Why: this deletes folders on the owner's machine, so it must take the named mirrors and nothing else.
test("only the named mirrors are deleted, and never outside their folder", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "mirrors-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "root");
  const at = (...path: string[]) => join(base, ...path);
  for (const folder of ["root/one.git", "root/two.git", "outside.git", "linked"]) {
    mkdirSync(at(folder), { recursive: true });
    writeFileSync(at(folder, "HEAD"), "ref");
  }
  symlinkSync(at("linked"), join(root, "link.git"));

  await removeMirrors(root, ["one", "link"]);
  await removeMirrors(root, ["one", "link"]);
  assert.deepEqual(
    ["root/one.git", "root/link.git", "root/two.git/HEAD", "linked/HEAD"].map((path) => existsSync(at(path))),
    [false, false, true, true],
  );
  // One bad name refuses the whole call before anything is deleted.
  for (const bad of ["../outside", "a/../../outside", "", ".."])
    await assert.rejects(removeMirrors(root, ["two", bad]), /Not a journal ID/);
  await assert.rejects(removeMirrors("root", ["two"]), /absolute/);
  assert.ok(existsSync(at("root/two.git/HEAD")) && existsSync(at("outside.git/HEAD")));
});
