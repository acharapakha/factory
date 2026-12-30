import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import * as github from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const now = Date.UTC(2026, 0, 1);
const token = "ghs_synthetic_canary";
const repo = { owner: "octo", name: "widget" };
const remote = "https://github.com/octo/widget.git";
const branch = "feat/new";
const ref = `refs/heads/${branch}`;
const headSha = "a".repeat(40);
const root = mkdtempSync(join(tmpdir(), "github-test-"));

const mirrorPath = join(root, "mirror");
mkdirSync(join(mirrorPath, ".git", "objects"), { recursive: true });
const push = { repo, branch, headSha, expectedOldSha: null, mirrorPath };
const probe = { repo, branch, expectedSha: headSha };
const page = { total_count: 1, repositories: [{ full_name: "octo/widget" }] };
function open(gitExec?: github.GitExec, timeoutMs = 5000) {
  const grants: unknown[] = [];
  const host = github.githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => now,
    timeoutMs,
    ...(gitExec && { gitExec }),
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "GET") return Response.json(page);
      const body: { permissions: unknown } = await request.json();
      grants.push(body.permissions);
      return Response.json(
        {
          token,
          expires_at: new Date(now + 3600000).toISOString(),
          permissions: body.permissions,
          repository_selection: "selected",
          repositories: page.repositories,
        },
        { status: 201 },
      );
    },
  });
  return { host, grants };
}

function failure(result: CodeHostResult<unknown>) {
  if (result.ok) expect.unreachable("expected failure");
  return result.error;
}

function installGit(format: string, parent?: string) {
  const stores = new Map<string, Map<string, string | undefined>>();
  const refs = new Map<string, string>();
  let pushes = 0;
  let beforePush = () => {};
  let loseReply = false;

  function checkRemote({ args, cwd, env }: Call) {
    expect(args.at(-2)).toBe(remote);
    expect(args).toContain("core.hooksPath=/dev/null");
    expect(args).toContain("credential.helper=");
    expect(args).toContain("http.followRedirects=false");
    expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    expect(readFileSync(env.GIT_CONFIG_GLOBAL ?? "", "utf8")).toBe(
      `[http "https://github.com/"]\nextraHeader = Authorization: Basic ${basic}\n`,
    );
    for (const secret of [token, basic]) expect(JSON.stringify({ args, env })).not.toContain(secret);
    expect(cwd).toBeDefined();
    if (parent) expect(dirname(cwd ?? "")).toBe(parent);
    expect(existsSync(join(cwd ?? "", "config"))).toBe(false);
  }

  standInFor({
    git(call) {
      const { args, cwd, env } = call;
      if (args[0] === "init") {
        expect(args).toStrictEqual(["init", "--bare", "--template=", `--object-format=${format}`]);
        return {};
      }
      if (args.includes("ls-remote")) {
        checkRemote(call);
        expect(env.GIT_OBJECT_DIRECTORY).toBeUndefined();
        expect(args.at(-1)).toBe(ref);
        const id = refs.get(ref);
        return id ? { stdout: `${id}\t${ref}\n` } : { status: 2 };
      }
      const objects = stores.get(env.GIT_OBJECT_DIRECTORY ?? "");
      if (!objects) throw new Error(`Unknown object store: ${env.GIT_OBJECT_DIRECTORY}`);
      expect(cwd).not.toBe(dirname(env.GIT_OBJECT_DIRECTORY ?? ""));
      if (args.includes("push")) {
        pushes++;
        checkRemote(call);
        expect(args).toContain("--atomic");
        expect(args).toContain("--porcelain");
        expect(args).toContain("--no-verify");
        const spec = args.at(-1) ?? "";
        const [id, branchRef] = spec.split(":");
        if (!id || !objects.has(id) || branchRef !== ref) throw new Error(`Invalid refspec: ${spec}`);
        beforePush();
        const previous = refs.get(ref);
        if (previous === id) return { stdout: `=\t${spec}\t[up to date]\n` };
        if (!args.includes(`--force-with-lease=${ref}:${previous ?? ""}`)) {
          return { status: 1, stdout: `!\t${spec}\t[rejected] (stale info)\n` };
        }
        refs.set(ref, id);
        return loseReply
          ? { status: 128 }
          : { stdout: `${previous ? " " : "*"}\t${spec}\t${previous ? "updated" : "[new branch]"}\n` };
      }
      expect(args).toContain("core.hooksPath=/dev/null");
      expect(args).toContain("core.commitGraph=false");
      expect(args).toContain("core.multiPackIndex=false");
      expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
      if (args.includes("cat-file")) {
        return objects.has(args.at(-1) ?? "") ? { stdout: "commit\n" } : { status: 128 };
      }
      if (args.includes("merge-base") || args.includes("rev-list")) {
        const isAncestor = args.includes("merge-base");
        const base = isAncestor ? args.at(-2) : undefined;
        for (let id = args.at(isAncestor ? -1 : -2); id; id = objects.get(id)) {
          if (!objects.has(id)) return { status: 128 };
          if (id === base) return {};
        }
        return { status: isAncestor ? 1 : 0 };
      }
      throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
    },
  });
  return {
    refs,
    stores,
    pushCount: () => pushes,
    race(update: () => void) {
      beforePush = () => {
        beforePush = () => {};
        update();
      };
    },
    dropReply() {
      loseReply = true;
    },
  };
}

class GitChild extends EventEmitter {
  readonly pid: number;
  readonly stdin = null;
  readonly stdout = new PassThrough();
  signalCode: NodeJS.Signals | null = null;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  exit(signal: NodeJS.Signals | null) {
    this.signalCode = signal;
    this.stdout.end();
    this.emit("exit", signal ? null : 0, signal);
    queueMicrotask(() => this.emit("close", signal ? null : 0, signal));
  }
}

// Keep the in-memory push alive until the runner requests its process group's termination.
function startStalledPush(cleanup: (() => void)[], timeoutMs: number, delayExit = false) {
  const started = Promise.withResolvers<{ child: GitChild; cwd: string; config: string }>();
  const killed = Promise.withResolvers<void>();
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  const deadlines = spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
    ms === timeoutMs ? deadline.signal : timeout(ms),
  );
  cleanup.push(() => deadlines.mockRestore());

  const execute = github.gitExecutor((file, args, options) => {
    expect(file).toBe("git");
    if (args[0] === "init") {
      const child = new GitChild(100_001);
      queueMicrotask(() => child.exit(null));
      return child;
    }
    expect(args).toContain("push");
    expect(options.detached).toBe(true);
    const child = new GitChild(100_002);
    const kill = spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (pid === -child.pid && signal === "SIGKILL") {
        killed.resolve();
        if (!delayExit) child.exit(signal);
      }
      return true;
    });
    cleanup.push(() => kill.mockRestore());
    started.resolve({ child, cwd: String(options.cwd), config: String(options.env?.GIT_CONFIG_GLOBAL) });
    return child;
  });
  const { host } = open(execute, timeoutMs);
  const pending = host.pushBranch(push);
  return { host, pending, started: started.promise, killed: killed.promise, deadline };
}

describe("git programs", () => {
  const stall = (timeoutMs: number, delayExit = false) => startStalledPush(cleanup, timeoutMs, delayExit);

  const cleanup: (() => void)[] = [];
  let kill: ReturnType<typeof spyOn<typeof process, "kill">>;
  beforeEach(() => {
    kill = spyOn(process, "kill").mockReturnValue(true);
  });
  afterEach(() => {
    try {
      const errors: unknown[] = [];
      for (const close of cleanup.splice(0).reverse()) {
        try {
          close();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
    } finally {
      kill.mockRestore();
    }
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // Why: an apparently empty mirror can borrow an unrelated repository's commits.
  // Why: a parent repository can redirect a credentialed probe through its URL settings.
  it("isolates probes even when the temporary path contains a colon", async () => {
    const parent = join(root, "parent:repo");
    mkdirSync(join(parent, ".git"), { recursive: true });
    writeFileSync(join(parent, ".git", "config"), `[url "${root}/missing"]\n insteadOf = ${remote}\n`);
    installGit("sha1", parent);
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = parent;
    cleanup.push(() => {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    });
    const { host } = open();
    const reply = await host.probeRef(probe);
    if ((reply.ok ? reply.result.variant : reply.failure.code) !== "absent") expect.unreachable();
  });

  for (const format of ["sha1", "sha256"]) {
    const id = (digit: string) => digit.repeat(format === "sha1" ? 40 : 64);
    // Why: a stale lease must be reported as a refusal, and a lost reply requires remote evidence.
    describe(`pushes ${format}`, () => {
      let cwd: string;
      beforeEach(() => {
        cwd = mkdtempSync(join(tmpdir(), "github-push-"));
      });
      afterEach(() => rmSync(cwd, { recursive: true, force: true }));

      it(`pushes and reconciles ${format} branches against a bare remote`, async () => {
        const git = installGit(format);
        const mirrorPath = join(cwd, ".git");
        const objects = join(mirrorPath, "objects");
        mkdirSync(objects, { recursive: true });
        const first = id("1");
        const second = id("2");
        const third = id("3");
        const fourth = id("4");
        git.stores.set(
          objects,
          new Map([
            [first, undefined],
            [second, first],
            [third, second],
            [fourth, third],
          ]),
        );
        const configPath = join(mirrorPath, "config");
        const config = `[core]\n hooksPath = ${cwd}\n[credential]\n helper = !false\n[url "${cwd}/wrong"]\n pushInsteadOf = ${remote}\n`;
        writeFileSync(configPath, config);
        const { host } = open();
        const read = (expectedSha: string) => host.probeRef({ ...probe, expectedSha });
        const write = (headSha: string, expectedOldSha: string | null) =>
          host.pushBranch({ ...push, mirrorPath: format === "sha1" ? cwd : mirrorPath, headSha, expectedOldSha });
        const evidence = { probe: "ref_equals_sha", observedAtMs: now, branch };
        expect<unknown>(await read(first)).toStrictEqual({
          ok: true,
          result: { variant: "absent", authoritative: true, observedAt: now, evidence: { ...evidence, headSha: null } },
        });
        expect(await write(first, null)).toStrictEqual({
          ok: true,
          value: { branch, headSha: first, previousSha: null },
        });
        if (failure(await write(second, null)).kind !== "precondition_failed") expect.unreachable();
        if (failure(await write(first, null)).kind !== "precondition_failed") expect.unreachable();
        // The competing update lands before Git advertises the ref, while third is still a fast-forward from second.
        git.race(() => git.refs.set(ref, second));
        expect(failure(await write(third, first))).toMatchObject({
          kind: "precondition_failed",
          reason: "Stale ref lease",
        });
        const conflict = await read(third);
        if (!(conflict.ok && conflict.result.variant === "present_conflicting")) expect.unreachable();
        expect(conflict.result.difference.mismatches).toStrictEqual([
          { field: "headSha", expected: third, actual: second },
        ]);
        git.dropReply();
        if (failure(await write(fourth, second)).kind !== "ambiguous") expect.unreachable();
        expect<unknown>(await read(fourth)).toStrictEqual({
          ok: true,
          result: { variant: "present_matching", targetId: ref, evidence: { ...evidence, headSha: fourth } },
        });
        expect(git.refs.get(ref)).toBe(fourth);
        expect(readFileSync(configPath, "utf8")).toBe(config);
      });
    });

    // Why: once a branch was pushed, rewriting, rolling back or re-pushing the same commit would overwrite approved history, including in a packed frozen mirror where the old commit is omitted.
    describe(`requires ${format}`, () => {
      let cwd: string;
      beforeEach(() => {
        cwd = mkdtempSync(join(tmpdir(), "github-ff-"));
      });
      afterEach(() => rmSync(cwd, { recursive: true, force: true }));

      it(`requires a strict fast-forward for ${format} pushes onto an existing branch before authentication or sending`, async () => {
        const git = installGit(format);
        const objects = join(cwd, ".git", "objects");
        mkdirSync(objects, { recursive: true });
        const start = id("1");
        const first = id("2");
        const second = id("3");
        const amended = id("4");
        const history = new Map([
          [start, undefined],
          [first, start],
          [second, first],
        ]);
        git.stores.set(objects, history);

        // Amendment before the first push remains allowed because expectedOldSha is null.
        const { host: writer } = open();
        expect(await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: first })).toStrictEqual({
          ok: true,
          value: { branch, headSha: first, previousSha: null },
        });
        expect(
          await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: second, expectedOldSha: first }),
        ).toStrictEqual({
          ok: true,
          value: { branch, headSha: second, previousSha: first },
        });

        history.set(amended, first);
        // A replacement graft must stay outside the isolated object store.
        const replaced = join(cwd, ".git", "refs", "replace");
        mkdirSync(replaced, { recursive: true });
        writeFileSync(join(replaced, amended), `${second}\n`);

        // The frozen mirror contains only objects reachable from the amended commit.
        const frozen = join(cwd, "frozen.git");
        const frozenObjects = join(frozen, "objects");
        mkdirSync(join(frozenObjects, "pack"), { recursive: true });
        git.stores.set(
          frozenObjects,
          new Map([
            [start, undefined],
            [first, start],
            [amended, first],
          ]),
        );

        const pushes = git.pushCount();
        const { host, grants } = open();
        for (const [candidate, source] of [
          [amended, cwd],
          [amended, frozen],
          [first, cwd],
          [second, cwd],
        ] as const) {
          expect(
            failure(
              await host.pushBranch({
                ...push,
                mirrorPath: source,
                headSha: candidate,
                expectedOldSha: second,
              }),
            ),
          ).toStrictEqual({
            kind: "precondition_failed",
            expected: second,
            actual: candidate,
            reason: github.NON_FAST_FORWARD,
            notSent: true,
          });
        }
        if (grants.length !== 0) expect.unreachable();
        expect(git.pushCount()).toBe(pushes);
        expect(git.refs.get(ref)).toBe(second);
      });
    });
  }

  // Why: the application alone decides whether to reload, ignore a signal or shut down.
  it("Git leaves host signal handlers untouched", async () => {
    const handlers = () => (["SIGTERM", "SIGINT", "SIGHUP"] as const).map((name) => process.listeners(name));
    const before = handlers();
    const { host, started } = stall(3000);
    await started;
    const during = handlers();
    await host.dispose();
    expect(during).toStrictEqual(before);
  }, 5000);

  // Why: process.exit cannot wait for disposal, and detached Git would survive it.
  it("the exit hook synchronously kills the live Git group and removes its login folder", async () => {
    const before = process.listeners("exit");
    const { host, started, pending, killed } = stall(3000);
    const { child, config } = await started;
    expect(existsSync(config)).toBe(true);
    for (const hook of process.listeners("exit")) if (!before.includes(hook)) hook(0);
    expect(child.signalCode).toBe("SIGKILL");
    expect(existsSync(dirname(config))).toBe(false);
    await killed;
    await pending;
    expect(process.listeners("exit")).toStrictEqual(before);
    await host.dispose();
  }, 5000);

  // Why: disposal must wait for credential-bearing Git processes and remove their working directories.
  it("dispose stops an active push and waits for cleanup", async () => {
    const { host, pending, started } = stall(3000);
    const { child, cwd } = await started;
    await host.dispose();
    const stopped = child.signalCode;
    const removed = !existsSync(cwd);
    await pending;
    expect([stopped, removed]).toStrictEqual(["SIGKILL", true]);
    if (failure(await host.pushBranch(push)).kind !== "auth_failed") expect.unreachable();
    const reply = await host.probeRef(probe);
    if ((!reply.ok && reply.failure.code) !== "auth_failed") expect.unreachable();
  }, 5000);

  // Why: a kill request can precede exit and a helper can outlive Git.
  it("a deadline waits for Git and ends its descendants", async () => {
    const { pending, started, killed, deadline } = stall(500, true);
    const { child, cwd } = await started;
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    deadline.abort();
    await killed;
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(existsSync(cwd)).toBe(true);
    child.exit("SIGKILL");
    const result = await pending;
    if (failure(result).kind !== "ambiguous") expect.unreachable();
    if (child.signalCode !== "SIGKILL") expect.unreachable();
    if (existsSync(cwd)) expect.unreachable();
  }, 5000);
});
