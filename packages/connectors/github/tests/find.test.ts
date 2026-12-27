import assert from "node:assert/strict";
import childProcess, { type ExecException, type ExecFileOptionsWithStringEncoding } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findGitHubRepository, type GhExec } from "../src/index.ts";

const active = { host: "github.com", active: true, state: "success", login: "octo" };
const repository = "example/docs";
const facts = {
  nameWithOwner: "Example/Docs",
  isArchived: false,
  isDisabled: false,
  isEmpty: false,
  visibility: "PRIVATE",
  viewerPermission: "WRITE",
  defaultBranchRef: { name: "release/next", target: { oid: "1".repeat(40) } },
};
const headers = "HTTP/2.0 200 OK\nContent-Type: application/json\r\n\r\n";
const failed = { ok: false, code: "github_login" } as const;
const missing = { ok: false, code: "repository_not_found" } as const;
const readOnly = { ok: false, code: "no_push_access" } as const;

function cli({
  accounts = [{ ...active, active: false, login: "other" }, active],
  body = facts,
  login = "Octo",
}: {
  accounts?: unknown;
  body?: unknown;
  login?: string;
} = {}) {
  const calls: string[][] = [];
  const exec: GhExec = async ({ args }) => {
    calls.push([...args]);
    switch (args[1]) {
      case "status":
        return JSON.stringify(accounts);
      case "graphql":
        return headers + JSON.stringify({ data: { viewer: { login }, repository: body } });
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
    repo: { owner: "Example", name: "Docs" },
    baseBranch: "release/next",
  });
  assert.deepEqual(calls.slice(0, 2), [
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
    ["api", "user", "--jq", "{login}", "--hostname", "github.com"],
  ]);
  assert.equal(calls.length, 3);
  const [api, endpoint, include, queryFlag, query, ...args] = calls[2] ?? [];
  assert.deepEqual([api, endpoint, include, queryFlag], ["api", "graphql", "--include", "-f"]);
  assert.match(query ?? "", /repository\(owner: \$owner, name: \$name, followRenames: false\)/);
  assert.deepEqual(args, ["-f", "owner=example", "-f", "name=docs", "--hostname", "github.com"]);
});

test("pasted repository addresses with one .git suffix and slash identify the same repository", async () => {
  for (const address of ["example/docs.git", "example/docs/", "https://github.com/example/docs.GIT/"]) {
    const { exec, calls } = cli();
    assert.equal((await findGitHubRepository(address, exec)).ok, true, address);
    assert.ok(calls[2]?.includes("name=docs"), address);
  }
});

test("project-file repository IDs are checked before the CLI is called", async () => {
  const { calls, exec } = cli();
  assert.deepEqual(await findGitHubRepository(`${"a".repeat(39)}/${"b".repeat(89)}`, exec), missing);
  assert.deepEqual(calls, []);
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
  const changed = cli({ login: "changed" });
  assert.deepEqual(await findGitHubRepository(repository, changed.exec), failed);
  assert.deepEqual(
    changed.calls.map((args) => args[1]),
    ["status", "user"],
  );
});

test("archived and disabled repositories are read-only even with push permission", async () => {
  for (const flag of ["isArchived", "isDisabled"]) {
    assert.deepEqual(await findGitHubRepository(repository, cli({ body: { ...facts, [flag]: true } }).exec), readOnly);
    assert.deepEqual(
      await findGitHubRepository(repository, cli({ body: { ...facts, [flag]: undefined } }).exec),
      failed,
    );
  }
});

test("empty repositories and read-only access give distinct refusals, even with a default branch name", async () => {
  const empty = { ok: false, code: "repository_empty" };
  assert.deepEqual(await findGitHubRepository(repository, cli({ body: { ...facts, isEmpty: true } }).exec), empty);
  const limited: GhExec = async (command) =>
    (await cli().exec(command)).replace("Content-Type:", "X-OAuth-Scopes: read:org\r\nContent-Type:");
  assert.deepEqual(await findGitHubRepository(repository, limited), { ok: false, code: "no_push_access" });
  const body = { ...facts, viewerPermission: "READ" };
  assert.deepEqual(await findGitHubRepository(repository, cli({ body }).exec), { ok: false, code: "no_push_access" });
});

test("only the requested repository is read and a missing repository is distinct from malformed replies", async () => {
  const { calls, exec } = cli();
  for (const input of [
    "https://other.example/example/docs",
    "example/docs?x",
    "example/..",
    "a/b/c",
    "example/docs//",
    "example/docs.git.git",
    "example-/docs",
  ])
    assert.deepEqual(await findGitHubRepository(input, exec), missing);
  assert.deepEqual(calls, []);
  assert.deepEqual(
    await findGitHubRepository(repository, cli({ body: { ...facts, nameWithOwner: "other/docs" } }).exec),
    missing,
  );
  for (const change of [
    { nameWithOwner: "bad/name/extra" },
    { defaultBranchRef: { ...facts.defaultBranchRef, name: "bad..ref" } },
    { defaultBranchRef: { ...facts.defaultBranchRef, target: {} } },
    { viewerPermission: "false" },
  ])
    assert.deepEqual(await findGitHubRepository(repository, cli({ body: { ...facts, ...change } }).exec), failed);
  assert.deepEqual(await findGitHubRepository(repository, async () => "private"), failed);
});

test("the gh subprocess distinguishes an HTTP 404 from incomplete output and a scope refusal", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "find-project-gh-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const stub = join(folder, "gh");
  const { execFile } = childProcess;
  let maxBuffer = 1024;
  t.mock.method(
    childProcess,
    "execFile",
    (
      file: string,
      args: readonly string[],
      options: ExecFileOptionsWithStringEncoding,
      callback: (error: ExecException | null, stdout: string, stderr: string) => void,
    ) => {
      assert.equal(file, "gh");
      return execFile(stub, args, { ...options, env: {}, maxBuffer }, callback);
    },
  );
  const notFound = JSON.stringify({
    data: { viewer: { login: "octo" }, repository: null },
    errors: [{ type: "NOT_FOUND", path: ["repository"] }],
  });
  for (const [output, expected, buffer] of [
    ["HTTP/2.0 404 Not Found\\nX-OAuth-Scopes: repo\\r\\n\\r\\n{}", missing, 1024],
    ["HTTP/2.0 404 Not Found\\nX-OAuth-Scopes: public_repo\\r\\n\\r\\n{}", readOnly, 1024],
    ["HTTP/2.0 404 Not Found\\n", failed, 1024],
    [`HTTP/2.0 404 Not Found\\n\\r\\n${"x".repeat(512)}`, failed, 128],
    [`HTTP/2.0 200 OK\\n\\r\\n${notFound}`, missing, 1024],
    [`HTTP/2.0 200 OK\\nX-OAuth-Scopes: public_repo\\r\\n\\r\\n${notFound}`, readOnly, 1024],
  ] as const) {
    maxBuffer = buffer;
    await writeFile(
      stub,
      `#!/bin/sh
case "$2" in
  status) printf '%s' '${JSON.stringify([active])}' ;;
  user) printf '%s' '{"login":"octo"}' ;;
  graphql) printf '${output}'; exit 1 ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o700 },
    );
    assert.deepEqual(await findGitHubRepository(repository), expected, output);
  }
});
