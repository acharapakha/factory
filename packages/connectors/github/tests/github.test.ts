import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { describe, test } from "node:test";
import { inspect } from "node:util";
import { type GitHubCodeHostOptions, githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const start = Date.UTC(2026, 0, 1);
const repo = { owner: "octo", name: "widget" };
const read = {
  contents: "read",
  pull_requests: "read",
  checks: "read",
  statuses: "read",
  metadata: "read",
  administration: "read",
  repository_hooks: "read",
  actions: "read",
};
const installation = {
  id: 34,
  app_id: 12,
  app_slug: "example",
  suspended_at: null,
  permissions: { ...read, contents: "write", pull_requests: "write" },
};
const token = "ghs_synthetic_canary";
const page = { total_count: 1, repositories: [{ full_name: "octo/widget" }] };
const minted = {
  token,
  expires_at: new Date(start + 3600000).toISOString(),
  permissions: read,
  repository_selection: "selected",
  repositories: page.repositories,
};
const response = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers });
const grant = (overrides: Record<string, unknown> = {}) => response({ ...minted, ...overrides }, 201);

const refreshed = () => grant({ token: "next", expires_at: new Date(start + 7200000).toISOString() });

function delayed() {
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<Response>();
  return { started, pending };
}

function open(
  replies: (Response | Error | ReturnType<typeof delayed>)[],
  options: Partial<GitHubCodeHostOptions> = {},
) {
  const calls: Request[] = [];
  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => start,
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      calls.push(request);
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      const reply = replies.shift();
      if (!reply || reply instanceof Error) throw reply ?? new Error("unexpected request");
      if (reply instanceof Response) return reply;
      reply.started.resolve();
      return reply.pending.promise;
    },
    ...options,
  });
  return { host, calls };
}

function failure(result: CodeHostResult<unknown>) {
  if (result.ok) assert.fail("expected failure");
  return result.error;
}

describe("connector-github", () => {
  // Why: a successful health check must prove the live installation and the requested read scope.
  test("declares App capabilities and authenticates health with a short RS256 JWT", async () => {
    const { host, calls } = open([response(installation), grant(), response(page)]);
    assert.deepEqual(host.capabilities(), {
      port: "code-host",
      connector: "connector-github",
      authKind: "github_app",
      supportsSha256Repos: true,
      supportsBranchProtectionCheck: true,
      supportsPerRevisionEditAuthorship: false,
    });
    assert.deepEqual(await host.health(repo), {
      status: "ok",
      appId: "12",
      installationId: "34",
      appSlug: "example",
      grantedPermissions: read,
    });
    assert.deepEqual(
      calls.map((r) => [r.method, r.url]),
      [
        ["GET", "https://api.github.com/app/installations/34"],
        ["POST", "https://api.github.com/app/installations/34/access_tokens"],
        ["GET", "https://api.github.com/installation/repositories"],
      ],
    );
    for (const request of calls) {
      assert.equal(request.headers.get("Accept"), "application/vnd.github+json");
      assert.equal(request.headers.get("X-GitHub-Api-Version"), "2022-11-28");
      assert.equal(request.headers.get("User-Agent"), "factory-connector-github/1");
      assert.equal(request.redirect, "error");
    }
    for (const request of calls.slice(0, 2)) {
      const [header, claims, signature] = request.headers.get("authorization")?.slice(7).split(".") ?? [];
      assert.ok(header && claims && signature);
      assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "RS256", typ: "JWT" });
      assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
        iss: "12",
        iat: start / 1000 - 60,
        exp: start / 1000 + 540,
      });
      assert.ok(
        verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")),
      );
    }
    assert.ok(calls[2]?.headers.get("authorization") === `Bearer ${token}`);
  });

  // Why: stale or excessive installation grants must block use even without a repository argument.
  test("rechecks installation identity, suspension and required permissions on each health call", async () => {
    const bad = [
      { id: 35 },
      { app_id: 13 },
      { suspended_at: "today" },
      { permissions: read },
      ...["administration", "repository_hooks"].map((k) => ({
        permissions: { ...installation.permissions, [k]: "write" },
      })),
    ];
    const { host, calls } = open([
      response(installation),
      ...bad.map((value) => response({ ...installation, ...value })),
    ]);
    assert.equal((await host.health()).status, "ok");
    for (const _ of bad) assert.equal((await host.health()).status, "unavailable");
    assert.equal(calls.length, bad.length + 1);
  });

  // Why: an earlier consumer of health must not be able to change the next permission check.
  test("keeps the required permission policy private", async () => {
    const { host } = open([response(installation), response({ ...installation, permissions: read })]);
    const status = await host.health();
    assert.ok(status.status === "ok" && status.grantedPermissions);
    Reflect.set(status.grantedPermissions, "contents", "read");
    Reflect.set(status.grantedPermissions, "pull_requests", "read");
    assert.equal((await host.health()).status, "unavailable");
  });

  // Why: sharing write authority across operations or repositories would defeat least privilege.
  test("mints once per repository and permission set and requests only that scope", async () => {
    const tiers = {
      read,
      push: { contents: "write", metadata: "read" },
      pr_write: { pull_requests: "write", metadata: "read" },
      merge: { contents: "write", pull_requests: "write", checks: "read", statuses: "read", metadata: "read" },
    };
    const calls: Request[] = [];
    const { host } = open([], {
      transport: async (request) => {
        calls.push(request.clone());
        if (request.method === "POST") {
          const { permissions, repositories }: { permissions: unknown; repositories: string[] } = await request.json();
          return grant({
            permissions,
            token: `synthetic-${repositories[0]}`,
            repositories: [{ full_name: `octo/${repositories[0]}` }],
          });
        }
        const name = request.headers.get("authorization")?.split("-").at(-1);
        return response({ total_count: 1, repositories: [{ full_name: `octo/${name}` }] });
      },
    });
    for (const name of ["widget", "other"]) {
      for (const tier of ["read", "push", "pr_write", "merge"] as const) {
        const check = () => host.checkAccess({ ...repo, name }, tier);
        for (const result of await Promise.all([check(), check()]))
          assert.deepEqual(result, { ok: true, value: tiers[tier] });
      }
    }
    assert.deepEqual(
      await Promise.all(calls.filter((r) => r.method === "POST").map((r) => r.json())),
      ["widget", "other"].flatMap((name) =>
        Object.values(tiers).map((permissions) => ({ repositories: [name], permissions })),
      ),
    );
  });

  // Why: the five-minute margin applies to both new and cached tokens.
  test("refuses short grants, reuses before the cutoff and refreshes at equality", async () => {
    let time = start;
    const { host, calls } = open(
      [
        grant({ token: "short", expires_at: new Date(start + 300000).toISOString() }),
        grant(),
        response(page),
        response(page),
        refreshed(),
        response(page),
      ],
      { now: () => time },
    );
    const check = () => host.checkAccess(repo, "read");
    assert.equal(failure(await check()).kind, "auth_failed");
    assert.ok((await check()).ok);
    time += 3300000 - 1;
    assert.ok((await check()).ok);
    time++;
    assert.ok((await check()).ok);
    assert.deepEqual(
      calls.map((r) => r.method),
      ["POST", "DELETE", "POST", "GET", "GET", "POST", "GET"],
    );
  });

  // Why: the requested name alone does not identify the installation's owner.
  test("requires a 201 and proof of a single selected repository", async () => {
    for (const reply of [
      grant({ repositories: undefined }),
      grant({ repository_selection: undefined }),
      response(minted),
    ]) {
      const { host, calls } = open([reply, response(page)]);
      assert.equal((await host.checkAccess(repo, "read")).ok, false);
      assert.deepEqual(
        calls.map((r) => r.method),
        ["POST", "DELETE"],
      );
    }
  });

  // Why: a failed mint must never supply a usable credential or poison later attempts.
  test("revokes rejected grants before use", async () => {
    const bad = [
      { expires_at: "invalid" },
      { expires_at: "2099" },
      { repository_selection: "all" },
      { repositories: [{ full_name: "other/widget" }] },
      { repositories: [...page.repositories, { full_name: "octo/other" }] },
      { permissions: { ...read, repository_hooks: undefined } },
      { permissions: { ...read, issues: "read" } },
      { permissions: { ...read, contents: "write" } },
    ];
    const { host, calls } = open([grant({ token: "" }), ...bad.map(grant), grant(), response(page)]);
    assert.equal(failure(await host.checkAccess(repo, "read")).kind, "auth_failed");
    for (const _ of bad) assert.equal(failure(await host.checkAccess(repo, "read")).kind, "auth_failed");
    assert.ok((await host.checkAccess(repo, "read")).ok);
    assert.equal(calls.filter((r) => r.method === "GET").length, 1);
    const deletes = calls.filter((r) => r.method === "DELETE");
    assert.equal(deletes.length, bad.length);
    assert.ok(deletes.every((r) => r.headers.get("authorization") === `Bearer ${token}`));
  });

  // Why: a failed DELETE leaves a live credential, but never a reusable one.
  test("disposal retries failed revocation until expiry", async () => {
    let time = start;
    const methods: string[] = [];
    const { host } = open([], {
      now: () => time,
      transport: async ({ method }) => {
        methods.push(method);
        if (method === "DELETE") return response({}, 500);
        return grant({
          token: `issued-${time}`,
          repository_selection: "all",
          expires_at: new Date(time + 3600000).toISOString(),
        });
      },
    });
    for (let i = 0; i < 2; i++) {
      assert.equal(failure(await host.checkAccess(repo, "read")).kind, "auth_failed");
      time += 1800000;
    }
    await host.dispose();
    assert.deepEqual(methods, ["POST", "DELETE", "POST", "DELETE", "DELETE"]);
  });

  // Why: a wrong scope cannot be trusted on a subsequent call, even if the bearer still works.
  test("revokes a token on contradictory scope", async () => {
    const { host, calls } = open([
      grant(),
      response({ ...page, repositories: [{ full_name: "other/widget" }] }),
      grant(),
      response(page),
    ]);
    assert.equal(failure(await host.checkAccess(repo, "read")).kind, "permission_denied");
    assert.ok((await host.checkAccess(repo, "read")).ok);
    assert.deepEqual(
      calls.map((r) => r.method),
      ["POST", "GET", "DELETE", "POST", "GET"],
    );
  });

  // Why: a stale bearer is recoverable once, repeated rejection must not loop or reuse it.
  test("refreshes on 401 once and evicts the second rejected token", async () => {
    const denied = () => response({}, 401);
    const { host, calls } = open([
      grant(),
      denied(),
      grant({ token: "second" }),
      denied(),
      grant(),
      denied(),
      grant(),
      response(page),
    ]);
    assert.equal(failure(await host.checkAccess(repo, "read")).kind, "auth_failed");
    assert.equal(calls.length, 6);
    assert.ok(calls[4]?.headers.get("authorization") === "Bearer second");
    assert.ok((await host.checkAccess(repo, "read")).ok);
    assert.equal(calls.length, 11);
  });

  // Why: callers rejected together share the replacement and each get their retry.
  test("concurrent 401s share one refresh", async () => {
    const denied = () => response({}, 401);
    const { host, calls } = open([grant(), denied(), denied(), refreshed(), response(page), response(page)]);
    const check = () => host.checkAccess(repo, "read");
    for (const result of await Promise.all([check(), check()])) assert.ok(result.ok);
    assert.equal(calls.filter((r) => r.method === "DELETE").length, 1);
  });

  // Why: a rate limit is retryable after the server deadline, a missing grant is not.
  test("distinguishes throttling from permission denial and preserves retry timing", async () => {
    const { host, calls } = open([
      grant(),
      response({}, 429, { "retry-after": "3" }),
      response({}, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(start / 1000 + 40) }),
      response({}, 403),
    ]);
    const check = async () => failure(await host.checkAccess(repo, "read"));
    assert.deepEqual(await check(), { kind: "rate_limited", retryAfterMs: 3000 });
    assert.deepEqual(await check(), {
      kind: "rate_limited",
      retryAfterMs: 40000,
      resetAtIso: new Date(start + 40000).toISOString(),
    });
    assert.equal((await check()).kind, "permission_denied");
    assert.equal(calls.at(-1)?.method, "DELETE");
  });

  // Why: no bearer can be sent to a different origin, nor may an incomplete scope check succeed.
  test("follows bounded next links and rejects redirects, unsafe links and truncation", async () => {
    const next = (url: string, last = 3) =>
      response({ repositories: [], total_count: 1 }, 200, {
        link: `<${url}>; rel="next", <?page=${last}>; rel="last"`,
      });
    const { host, calls } = open(
      [
        grant(),
        next("?page=2", 2),
        response(page),
        next("https://elsewhere.test/"),
        next("?page=2"),
        next("?page=3"),
        response({ ...page, total_count: 2 }),
        grant(),
        response({}, 302, { location: "https://elsewhere.test" }),
      ],
      { maxPages: 2 },
    );
    const check = () => host.checkAccess(repo, "read");
    assert.ok((await check()).ok);
    assert.equal(calls[2]?.url, "https://api.github.com/installation/repositories?page=2");
    for (let i = 0; i < 3; i++) assert.equal((await check()).ok, false);
    assert.equal((await check()).ok, false);
    assert.equal(calls.length, 10);
    assert.ok(calls.every((r) => new URL(r.url).origin === "https://api.github.com"));
  });

  // Why: validation has to precede access to the private key even with a custom transport.
  test("permits loopback HTTP only and refuses invalid repository coordinates", async () => {
    let reads = 0;
    for (const apiBaseUrl of [
      "http://example.test",
      "http://localhost.example",
      "https://user:pass@example.test",
      "file:///tmp",
    ]) {
      const { host, calls } = open([], {
        apiBaseUrl,
        auth: {
          getPrivateKey: async () => {
            reads++;
            throw new Error();
          },
        },
      });
      assert.equal(failure(await host.checkAccess(repo, "read")).kind, "policy_violation");
      assert.equal(calls.length, 0);
    }
    assert.equal(reads, 0);
    const { host, calls } = open([response(installation)], { apiBaseUrl: "http://127.0.0.1:8080/api/v3/" });
    assert.equal(failure(await host.checkAccess({ ...repo, name: ".." }, "read")).kind, "invalid_spec");
    assert.equal((await host.health({ ...repo, name: ".." })).status, "unavailable");
    assert.equal((await host.health()).status, "ok");
    assert.equal(calls[0]?.url, "http://127.0.0.1:8080/api/v3/app/installations/34");
  });

  // Why: upstream exceptions and error bodies can echo request headers or credential material.
  test("discards raw and encoded secrets in failures and observable state", async () => {
    const secrets = [pem, token, "github_pat_canary", "ghp_canary", "gho_canary", "Basic canary", "Bearer canary"];
    const canaries = secrets.flatMap((s) => [s, Buffer.from(s).toString("base64")]);
    const echo = canaries.join(" ");
    const { host } = open([grant(), new Error(echo), response({ message: echo }, 500)]);
    const result = await host.checkAccess(repo, "read");
    const results = [
      result,
      await host.health(),
      await open([], {
        auth: {
          getPrivateKey: async () => {
            throw new Error(echo);
          },
        },
      }).host.health(),
    ];
    assert.equal(result.ok, false);
    const output = inspect([host, results], { depth: null }) + JSON.stringify(results);
    for (const value of canaries) assert.ok(!output.includes(value));
  });

  // Why: the refresh margin leaves both credentials live.
  test("disposal revokes both live tokens after refresh", async () => {
    let time = start;
    const { host, calls } = open([grant(), response(page), refreshed(), response(page)], { now: () => time });
    assert.ok((await host.checkAccess(repo, "read")).ok);
    time += 3300000;
    assert.ok((await host.checkAccess(repo, "read")).ok);
    await host.dispose();
    const deletes = calls.filter((r) => r.method === "DELETE");
    for (const value of [token, "next"])
      assert.ok(deletes.some((r) => r.headers.get("authorization") === `Bearer ${value}`));
  });

  // Why: a successful answer survives refresh but not invalidation of the bearer that obtained it.
  for (const event of ["refresh", "401", "dispose"]) {
    test(`in-flight success during ${event}`, async () => {
      let time = start;
      const slow = delayed();
      const replies = event === "401" ? [response({}, 401)] : [];
      const { host } = open([grant(), slow, ...replies, refreshed(), response(page)], { now: () => time });
      const first = host.checkAccess(repo, "read");
      await slow.started.promise;
      if (event === "dispose") await host.dispose();
      else {
        if (event === "refresh") time += 3300000;
        assert.ok((await host.checkAccess(repo, "read")).ok);
      }
      slow.pending.resolve(response(page));
      if (event === "refresh") assert.deepEqual(await first, { ok: true, value: read });
      else assert.equal(failure(await first).kind, "auth_failed");
    });
  }

  // Why: a mint finishing after disposal must not restore access.
  test("disposal revokes active and late tokens and prevents new requests", async () => {
    const slow = delayed();
    const { host, calls } = open([grant(), response(page), slow]);
    assert.ok((await host.checkAccess(repo, "read")).ok);
    const late = host.checkAccess({ ...repo, name: "other" }, "read");
    await slow.started.promise;
    const disposed = host.dispose();
    slow.pending.resolve(grant({ token: "late", repositories: [{ full_name: "octo/other" }] }));
    await disposed;
    assert.equal((await late).ok, false);
    assert.equal((await host.checkAccess(repo, "read")).ok, false);
    assert.deepEqual(
      calls.filter((r) => r.method === "DELETE").map((r) => new URL(r.url).pathname),
      ["/installation/token", "/installation/token"],
    );
    assert.equal(calls.length, 5);
  });
});

test("a shared App mint starts even when the reader expires before it runs", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { host, calls } = open([grant(), response(page)], {
    timeoutMs: 20,
    checkLogs: { protectedValues: () => [], clean: async () => true },
  });
  const sha = "a".repeat(40);
  try {
    const reading = host.readCheckEvidence({
      repo,
      headSha: sha,
      baseSha: "b".repeat(40),
      checks: { headSha: sha, overall: "failed", entries: [] },
    });
    const sharing = host.checkAccess(repo, "read");
    t.mock.timers.tick(80);
    const [evidence, access] = await Promise.all([reading, sharing]);
    assert.deepEqual(evidence, { kind: "unavailable", reason: "log_unavailable" });
    assert.deepEqual(access, { ok: true, value: read });
    assert.deepEqual(
      calls.map((call) => call.method),
      ["POST", "GET"],
    );
  } finally {
    await host.dispose();
  }
});

test("the check reader's deadline leaves shared App minting and revocation independent", async () => {
  for (const badGrant of [false, true]) {
    const key = Promise.withResolvers<{ reveal(): Uint8Array; revealText(): string }>();
    const started = Promise.withResolvers<void>();
    const replies = badGrant ? [grant({ repository_selection: "all" })] : [grant(), response(page)];
    const { host, calls } = open(replies, {
      timeoutMs: 20,
      checkLogs: { protectedValues: () => [], clean: async () => true },
      auth: {
        getPrivateKey() {
          started.resolve();
          return key.promise;
        },
      },
    });
    try {
      const reading = host.readCheckEvidence({
        repo,
        headSha: "a".repeat(40),
        baseSha: "b".repeat(40),
        checks: { headSha: "a".repeat(40), overall: "failed", entries: [] },
      });
      await started.promise;
      const sharing = host.checkAccess(repo, "read");
      assert.deepEqual(await reading, { kind: "unavailable", reason: "log_unavailable" });
      key.resolve({ reveal: () => Buffer.from(pem), revealText: () => pem });
      const result = await sharing;
      assert.deepEqual(
        calls.map((call) => call.method),
        badGrant ? ["POST", "DELETE"] : ["POST", "GET"],
      );
      assert.ok(calls.every((call) => !call.signal.aborted));
      assert.equal(result.ok, !badGrant);
    } finally {
      key.resolve({ reveal: () => Buffer.from(pem), revealText: () => pem });
      await host.dispose();
    }
  }
});

test("revokes an App token rejected by an access proof that ends after the deadline", async () => {
  const proof = delayed();
  const { host, calls } = open([grant(), proof], {
    timeoutMs: 50,
    checkLogs: { protectedValues: () => [], clean: async () => true },
  });
  const sha = "a".repeat(40);
  try {
    const reading = host.readCheckEvidence({
      repo,
      headSha: sha,
      baseSha: "b".repeat(40),
      checks: { headSha: sha, overall: "failed", entries: [] },
    });
    await Promise.race([proof.started.promise, reading]);
    assert.deepEqual(await reading, { kind: "unavailable", reason: "log_unavailable" });
    proof.pending.resolve(new Response(null, { status: 401 }));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(
      calls.map((call) => call.method),
      ["POST", "GET", "DELETE"],
    );
  } finally {
    proof.pending.resolve(new Response(null, { status: 401 }));
    await host.dispose();
  }
});
