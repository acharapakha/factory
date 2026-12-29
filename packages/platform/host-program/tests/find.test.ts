import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProgram } from "@acharapakha/factory-platform/host-program";

describe("find", () => {
  const makeFixture = () => mkdtempSync(join(tmpdir(), "find-program-"));
  let root: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    root = makeFixture();
    closeFixture = () => rmSync(root, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Why: a broken or foreign file early in PATH would hide the program that works, or start one that others can change.
  it("the first program in PATH that this user can start and others can't change is taken", () => {
    const put = (folder: string, mode: number) => {
      mkdirSync(join(root, folder));
      writeFileSync(join(root, folder, "tool"), "#!/bin/sh\n");
      chmodSync(join(root, folder, "tool"), mode);
      return join(root, folder);
    };
    // A file that only the group may start doesn't help its owner. Root may start it all the same.
    const group = process.getuid?.() === 0 ? [] : [put("group", 0o610)];
    const folders = [put("plain", 0o600), ...group, put("open", 0o777), put("good", 0o700)];
    expect(findProgram("tool", { PATH: folders.join(":") })).toBe(join(root, "good", "tool"));
  });
});
