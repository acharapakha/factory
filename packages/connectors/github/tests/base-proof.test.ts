import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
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
const gitEnv = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const root = mkdtempSync(join(tmpdir(), "github-base-proof-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "init.defaultBranch=main", "-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args],
    { env: gitEnv, cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  ).trim();
}

interface RepoFixture {
  readonly mirrorPath: string;
  readonly bareMirrorPath: string;
  readonly baseSha: string;
  readonly aheadSha: string;
  readonly divergedSha: string;
}

function createRepoFixture(name: string, format: "sha1" | "sha256"): RepoFixture {
  const mirrorPath = join(root, name);
  git(root, "init", "--template=", `--object-format=${format}`, mirrorPath);
  git(mirrorPath, "commit", "--allow-empty", "-m", "root");
  git(mirrorPath, "checkout", "-b", "side");
  git(mirrorPath, "commit", "--allow-empty", "-m", "diverged");
  const divergedSha = git(mirrorPath, "rev-parse", "HEAD");
  git(mirrorPath, "checkout", "main");
  git(mirrorPath, "commit", "--allow-empty", "-m", "base");
  const baseSha = git(mirrorPath, "rev-parse", "HEAD");
  git(mirrorPath, "checkout", "-b", "feat/new");
  git(mirrorPath, "commit", "--allow-empty", "-m", "ahead");
  const aheadSha = git(mirrorPath, "rev-parse", "HEAD");
  const bareMirrorPath = join(root, `${name}-bare.git`);
  git(root, "clone", "--bare", "--no-hardlinks", mirrorPath, bareMirrorPath);
  return { mirrorPath, bareMirrorPath, baseSha, aheadSha, divergedSha };
}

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
    ...(options.gitExec === undefined ? {} : { gitExec: options.gitExec }),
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
  for (const format of ["sha1", "sha256"] as const) {
    // Why: unpushed commits in both SHA-1 and SHA-256 mirrors must yield known true when they contain base and known false when they do not.
    test(`proves ancestry from a trusted ${format} mirror for ahead, identical and diverged unpushed commits`, async () => {
      const fixture = createRepoFixture(`mirror-${format}`, format);
      const { factsFor } = createHost(fixture.baseSha);

      const ahead = await factsFor(fixture.aheadSha, fixture.mirrorPath);
      expect(ahead.headIncludesBase).toStrictEqual({
        status: "known",
        headSha: fixture.aheadSha,
        baseBranch: "main",
        baseSha: fixture.baseSha,
        includesBase: true,
      });

      const identical = await factsFor(fixture.baseSha, fixture.bareMirrorPath);
      expect(identical.headIncludesBase).toStrictEqual({
        status: "known",
        headSha: fixture.baseSha,
        baseBranch: "main",
        baseSha: fixture.baseSha,
        includesBase: true,
      });

      const diverged = await factsFor(fixture.divergedSha, fixture.mirrorPath);
      expect(diverged.headIncludesBase).toStrictEqual({
        status: "known",
        headSha: fixture.divergedSha,
        baseBranch: "main",
        baseSha: fixture.baseSha,
        includesBase: false,
      });
    });
  }

  // Why: missing objects, incomplete commit chains, mismatched mirror commit SHAs, or mixed hash formats must stay unknown and never report true.
  test("returns unknown when objects are missing, chains are incomplete, or commit metadata disagrees", async () => {
    const missingChainDir = join(root, "missing-chain");
    git(root, "init", "--template=", "--object-format=sha1", missingChainDir);
    git(missingChainDir, "commit", "--allow-empty", "-m", "c1");
    const c1 = git(missingChainDir, "rev-parse", "HEAD");
    git(missingChainDir, "commit", "--allow-empty", "-m", "c2");
    const c2 = git(missingChainDir, "rev-parse", "HEAD");
    git(missingChainDir, "commit", "--allow-empty", "-m", "c3");
    const c3 = git(missingChainDir, "rev-parse", "HEAD");
    unlinkSync(join(missingChainDir, ".git", "objects", c2.slice(0, 2), c2.slice(2)));

    const { factsFor } = createHost(c1);
    const missingParent = await factsFor(c3, missingChainDir);
    expect(missingParent.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });

    const missingHead = await factsFor("e".repeat(40), missingChainDir);
    expect(missingHead.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });

    const mismatchedCommitTree = await factsFor(c1, missingChainDir, c3);
    expect(mismatchedCommitTree.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });

    const mixedGitCalls: unknown[] = [];
    const { factsFor: mixedFactsFor } = createHost(c1, {
      gitExec: async (cmd) => {
        mixedGitCalls.push(cmd);
        return { code: 0, stdout: "" };
      },
    });
    const mixedHashLength = await mixedFactsFor("e".repeat(64), missingChainDir);
    expect(mixedHashLength.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });
    if (mixedGitCalls.length !== 0) expect.unreachable();

    const intact = createRepoFixture("missing-base-intact", "sha1");
    const { factsFor: missingBaseFacts } = createHost("f".repeat(40));
    const missingBase = await missingBaseFacts(intact.aheadSha, intact.mirrorPath);
    expect(missingBase.headIncludesBase).toStrictEqual({ status: "unknown", reason: "ancestry_unverified" });
  });

  // Why: annotated tag IDs dereference in git merge-base and must be rejected as non-commits.
  test("returns unknown when base or head is an annotated tag object", async () => {
    const fixture = createRepoFixture("annotated-tag", "sha1");
    git(fixture.mirrorPath, "tag", "-a", "v1", fixture.baseSha, "-m", "annotated tag");
    const tagSha = git(fixture.mirrorPath, "rev-parse", "v1");
    expect(git(fixture.mirrorPath, "cat-file", "-t", tagSha)).toBe("tag");

    const { factsFor: tagBaseFacts } = createHost(tagSha);
    expect((await tagBaseFacts(tagSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });
    expect((await tagBaseFacts(fixture.aheadSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });

    const { factsFor: commitBaseFacts } = createHost(fixture.baseSha);
    expect((await commitBaseFacts(tagSha, fixture.mirrorPath)).headIncludesBase).toStrictEqual({
      status: "unknown",
      reason: "ancestry_unverified",
    });
  });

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
    git(root, "clone", "--bare", "--no-hardlinks", fixture.mirrorPath, altMirror);
    mkdirSync(join(altMirror, "objects", "info"), { recursive: true });
    writeFileSync(join(altMirror, "objects", "info", "alternates"), `${fixture.bareMirrorPath}/objects\n`);

    const httpAltMirror = join(root, "http-alt-mirror");
    git(root, "clone", "--bare", "--no-hardlinks", fixture.mirrorPath, httpAltMirror);
    mkdirSync(join(httpAltMirror, "objects", "info"), { recursive: true });
    writeFileSync(join(httpAltMirror, "objects", "info", "http-alternates"), "https://example.invalid/objects\n");

    const symlinkObjectMirror = join(root, "symlink-obj-mirror");
    git(root, "clone", "--bare", "--no-hardlinks", fixture.mirrorPath, symlinkObjectMirror);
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

  // Why: the ancestry check must run in its own empty repository with clean env and ignore mirror config, hooks, and replace refs.
  test("isolates Git from mirror config, hooks, replace refs and parent environment", async () => {
    const fixture = createRepoFixture("isolated", "sha1");
    // Forge a replace ref in the mirror claiming divergedSha has baseSha as its parent, and poison mirror config.
    git(fixture.mirrorPath, "replace", "--graft", fixture.divergedSha, fixture.baseSha);
    git(fixture.mirrorPath, "config", "core.hooksPath", join(root, "evil-hooks"));
    git(fixture.mirrorPath, "config", "core.fsmonitor", "/bin/false");

    const { factsFor } = createHost(fixture.baseSha);
    const diverged = await factsFor(fixture.divergedSha, fixture.mirrorPath);
    expect(diverged.headIncludesBase).toStrictEqual({
      status: "known",
      headSha: fixture.divergedSha,
      baseBranch: "main",
      baseSha: fixture.baseSha,
      includesBase: false,
    });

    const recorded: Array<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
      readonly cwd: string;
    }> = [];
    const { factsFor: spyFactsFor } = createHost(fixture.baseSha, {
      gitExec: async (command) => {
        recorded.push({ args: command.args, env: command.env, cwd: command.cwd });
        if (command.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
        return { code: 0, stdout: "" };
      },
    });
    const spyFacts = await spyFactsFor(fixture.aheadSha, fixture.mirrorPath);
    if (spyFacts.headIncludesBase.status !== "known") expect.unreachable();
    if (recorded.length !== 4) expect.unreachable();
    const mirrorFlags = [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.commitGraph=false",
      "-c",
      "core.multiPackIndex=false",
    ];
    expect(recorded[0]?.cwd).not.toBe(fixture.mirrorPath);
    for (const entry of recorded.slice(1)) {
      expect<unknown>(entry.cwd).toBe(recorded[0]?.cwd);
      expect(Object.keys(entry.env).sort()).toStrictEqual([
        "GIT_CONFIG_GLOBAL",
        "GIT_CONFIG_NOSYSTEM",
        "GIT_OBJECT_DIRECTORY",
        "GIT_TERMINAL_PROMPT",
        "HOME",
        "LC_ALL",
        "PATH",
      ]);
      expect(entry.env.GIT_OBJECT_DIRECTORY).toBe(join(fixture.mirrorPath, ".git", "objects"));
    }
    expect(recorded[0]?.args).toStrictEqual(["init", "--bare", "--template=", "--object-format=sha1"]);
    expect(recorded[1]?.args).toStrictEqual([...mirrorFlags, "cat-file", "-t", fixture.baseSha]);
    expect(recorded[2]?.args).toStrictEqual([...mirrorFlags, "cat-file", "-t", fixture.aheadSha]);
    expect(recorded[3]?.args).toStrictEqual([
      ...mirrorFlags,
      "merge-base",
      "--is-ancestor",
      fixture.baseSha,
      fixture.aheadSha,
    ]);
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
