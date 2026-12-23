import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

function command(args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts", "project", ...args], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  return stderr.trim();
}

/** The shipped example, filled in. */
const example = () =>
  readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");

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

// Why: without this, setup under open tickets blamed Claude for a mistake in the file, and the runner stopped at its start.
test("setup refuses an effort that Claude doesn't have before it reads or changes anything else", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project-setup-")));
  t.after(() => rmSync(root, { recursive: true }));
  const logins = { FACTORY_LOGIN_ROOT: root };
  const { stdout } = spawnSync(process.execPath, ["src/main.ts", "login", "create", "laptop"], {
    cwd: new URL("../", import.meta.url),
    env: logins,
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  const file = join(root, "project.yaml");
  writeFileSync(file, example().replace(/effort: .*/, "effort: bogus"));
  const said = command(["setup", file], {
    ...logins,
    FACTORY_TOKEN: stdout.trim(),
    FACTORY_DATA_ROOT: root,
    FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
    FACTORY_CLAUDE_PROGRAM: join(root, "missing"),
    FACTORY_ACCOUNT_FILE: join(root, "missing"),
    FACTORY_HOST_ID: "mac",
    FACTORY_INSTANCE_ID: "local",
    FACTORY_WORKFLOW_BUILD: "build-1",
  });
  assert.equal(said, "The profile ID, its model or its effort isn't valid.");
});

// Why: a wrong ID was found only at the first ticket, or after minutes of starting, and the file couldn't be repaired.
test("a project file is checked by itself, before anything starts", (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "project-check-")));
  t.after(() => rmSync(folder, { recursive: true }));
  const text = example();
  const file = join(folder, "project.yaml");
  const check = (content: string) => {
    writeFileSync(file, content);
    return spawnSync(process.execPath, ["src/main.ts", "project", "check", file], {
      cwd: new URL("../", import.meta.url),
      env: {},
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
  };
  assert.deepEqual([check(text).status, check(text).stderr], [0, ""]);
  for (const [from, to, said] of [
    ["0b1c:example", "0b1c", /linear:agent:<organization ID>:<organization name>/],
    ["github:gh:github.com:octo", "github:octo", /codeHostInstanceId github:gh:<hostname>:<account>/],
    [/projectId: .*/g, "projectId: widget", /line \d+: invalid_project/],
    [
      "workType: ticket_without_validation",
      "workType: nonsense",
      /has this workType\. .*: ticket_without_validation, ticket_with_review\./,
    ],
    [
      "workType: ticket_without_validation",
      "workType: ticket",
      /needs a validator.*: ticket_without_validation, ticket_with_review\./,
    ],
  ] as const) {
    const { status, stderr } = check(text.replaceAll(from, to));
    assert.equal(status, 1);
    assert.match(stderr, said);
  }
});
