import { describe, expect, it } from "bun:test";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { standInFor } from "@acharapakha/factory-testkit-processes";

describe("processes", () => {
  // Why: a test that starts a real program is slow and depends on the machine, so none may get through.
  it("a program is answered by its stand-in, and one without a stand-in is refused", async () => {
    standInFor({ git: ({ args }) => (args[0] === "status" ? { stdout: "clean" } : { status: 1, stderr: "no" }) });
    expect(spawnSync("git", ["status"], { encoding: "utf8" }).stdout).toBe("clean");
    await expect(promisify(execFile)("git", ["push"])).rejects.toMatchObject({ code: 1, stderr: "no" });
    expect(() => spawnSync("ls", [])).toThrow(/No stand-in/);
  });
});
