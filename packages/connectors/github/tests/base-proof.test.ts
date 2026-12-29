import { afterAll, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GitExec, githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { CodeHostLiveFacts, CodeHostResult } from "@acharapakha/factory-ports/code-host";

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const START = Date.UTC(2026, 0, 1);
const READ_PERMS = {
  contents: "read",
  pull_requests: "read",
  checks: "read",
  statuses: "read",
  metadata: "read",
  administration: "read",
  repository_hooks: "read",
  actions: "read",
};
const root = mkdtempSync(join(tmpdir(), "github-base-proof-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function createRepoFixture(name: string, _format: "sha1") {
  const mirrorPath = join(root, name);
  const bareMirrorPath = join(root, `${name}-bare.git`);
  mkdirSync(join(mirrorPath, ".git", "objects", "info"), { recursive: true });
  mkdirSync(join(bareMirrorPath, "objects", "info"), { recursive: true });
  return { mirrorPath, bareMirrorPath, baseSha: "a".repeat(40), aheadSha: "b".repeat(40), divergedSha: "c".repeat(40) };
}

const proved: GitExec = async ({ args }) => {
  if (args[0] === "init" || args.includes("merge-base")) return { code: 0, stdout: "" };
  if (args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
  expect.unreachable(args.join(" "));
};

type RouteHandler = (url: URL, request: Request) => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function refResponse(sha: string): Response {
  return json({
    ref: "refs/heads/main",
    url: "https://api.github.com/repos/acme/widget/git/refs/heads/main",
    object: { sha, type: "commit" },
  });
}

function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function createHost(
  baseSha: string | (() => Response | Promise<Response>),
  options: {
    readonly gitExec?: GitExec;
    readonly timeoutMs?: number;
    readonly extraRoutes?: Record<string, RouteHandler | Response>;
  } = {},
) {
  const repo = { owner: "acme", name: "widget" };
  const routes: Record<string, RouteHandler | Response> = {
    "/repos/acme/widget": json({
      id: 123,
      full_name: "acme/widget",
      visibility: "private",
      default_branch: "main",
      owner: { id: 456, login: "acme", type: "Organization" },
    }),
    "/repos/acme/widget/git/ref/heads/main": typeof baseSha === "string" ? refResponse(baseSha) : () => baseSha(),
    ...options.extraRoutes,
  };

  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => START,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    gitExec: options.gitExec ?? proved,
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      const url = new URL(request.url);
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "POST" && url.pathname === "/app/installations/34/access_tokens") {
        return json(
          {
            token: "ghs_base_proof_canary",
            expires_at: new Date(START + 3_600_000).toISOString(),
            permissions: READ_PERMS,
            repository_selection: "selected",
            repositories: [{ full_name: "acme/widget" }],
          },
          201,
        );
      }
      const route = routes[`${url.pathname}${url.search}`] ?? routes[url.pathname];
      if (!route) return json({ message: "Not Found" }, 404);
      return route instanceof Response ? route.clone() : route(url, request);
    },
  });

  async function factsFor(headSha: string, mirrorPath: string, pushedCommitSha = headSha): Promise<CodeHostLiveFacts> {
    return okValue(
      await host.liveFacts({
        repo,
        effectClass: "git_push",
        branch: "feat/new",
        baseBranch: "main",
        headSha,
        pushedCommitTree: { commitSha: pushedCommitSha, mirrorPath },
      }),
    );
  }

  return { host, repo, factsFor };
}

describe("connector-github mirror headIncludesBase proof", () => {
  // Why: invalid mirrors, alternates, and symlinks inside the object store must fail closed to unknown before Git runs.
  test("returns unknown for invalid mirrors without invoking Git", async () => {
    const fixture = createRepoFixture("invalid-base", "sha1");
    let gitCalls = 0;
    const { factsFor } = createHost(fixture.baseSha, {
      gitExec: async () => {
        gitCalls++;
        return { code: 0, stdout: "" };
      },
    });

    const plainFile = join(root, "not-a-dir");
    writeFileSync(plainFile, "hello");

    const altMirror = join(root, "alt-mirror");
    mkdirSync(join(altMirror, "objects", "info"), { recursive: true });
    writeFileSync(join(altMirror, "objects", "info", "alternates"), `${fixture.bareMirrorPath}/objects\n`);

    const httpAltMirror = join(root, "http-alt-mirror");
    mkdirSync(join(httpAltMirror, "objects", "info"), { recursive: true });
    writeFileSync(join(httpAltMirror, "objects", "info", "http-alternates"), "https://example.invalid/objects\n");

    const symlinkObjectMirror = join(root, "symlink-obj-mirror");
    mkdirSync(join(symlinkObjectMirror, "objects"), { recursive: true });
    symlinkSync(join(fixture.bareMirrorPath, "objects", "info"), join(symlinkObjectMirror, "objects", "link"));

    const dotGitSymlinkMirror = join(root, "dotgit-link-mirror");
    mkdirSync(dotGitSymlinkMirror);
    symlinkSync(join(fixture.mirrorPath, ".git"), join(dotGitSymlinkMirror, ".git"));

    for (const badPath of [
      join(root, "does-not-exist"),
      "relative/mirror/path",
      plainFile,
      altMirror,
      httpAltMirror,
      symlinkObjectMirror,
      dotGitSymlinkMirror,
    ]) {
      const facts = await factsFor(fixture.aheadSha, badPath);
      expect(facts.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });
    }
    if (gitCalls !== 0) expect.unreachable();
  });

  // Why: git errors, unexpected output, and timeouts during mirror ancestry verification must fail closed to unknown.
  test("returns unknown on Git failures, unexpected output and timeouts", async () => {
    const fixture = createRepoFixture("failures", "sha1");

    const initFailed = createHost(fixture.baseSha, {
      gitExec: async () => ({ code: 1, stdout: "" }),
    });
    expect((await initFailed.factsFor(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });

    const initTimedOut = createHost(fixture.baseSha, {
      gitExec: async () => ({ code: null, stdout: "", timedOut: true }),
    });
    expect((await initTimedOut.factsFor(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "timeout",
    });

    const mergeBaseError = createHost(fixture.baseSha, {
      gitExec: async (cmd) => {
        if (cmd.args[0] === "init") return { code: 0, stdout: "" };
        if (cmd.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
        return { code: 128, stdout: "" };
      },
    });
    expect((await mergeBaseError.factsFor(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });

    const unexpectedStdout = createHost(fixture.baseSha, {
      gitExec: async (cmd) => {
        if (cmd.args[0] === "init") return { code: 0, stdout: "" };
        if (cmd.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
        return { code: 0, stdout: "noise\n" };
      },
    });
    expect((await unexpectedStdout.factsFor(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });

    const mergeBaseTimedOut = createHost(fixture.baseSha, {
      gitExec: async (cmd) => {
        if (cmd.args[0] === "init") return { code: 0, stdout: "" };
        if (cmd.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
        return { code: null, stdout: "", timedOut: true };
      },
    });
    expect((await mergeBaseTimedOut.factsFor(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "timeout",
    });
  });

  // Why: if the remote base branch moves, disappears, or times out while the mirror check runs, headIncludesBase must be unknown and never true.
  test("returns unknown when the remote base branch moves or fails re-verification during the check", async () => {
    const fixture = createRepoFixture("moved-base", "sha1");

    let movedCalls = 0;
    const movedHost = createHost(() => {
      movedCalls++;
      return refResponse(movedCalls === 1 ? fixture.baseSha : fixture.divergedSha);
    });
    const movedFacts = await movedHost.factsFor(fixture.aheadSha, fixture.mirrorPath);
    expect(movedFacts.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });

    let goneCalls = 0;
    const goneHost = createHost(() => {
      goneCalls++;
      return goneCalls === 1 ? refResponse(fixture.baseSha) : json({ message: "Not Found" }, 404);
    });
    const goneFacts = await goneHost.factsFor(fixture.aheadSha, fixture.mirrorPath);
    expect(goneFacts.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });

    let timeoutCalls = 0;
    const timeoutHost = createHost(async () => {
      timeoutCalls++;
      if (timeoutCalls === 1) return refResponse(fixture.baseSha);
      throw new DOMException("Timed out", "TimeoutError");
    });
    const timeoutFacts = await timeoutHost.factsFor(fixture.aheadSha, fixture.mirrorPath);
    expect(timeoutFacts.headIncludesBase).toStrictEqual({ status: "unknown", reason: "timeout" });
  });

  // Why: the proof must not depend on which login reads GitHub, and a mirror must not open a repository off the list.
  test("proves ancestry with a gh login, only for a repository on its list", async () => {
    const fixture = createRepoFixture("gh-login", "sha1");
    const requests: string[] = [];
    const url = "https://api.github.com/repos/acme/widget";
    const host = githubCodeHost({
      gitExec: proved,
      gh: {
        hostname: "github.com",
        account: "owner",
        allowedRepos: [{ owner: "acme", name: "widget" }],
        exec: async () => "gho_base_proof_canary\n",
      },
      transport: async (request) => {
        const { pathname } = new URL(request.url);
        requests.push(pathname);
        if (pathname === "/user") return json({ login: "owner" });
        if (pathname === "/repos/acme/widget/git/ref/heads/main") return refResponse(fixture.baseSha);
        if (pathname !== "/repos/acme/widget") return json({ message: "Not Found" }, 404);
        return json({
          id: 123,
          url,
          full_name: "acme/widget",
          visibility: "private",
          default_branch: "main",
          owner: { id: 456, login: "acme", type: "Organization" },
          permissions: { pull: true, push: true },
        });
      },
    });
    const factsFor = (name: string) =>
      host.liveFacts({
        repo: { owner: "acme", name },
        effectClass: "git_push",
        branch: "feat/new",
        baseBranch: "main",
        headSha: fixture.aheadSha,
        pushedCommitTree: { commitSha: fixture.aheadSha, mirrorPath: fixture.mirrorPath },
      });

    const refused = await factsFor("other");
    if ((!refused.ok && refused.error.kind) !== "permission_denied") expect.unreachable();
    expect(requests).toStrictEqual([]);

    expect(okValue(await factsFor("widget")).headIncludesBase).toStrictEqual({
      status: "known",
      headSha: fixture.aheadSha,
      baseBranch: "main",
      baseSha: fixture.baseSha,
      includesBase: true,
    });
    await host.dispose();
  });
});
