import { describe, expect, it } from "bun:test";
import {
  findGitHubProject,
  findGitHubRepositories,
  findGitHubRepository,
  type GhExec,
  ghExecutor,
} from "@acharapakha/factory-connectors/github";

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

describe("find", () => {
  it("identifies default package registries without requesting registry configuration", async () => {
    const base = cli();
    const blob = (data: string) => ({ __typename: "Blob", isTruncated: false, text: data });
    const read = async (changed: object) =>
      findGitHubProject(repository, async (command) => {
        if (!command.args.some((arg) => arg.includes("manifest: object"))) return base.exec(command);
        expect(command.args).toContain(`manifest=${facts.defaultBranchRef.target.oid}:package.json`);
        expect(command.args.some((arg) => arg.includes(".npmrc"))).toBe(false);
        const body = { nameWithOwner: facts.nameWithOwner, manifest: blob("{}"), yarn: null, ...changed };
        return headers + JSON.stringify({ data: { viewer: { login: "octo" }, repository: body } });
      });

    expect(await read({})).toMatchObject({ ok: true, packageHosts: ["registry.npmjs.org"] });
    expect(await read({ manifest: null })).toMatchObject({ ok: true, packageHosts: [] });
    const yarn = { __typename: "Blob" };
    for (const packageManager of [undefined, "yarn@1.22.22", "yarn@2.4.3", "yarn@4.6.0"]) {
      expect(await read({ yarn, manifest: blob(JSON.stringify({ packageManager })) }), packageManager).toMatchObject({
        ok: true,
        packageHosts: ["registry.yarnpkg.com"],
      });
    }
    expect(await read({ yarn, manifest: blob('{"packageManager":"pnpm@10.0.0"}') })).toMatchObject({
      ok: true,
      packageHosts: ["registry.npmjs.org"],
    });
    expect(await read({ manifest: blob("{") })).toStrictEqual({
      ok: false,
      code: "package_hosts_missing",
    });
  });

  it("the active GitHub account and default branch come from checked CLI reads without requesting a token", async () => {
    const { calls, exec } = cli();
    expect(await findGitHubRepository("https://github.com/example/docs", exec)).toStrictEqual({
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
    expect(calls.slice(0, 2)).toStrictEqual([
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
    if (calls.length !== 3) expect.unreachable();
    const [api, endpoint, include, queryFlag, query, ...args] = calls[2] ?? [];
    expect([api, endpoint, include, queryFlag]).toStrictEqual(["api", "graphql", "--include", "-f"]);
    expect(query ?? "").toMatch(/repository\(owner: \$owner, name: \$name, followRenames: false\)/);
    expect(args).toStrictEqual(["-f", "owner=example", "-f", "name=docs", "--hostname", "github.com"]);
  });

  it("pasted repository addresses with one .git suffix and slash identify the same repository", async () => {
    for (const address of ["example/docs.git", "example/docs/", "https://github.com/example/docs.GIT/"]) {
      const { exec, calls } = cli();
      expect((await findGitHubRepository(address, exec)).ok, address).toBe(true);
      if (!calls[2]?.includes("name=docs")) expect.unreachable(address);
    }
  });

  it("project-file repository IDs are checked before the CLI is called", async () => {
    const { calls, exec } = cli();
    expect(await findGitHubRepository(`${"a".repeat(39)}/${"b".repeat(89)}`, exec)).toStrictEqual(missing);
    expect(calls).toStrictEqual([]);
  });

  it("no active account, two, malformed status or an account change cannot select a login", async () => {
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
      expect(await findGitHubRepository(repository, exec)).toStrictEqual(failed);
      if (calls.length !== 1) expect.unreachable();
    }
    const changed = cli({ login: "changed" });
    expect(await findGitHubRepository(repository, changed.exec)).toStrictEqual(failed);
    expect(changed.calls.map((args) => args[1])).toStrictEqual(["status", "user"]);
  });

  it("archived and disabled repositories are read-only even with push permission", async () => {
    for (const flag of ["isArchived", "isDisabled"]) {
      expect(await findGitHubRepository(repository, cli({ body: { ...facts, [flag]: true } }).exec)).toStrictEqual(
        readOnly,
      );
      expect(await findGitHubRepository(repository, cli({ body: { ...facts, [flag]: undefined } }).exec)).toStrictEqual(
        failed,
      );
    }
  });

  it("empty repositories and read-only access give distinct refusals, even with a default branch name", async () => {
    const empty = { ok: false, code: "repository_empty" };
    expect<unknown>(
      await findGitHubRepository(repository, cli({ body: { ...facts, isEmpty: true } }).exec),
    ).toStrictEqual(empty);
    const limited: GhExec = async (command) =>
      (await cli().exec(command)).replace("Content-Type:", "X-OAuth-Scopes: read:org\r\nContent-Type:");
    expect(await findGitHubRepository(repository, limited)).toStrictEqual({ ok: false, code: "no_push_access" });
    const body = { ...facts, viewerPermission: "READ" };
    expect(await findGitHubRepository(repository, cli({ body }).exec)).toStrictEqual({
      ok: false,
      code: "no_push_access",
    });
  });

  it("only the requested repository is read and a missing repository is distinct from malformed replies", async () => {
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
      expect(await findGitHubRepository(input, exec)).toStrictEqual(missing);
    expect(calls).toStrictEqual([]);
    expect(
      await findGitHubRepository(repository, cli({ body: { ...facts, nameWithOwner: "other/docs" } }).exec),
    ).toStrictEqual(missing);
    for (const change of [
      { nameWithOwner: "bad/name/extra" },
      { defaultBranchRef: { ...facts.defaultBranchRef, name: "bad..ref" } },
      { defaultBranchRef: { ...facts.defaultBranchRef, target: {} } },
      { viewerPermission: "false" },
    ])
      expect(await findGitHubRepository(repository, cli({ body: { ...facts, ...change } }).exec)).toStrictEqual(failed);
    expect(await findGitHubRepository(repository, async () => "private")).toStrictEqual(failed);
  });

  it("the gh subprocess distinguishes an HTTP 404 from incomplete output and a scope refusal", async () => {
    const notFound = JSON.stringify({
      data: { viewer: { login: "octo" }, repository: null },
      errors: [{ type: "NOT_FOUND", path: ["repository"] }],
    });
    for (const [output, expected, buffer] of [
      ["HTTP/2.0 404 Not Found\nX-OAuth-Scopes: repo\r\n\r\n{}", missing, 1024],
      ["HTTP/2.0 404 Not Found\nX-OAuth-Scopes: public_repo\r\n\r\n{}", readOnly, 1024],
      ["HTTP/2.0 404 Not Found\n", failed, 1024],
      [`HTTP/2.0 404 Not Found\n\r\n${"x".repeat(512)}`, failed, 128],
      [`HTTP/2.0 200 OK\n\r\n${notFound}`, missing, 1024],
      [`HTTP/2.0 200 OK\nX-OAuth-Scopes: public_repo\r\n\r\n${notFound}`, readOnly, 1024],
    ] as const) {
      const exec = ghExecutor((file, args, _options, callback) => {
        expect(file).toBe("gh");
        switch (args[1]) {
          case "status":
            callback(null, JSON.stringify([active]), "");
            break;
          case "user":
            callback(null, JSON.stringify({ login: "octo" }), "");
            break;
          case "graphql":
            callback(
              { code: Buffer.byteLength(output) > buffer ? "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" : 1 },
              output.slice(0, buffer),
              "",
            );
            break;
          default:
            expect.unreachable();
        }
      });
      expect(await findGitHubRepository(repository, exec), output).toStrictEqual(expected);
    }
  });

  it("all pages are listed in GitHub's order, most recently used first, under one time limit", async () => {
    const { calls, exec, signals } = listing([
      [node("example/new", { visibility: "PUBLIC", viewerPermission: "ADMIN" })],
      [node("example/middle", { visibility: "INTERNAL", viewerPermission: "MAINTAIN" })],
      [node("example/old")],
    ]);
    expect<unknown>(await findGitHubRepositories(undefined, exec)).toStrictEqual(
      found([choice("new", "public"), choice("middle", "internal"), choice("old")]),
    );
    if (signals.size !== 1) expect.unreachable();
    if (calls.length !== 5) expect.unreachable();
    const query = calls[2]?.find((arg) => arg.startsWith("query=")) ?? "";
    expect(query).toMatch(/affiliations: \[OWNER, COLLABORATOR, ORGANIZATION_MEMBER\]/);
    expect(query).toMatch(/ownerAffiliations: \[OWNER, COLLABORATOR, ORGANIZATION_MEMBER\]/);
    expect(query).toMatch(/orderBy: \{field: PUSHED_AT, direction: DESC\}/);
    expect(calls.slice(2).map((args) => args.find((arg) => arg.startsWith("after=")))).toStrictEqual([
      undefined,
      "after=cursor-1",
      "after=cursor-2",
    ]);
  });

  it("a checkout's own repository is the one choice, without a listing", async () => {
    for (const origin of [
      "git@github.com:example/docs.git",
      "https://github.com/example/docs",
      "https://github.com/example/docs.git\n",
    ]) {
      for (const isEmpty of [false, true]) {
        const { calls, exec, signals } = listing([], { body: { ...facts, isEmpty } });
        expect<unknown>(await findGitHubRepositories(origin, exec), origin).toStrictEqual(
          found([{ owner: "Example", name: "Docs", visibility: "private" }]),
        );
        if (calls.length !== 3) expect.unreachable();
        if (signals.size !== 1) expect.unreachable();
      }
    }
  });

  it("a checkout without a writable GitHub repository gets the list instead", async () => {
    for (const body of [{ ...facts, viewerPermission: "READ" }, { ...facts, isArchived: true }, null]) {
      const { exec, calls } = listing([[node("example/other")]], { body });
      const result = await findGitHubRepositories("git@github.com:example/docs.git", exec);
      // A null repository without GitHub's NOT_FOUND error is no readable answer.
      expect<unknown>(result).toStrictEqual(body === null ? failed : found([choice("other")]));
      expect(calls.length).toBe(body === null ? 3 : 4);
    }
    for (const origin of ["git@other.example:example/docs.git", "https://other.example/example/docs", "example/docs"]) {
      const { exec, calls } = listing([[node("example/other")]]);
      expect<unknown>(await findGitHubRepositories(origin, exec), origin).toStrictEqual(found([choice("other")]));
      if (calls.length !== 3) expect.unreachable();
    }
  });

  it("read-only, archived and disabled repositories and those beyond the token's scope are left out", async () => {
    const nodes = [
      node("example/read", { viewerPermission: "READ" }),
      node("example/triage", { viewerPermission: "TRIAGE" }),
      node("example/none", { viewerPermission: null }),
      node("example/archived", { isArchived: true }),
      node("example/disabled", { isDisabled: true }),
      node("example/private"),
      node("example/public", { visibility: "PUBLIC" }),
    ];
    expect<unknown>(await findGitHubRepositories(undefined, listing([nodes]).exec)).toStrictEqual(
      found([choice("private"), choice("public", "public")]),
    );
    expect<unknown>(
      await findGitHubRepositories(undefined, listing([nodes], { scopes: "public_repo" }).exec),
    ).toStrictEqual(found([choice("public", "public")]));
  });

  it("the list is incomplete after five pages, or when it moved between two pages", async () => {
    const pages = [1, 2, 3, 4, 5, 6].map((number) => [node(`example/${number}`)]);
    const long = listing(pages, { endless: true });
    expect<unknown>(await findGitHubRepositories(undefined, long.exec)).toStrictEqual(
      found(
        ["1", "2", "3", "4", "5"].map((name) => choice(name)),
        false,
      ),
    );
    if (long.calls.length !== 7) expect.unreachable();
    expect<unknown>(await findGitHubRepositories(undefined, listing(pages.slice(0, 5)).exec)).toStrictEqual(
      found(["1", "2", "3", "4", "5"].map((name) => choice(name))),
    );
    const moved = listing([[node("example/a")], [node("example/a"), node("example/b")]]);
    expect<unknown>(await findGitHubRepositories(undefined, moved.exec)).toStrictEqual(
      found([choice("a"), choice("b")], false),
    );
  });

  it("a missing login or an unreadable answer gives no list", async () => {
    for (const origin of [undefined, "git@github.com:example/docs.git"]) {
      const { exec, calls } = cli({ accounts: [] });
      expect(await findGitHubRepositories(origin, exec)).toStrictEqual(failed);
      if (calls.length !== 1) expect.unreachable();
      const none: GhExec = async () => Promise.reject({ code: "ENOENT" });
      expect(await findGitHubRepositories(origin, none)).toStrictEqual(failed);
    }
    for (const bad of [null, {}, node("bad/name/extra"), node("example/a", { visibility: "SECRET" })]) {
      const { exec } = listing([[node("example/good")], [bad]]);
      expect(await findGitHubRepositories(undefined, exec), JSON.stringify(bad)).toStrictEqual(failed);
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
      expect(await findGitHubRepositories(undefined, reply(body)), JSON.stringify(body)).toStrictEqual(failed);
  });
});
