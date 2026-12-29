import assert from "node:assert/strict";
import childProcess, { type ExecException, type ExecFileOptionsWithStringEncoding } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findGitHubRepositories, findGitHubRepository, type GhExec } from "../src/index.ts";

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
    settings: {
      connector: "connector-github",
      connectorInstanceId: "github:gh:github.com:octo",
      externalRepoId: "Example:Docs",
      baseRef: "release/next",
    },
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

const node = (nameWithOwner: string, change: object = {}) => ({
  nameWithOwner,
  visibility: "PRIVATE",
  isArchived: false,
  isDisabled: false,
  viewerPermission: "WRITE",
  ...change,
});
const choice = (name: string, visibility = "private") => ({ owner: "example", name, visibility });
const found = (repositories: unknown[], complete = true) => ({
  ok: true,
  hostname: "github.com",
  account: "octo",
  repositories,
  complete,
});

// Each page but the last points to the next one. `endless` also lets the last one do so.
function listing(pages: unknown[][], { endless = false, scopes = "repo", body = facts as unknown } = {}) {
  const base = cli({ body });
  const calls: string[][] = [];
  const signals = new Set<AbortSignal>();
  let page = 0;
  const exec: GhExec = async (command) => {
    const { args, options } = command;
    calls.push([...args]);
    signals.add(options.signal);
    if (!args.some((arg) => arg.includes("repositories("))) return base.exec(command);
    const nodes = pages[page++];
    const hasNextPage = endless || page < pages.length;
    const repositories = { nodes, pageInfo: { hasNextPage, endCursor: hasNextPage ? `cursor-${page}` : null } };
    return (
      headers.replace("Content-Type:", `X-OAuth-Scopes: ${scopes}\r\nContent-Type:`) +
      JSON.stringify({ data: { viewer: { login: "Octo", repositories } } })
    );
  };
  return { calls, exec, signals };
}

test("all pages are listed in GitHub's order, most recently used first, under one time limit", async () => {
  const { calls, exec, signals } = listing([
    [node("example/new", { visibility: "PUBLIC", viewerPermission: "ADMIN" })],
    [node("example/middle", { visibility: "INTERNAL", viewerPermission: "MAINTAIN" })],
    [node("example/old")],
  ]);
  assert.deepEqual(
    await findGitHubRepositories(undefined, exec),
    found([choice("new", "public"), choice("middle", "internal"), choice("old")]),
  );
  assert.equal(signals.size, 1);
  assert.equal(calls.length, 5);
  const query = calls[2]?.find((arg) => arg.startsWith("query=")) ?? "";
  assert.match(query, /affiliations: \[OWNER, COLLABORATOR, ORGANIZATION_MEMBER\]/);
  assert.match(query, /ownerAffiliations: \[OWNER, COLLABORATOR, ORGANIZATION_MEMBER\]/);
  assert.match(query, /orderBy: \{field: PUSHED_AT, direction: DESC\}/);
  assert.deepEqual(
    calls.slice(2).map((args) => args.find((arg) => arg.startsWith("after="))),
    [undefined, "after=cursor-1", "after=cursor-2"],
  );
});

test("a checkout's own repository is the one choice, without a listing", async () => {
  for (const origin of [
    "git@github.com:example/docs.git",
    "https://github.com/example/docs",
    "https://github.com/example/docs.git\n",
  ]) {
    for (const isEmpty of [false, true]) {
      const { calls, exec, signals } = listing([], { body: { ...facts, isEmpty } });
      assert.deepEqual(
        await findGitHubRepositories(origin, exec),
        found([{ owner: "Example", name: "Docs", visibility: "private" }]),
        origin,
      );
      assert.equal(calls.length, 3);
      assert.equal(signals.size, 1);
    }
  }
});

test("a checkout without a writable GitHub repository gets the list instead", async () => {
  for (const body of [{ ...facts, viewerPermission: "READ" }, { ...facts, isArchived: true }, null]) {
    const { exec, calls } = listing([[node("example/other")]], { body });
    const result = await findGitHubRepositories("git@github.com:example/docs.git", exec);
    // A null repository without GitHub's NOT_FOUND error is no readable answer.
    assert.deepEqual(result, body === null ? failed : found([choice("other")]));
    assert.equal(calls.length, body === null ? 3 : 4);
  }
  for (const origin of ["git@other.example:example/docs.git", "https://other.example/example/docs", "example/docs"]) {
    const { exec, calls } = listing([[node("example/other")]]);
    assert.deepEqual(await findGitHubRepositories(origin, exec), found([choice("other")]), origin);
    assert.equal(calls.length, 3);
  }
});

test("read-only, archived and disabled repositories and those beyond the token's scope are left out", async () => {
  const nodes = [
    node("example/read", { viewerPermission: "READ" }),
    node("example/triage", { viewerPermission: "TRIAGE" }),
    node("example/none", { viewerPermission: null }),
    node("example/archived", { isArchived: true }),
    node("example/disabled", { isDisabled: true }),
    node("example/private"),
    node("example/public", { visibility: "PUBLIC" }),
  ];
  assert.deepEqual(
    await findGitHubRepositories(undefined, listing([nodes]).exec),
    found([choice("private"), choice("public", "public")]),
  );
  assert.deepEqual(
    await findGitHubRepositories(undefined, listing([nodes], { scopes: "public_repo" }).exec),
    found([choice("public", "public")]),
  );
});

test("the list is incomplete after five pages, or when it moved between two pages", async () => {
  const pages = [1, 2, 3, 4, 5, 6].map((number) => [node(`example/${number}`)]);
  const long = listing(pages, { endless: true });
  assert.deepEqual(
    await findGitHubRepositories(undefined, long.exec),
    found(
      ["1", "2", "3", "4", "5"].map((name) => choice(name)),
      false,
    ),
  );
  assert.equal(long.calls.length, 7);
  assert.deepEqual(
    await findGitHubRepositories(undefined, listing(pages.slice(0, 5)).exec),
    found(["1", "2", "3", "4", "5"].map((name) => choice(name))),
  );
  const moved = listing([[node("example/a")], [node("example/a"), node("example/b")]]);
  assert.deepEqual(await findGitHubRepositories(undefined, moved.exec), found([choice("a"), choice("b")], false));
});

test("a missing login or an unreadable answer gives no list", async () => {
  for (const origin of [undefined, "git@github.com:example/docs.git"]) {
    const { exec, calls } = cli({ accounts: [] });
    assert.deepEqual(await findGitHubRepositories(origin, exec), failed);
    assert.equal(calls.length, 1);
    const none: GhExec = async () => Promise.reject({ code: "ENOENT" });
    assert.deepEqual(await findGitHubRepositories(origin, none), failed);
  }
  for (const bad of [null, {}, node("bad/name/extra"), node("example/a", { visibility: "SECRET" })]) {
    const { exec } = listing([[node("example/good")], [bad]]);
    assert.deepEqual(await findGitHubRepositories(undefined, exec), failed, JSON.stringify(bad));
  }
  const reply = (body: unknown): GhExec => {
    const { exec } = cli();
    return async (command) => (command.args[1] === "graphql" ? headers + JSON.stringify(body) : await exec(command));
  };
  const repositories = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
  for (const body of [
    { data: { viewer: { login: "other", repositories } } },
    { data: { viewer: { login: "Octo", repositories } }, errors: [{}] },
    { data: { viewer: { login: "Octo", repositories: { ...repositories, pageInfo: { hasNextPage: true } } } } },
    { data: { viewer: { login: "Octo" } } },
  ])
    assert.deepEqual(await findGitHubRepositories(undefined, reply(body)), failed, JSON.stringify(body));
});
