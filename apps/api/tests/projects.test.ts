import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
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

/** A login folder with one login, and the token of that login. */
function loggedIn(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project-login-")));
  t.after(() => rmSync(root, { recursive: true }));
  const env = { FACTORY_LOGIN_ROOT: root };
  const { status, stdout } = spawnSync(process.execPath, ["src/main.ts", "login", "create", "laptop"], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  assert.equal(status, 0);
  return { root, env, token: stdout.trim() };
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
test("the project command names what is missing and refuses what it can't do", (t) => {
  assert.equal(command([]), "Use: project setup <file>, or project check <file>");
  assert.equal(command(["delete", "x"]), "Archiving or deleting a project isn't supported yet.");
  assert.equal(command(["setup", "missing.yaml"]), "Can't read the project file as UTF-8 text.");
  assert.equal(command(["setup", "package.json"]), "Set FACTORY_TOKEN.");
  const wrong = command(["setup", "package.json"], { ...loggedIn(t).env, FACTORY_TOKEN: "synthetic_canary" });
  assert.match(wrong, /^FACTORY_TOKEN is no valid login/);
  assert.ok(!wrong.includes("synthetic_canary"));
});

// Why: a good token was called invalid when the login folder was what needed repair.
test("setup names the login folder or store, not the token, when that is what is wrong", (t) => {
  const { root, env, token } = loggedIn(t);
  const setup = (folder: Record<string, string>) =>
    command(["setup", "package.json"], { ...folder, FACTORY_TOKEN: token });
  assert.equal(setup({}), "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.");
  writeFileSync(join(root, "logins"), "{");
  assert.equal(setup(env), "Login store is damaged or missing.");
  rmSync(join(root, "logins"));
  assert.equal(setup(env), "No login exists yet. Create one with: login create <device>");
});

// Why: without this, setup under open tickets blamed Claude for a mistake in the file, and the runner stopped at its start.
test("setup refuses an effort that Claude doesn't have before it reads or changes anything else", (t) => {
  const { root, env, token } = loggedIn(t);
  const file = join(root, "project.yaml");
  writeFileSync(file, example().replace(/effort: .*/, "effort: bogus"));
  const said = command(["setup", file], {
    ...env,
    FACTORY_TOKEN: token,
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
  // A file that already worked may have a fixed 64-character ID and no binding choices.
  const legacy = review.replace("profileId: main", `profileId: ${"a".repeat(64)}`);
  for (const map of ["{}", "{ lead: { chain: [] } }"]) {
    const { status, stderr } = check(`${legacy}\n  "project.bindings.{role}": ${map}`);
    assert.equal(status, 0, stderr);
  }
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

// Why: the offline check must explain what to fix before setup reaches the host.
const review = example().replace("ticket_without_validation", "ticket_with_review");
const lead = `${review}
  "project.bindings.{role}":
    lead: { chain: [main] }`;
const reviewer = `${lead}
    validator: { chain: [second], distinct_provider_from: lead }
profiles:
  second: { provider: claude, model: test, effort: high, modelClass: review }`;
const sameProvider = reviewer.replace(", distinct_provider_from: lead", "");
const invalid = /model or its effort isn't valid/;
for (const [name, text, reason] of [
  ["primary model", review.replace(/^model: .*/m, "model: NOT_A_MODEL"), invalid],
  ["primary effort", review.replace("effort: high", "effort: turbo"), invalid],
  ["second model", sameProvider.replace("model: test", "model: NOT_A_MODEL"), invalid],
  ["second effort", sameProvider.replace("effort: high,", "effort: turbo,"), invalid],
  ["primary binding", lead.replaceAll("ticket_with_review", "ticket_without_validation"), /later version/],
  ["missing lead", reviewer.replace("    lead: { chain: [main] }", ""), /chain.*lead/],
  ["missing role", lead, /chain.*validator/],
  ["same provider", reviewer, /different providers/],
  ["inactive role", reviewer.replace("from: lead", "from: researcher"), /role.*work type/],
  ["Codex reviewer", reviewer.replace("provider: claude,", "provider: codex,"), /later version/],
] as const) {
  test(`project check explains a refused ${name}`, (t) => {
    const folder = mkdtempSync(join(tmpdir(), "project-check-"));
    t.after(() => rmSync(folder, { recursive: true }));
    const file = join(folder, "project.yaml");
    writeFileSync(file, text);
    assert.match(command(["check", file]), reason);
  });
}
