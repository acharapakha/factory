import assert from "node:assert/strict";
import { test } from "node:test";
import { findGitHubRepository, type GhExec } from "../src/index.ts";

const active = { host: "github.com", active: true, state: "success", login: "octo" };
const repository = "example/docs";
const facts = { full_name: "Example/Docs", default_branch: "release/next", permissions: { pull: true, push: true } };
const headers = "HTTP/2.0 200 OK\nContent-Type: application/json\r\n\r\n";
const failed = { ok: false, code: "github_login" } as const;

function cli({
  accounts = [{ ...active, active: false, login: "other" }, active],
  body = facts,
  branches = [{ commit: { sha: "1".repeat(40) } }],
  login = "Octo",
}: {
  accounts?: unknown;
  body?: unknown;
  branches?: unknown;
  login?: string;
} = {}) {
  const calls: string[][] = [];
  const exec: GhExec = async ({ args }) => {
    calls.push([...args]);
    switch (args[1]) {
      case "status":
        return JSON.stringify(accounts);
      case "repos/example/docs":
        return headers + JSON.stringify(body);
      case "repos/example/docs/branches?per_page=1":
        return JSON.stringify(branches);
      case "user":
        return JSON.stringify({ login });
      default:
        throw new Error("unexpected command");
    }
  };
  return { calls, exec };
}

test("the active GitHub account and default branch come from checked CLI reads without requesting a token", async () => {
  const { calls, exec } = cli();
  assert.deepEqual(await findGitHubRepository("https://github.com/example/docs", exec), {
    ok: true,
    hostname: "github.com",
    account: "octo",
    repo: { owner: "example", name: "docs" },
    baseBranch: "release/next",
  });
  assert.deepEqual(calls, [
    [
      "auth",
      "status",
      "--json",
      "hosts",
      "--jq",
      '.hosts["github.com"] | map({host, active, state, login})',
      "--hostname",
      "github.com",
    ],
    ["api", "repos/example/docs", "--include", "--hostname", "github.com"],
    ["api", "repos/example/docs/branches?per_page=1", "--hostname", "github.com"],
    ["api", "user", "--jq", "{login}", "--hostname", "github.com"],
  ]);
});

test("no active account, two, malformed status or an account change cannot select a login", async () => {
  for (const accounts of [
    [],
    [active, active],
    [{ ...active, active: false }],
    [{ ...active, active: "true" }],
    [{ ...active, state: "error" }],
    [{ ...active, host: "other" }],
    [{ ...active, login: "a/b" }],
    [{ ...active, extra: "private" }],
    [active, null],
  ]) {
    const { exec, calls } = cli({ accounts });
    assert.deepEqual(await findGitHubRepository(repository, exec), failed);
    assert.equal(calls.length, 1);
  }
  assert.deepEqual(await findGitHubRepository(repository, cli({ login: "changed" }).exec), failed);
});

test("empty repositories and read-only access give distinct refusals, even with a default branch name", async () => {
  const empty = { ok: false, code: "repository_empty" };
  assert.deepEqual(await findGitHubRepository(repository, cli({ branches: [] }).exec), empty);
  assert.deepEqual(
    await findGitHubRepository(repository, cli({ body: { ...facts, default_branch: null } }).exec),
    empty,
  );
  const limited: GhExec = async (command) =>
    (await cli().exec(command)).replace("Content-Type:", "X-OAuth-Scopes: read:org\r\nContent-Type:");
  assert.deepEqual(await findGitHubRepository(repository, limited), { ok: false, code: "no_push_access" });
  const body = { ...facts, permissions: { pull: true, push: false } };
  assert.deepEqual(await findGitHubRepository(repository, cli({ body }).exec), { ok: false, code: "no_push_access" });
});

test("only the requested repository is read and a missing repository is distinct from malformed replies", async () => {
  const missing = { ok: false, code: "repository_not_found" };
  const { calls, exec } = cli();
  for (const input of ["https://other.example/example/docs", "example/docs?x", "example/..", "a/b/c"])
    assert.deepEqual(await findGitHubRepository(input, exec), missing);
  assert.deepEqual(calls, []);
  const gone: GhExec = (command) =>
    command.args[0] === "auth" ? exec(command) : Promise.reject({ status: "404", stderr: "private" });
  assert.deepEqual(await findGitHubRepository(repository, gone), missing);
  for (const change of [
    { full_name: "other/docs" },
    { default_branch: "bad..ref" },
    { permissions: { pull: true, push: "false" } },
  ])
    assert.deepEqual(await findGitHubRepository(repository, cli({ body: { ...facts, ...change } }).exec), failed);
  assert.deepEqual(await findGitHubRepository(repository, cli({ branches: [{}] }).exec), failed);
  assert.deepEqual(await findGitHubRepository(repository, async () => "private"), failed);
});
