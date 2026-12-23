import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  assert.equal(command([]), "Use: project setup <file>, or project check <file>");
  assert.equal(command(["delete", "x"]), "Archiving or deleting a project isn't supported yet.");
  assert.equal(command(["setup", "missing.yaml"]), "Can't read the project file as UTF-8 text.");
  assert.equal(command(["setup", "package.json"]), "Set FACTORY_TOKEN.");
  const wrong = command(["setup", "package.json"], { FACTORY_TOKEN: "synthetic_canary" });
  assert.match(wrong, /^FACTORY_TOKEN is no valid login/);
  assert.ok(!wrong.includes("synthetic_canary"));
});

// Why: a wrong ID was found only at the first ticket, or after minutes of starting, and the file couldn't be repaired.
test("a project file is checked by itself, before anything starts", (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "project-check-")));
  t.after(() => rmSync(folder, { recursive: true }));
  const example = readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");
  const file = join(folder, "project.yaml");
  const check = (text: string) => {
    writeFileSync(file, text);
    return spawnSync(process.execPath, ["src/main.ts", "project", "check", file], {
      cwd: new URL("../", import.meta.url),
      env: {},
      encoding: "utf8",
    });
  };
  assert.deepEqual([check(example).status, check(example).stderr], [0, ""]);
  for (const [from, to, said] of [
    ["0b1c:example", "0b1c", /linear:agent:<organization ID>:<organization name>/],
    ["github:gh:github.com:octo", "github:octo", /codeHostInstanceId github:gh:<hostname>:<account>/],
    [/projectId: .*/g, "projectId: widget", /line \d+: invalid_project/],
  ] as const) {
    const { status, stderr } = check(example.replaceAll(from, to));
    assert.equal(status, 1);
    assert.match(stderr, said);
  }
});
