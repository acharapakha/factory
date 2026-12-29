import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GitExec, githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { CodeHostLiveFacts, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { standInFor } from "@acharapakha/factory-testkit-processes";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

beforeEach(() => {
  const kill = spyOn(process, "kill").mockReturnValue(true);
  registerTestCleanup(() => kill.mockRestore());
});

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

type Objects = Map<string, { type: "commit" | "tag"; parent?: string }>;
const stores = new Map<string, Objects>();

function store(path: string, objects: Objects = new Map()) {
  mkdirSync(path, { recursive: true });
  stores.set(path, objects);
  return objects;
}

standInFor({
  git({ args, cwd, env }) {
    if (args[0] === "init") return {};
    const path = env.GIT_OBJECT_DIRECTORY ?? "";
    expect(cwd).toBeDefined();
    expect(path.startsWith(`${cwd}/`)).toBe(false);
    expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
    expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
    expect(args.slice(0, 6)).toStrictEqual([
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.commitGraph=false",
      "-c",
      "core.multiPackIndex=false",
    ]);
    const objects = stores.get(path);
    if (!objects) throw new Error(`Unknown object store: ${path}`);
    const [command, option, base, head] = args.slice(6);
    if (command === "cat-file" && option === "-t" && base) {
      const object = objects.get(base);
      return object ? { stdout: `${object.type}\n` } : { status: 128 };
    }
    if (command === "merge-base" && option === "--is-ancestor" && base && head) {
      for (let id: string | undefined = head; id; ) {
        const object = objects.get(id);
        if (!object) return { status: 128 };
        if (id === base) return {};
        id = object.parent;
      }
      return { status: 1 };
    }
    throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
  },
});

function createRepoFixture(name: string, format: "sha1" | "sha256") {
  const size = format === "sha1" ? 40 : 64;
  const [start, baseSha, aheadSha, divergedSha] = [
    "1".repeat(size),
    "2".repeat(size),
    "3".repeat(size),
    "4".repeat(size),
  ] as const;
  const mirrorPath = join(root, name);
  const bareMirrorPath = join(root, `${name}-bare.git`);
  const objects = store(
    join(mirrorPath, ".git", "objects"),
    new Map([
      [start, { type: "commit" }],
      [baseSha, { type: "commit", parent: start }],
      [aheadSha, { type: "commit", parent: baseSha }],
      [divergedSha, { type: "commit", parent: start }],
    ]),
  );
  store(join(bareMirrorPath, "objects"), new Map(objects));
  return { mirrorPath, bareMirrorPath, baseSha, aheadSha, divergedSha, objects };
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
    it(`proves ancestry from a trusted ${format} mirror for ahead, identical and diverged unpushed commits`, async () => {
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
  it("returns unknown when objects are missing, chains are incomplete, or commit metadata disagrees", async () => {
    const missingChainDir = join(root, "missing-chain");
    const c1 = "1".repeat(40);
    const c2 = "2".repeat(40);
    const c3 = "3".repeat(40);
    store(
      join(missingChainDir, ".git", "objects"),
      new Map([
        [c1, { type: "commit" }],
        [c3, { type: "commit", parent: c2 }],
      ]),
    );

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
  it("returns unknown when base or head is an annotated tag object", async () => {
    const fixture = createRepoFixture("annotated-tag", "sha1");
    const tagSha = "5".repeat(40);
    fixture.objects.set(tagSha, { type: "tag", parent: fixture.baseSha });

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

  // Why: the ancestry check must run in its own empty repository with clean env and ignore mirror config, hooks, and replace refs.
  it("isolates Git from mirror config, hooks, replace refs and parent environment", async () => {
    const fixture = createRepoFixture("isolated", "sha1");
    const gitDir = join(fixture.mirrorPath, ".git");
    mkdirSync(join(gitDir, "refs", "replace"), { recursive: true });
    writeFileSync(join(gitDir, "refs", "replace", fixture.divergedSha), `${fixture.baseSha}\n`);
    writeFileSync(join(gitDir, "config"), "[core]\n hooksPath = /evil-hooks\n fsmonitor = /bin/false\n");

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
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
