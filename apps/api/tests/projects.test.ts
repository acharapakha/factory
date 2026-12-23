import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function command(args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts", "project", ...args], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  return stderr.trim();
}

// Why: the operator has only this text to go by, and it must never quote a login or start the service instead.
test("the project command names what is missing and refuses what it can't do", () => {
  assert.equal(command([]), "Use: project setup <file>");
  assert.equal(command(["delete", "x"]), "Archiving or deleting a project isn't supported yet.");
  assert.equal(command(["setup", "missing.yaml"]), "Can't read the project file as UTF-8 text.");
  assert.equal(command(["setup", "package.json"]), "Set FACTORY_TOKEN.");
  const wrong = command(["setup", "package.json"], { FACTORY_TOKEN: "synthetic_canary" });
  assert.match(wrong, /^FACTORY_TOKEN is no valid login/);
  assert.ok(!wrong.includes("synthetic_canary"));
});
