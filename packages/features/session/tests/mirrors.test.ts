import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeMirrors } from "../src/activities/host/index.ts";

describe("mirrors", () => {
  const makeFixture = () => mkdtempSync(join(tmpdir(), "mirrors-"));
  let base: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    base = makeFixture();
    closeFixture = () => rmSync(base, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Why: this deletes folders on the owner's machine, so it must take the named mirrors and nothing else.
  it("only the named mirrors are deleted, and never outside their folder", async () => {
    const root = join(base, "root");
    const at = (...path: string[]) => join(base, ...path);
    for (const folder of ["root/one.git", "root/two.git", "outside.git", "linked"]) {
      mkdirSync(at(folder), { recursive: true });
      writeFileSync(at(folder, "HEAD"), "ref");
    }
    symlinkSync(at("linked"), join(root, "link.git"));

    await removeMirrors(root, ["one", "link"]);
    await removeMirrors(root, ["one", "link"]);
    expect(
      ["root/one.git", "root/link.git", "root/two.git/HEAD", "linked/HEAD"].map((path) => existsSync(at(path))),
    ).toStrictEqual([false, false, true, true]);
    // One bad name refuses the whole call before anything is deleted.
    for (const bad of ["../outside", "a/../../outside", "", ".."])
      await expect(removeMirrors(root, ["two", bad])).rejects.toThrow(/Not a journal ID/);
    await expect(removeMirrors("root", ["two"])).rejects.toThrow(/absolute/);
    expect(existsSync(at("root/two.git/HEAD")) && existsSync(at("outside.git/HEAD"))).toBeTruthy();
  });
});
