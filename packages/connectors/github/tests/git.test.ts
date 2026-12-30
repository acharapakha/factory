import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as github from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const now = Date.UTC(2026, 0, 1);
const token = "ghs_synthetic_canary";
const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
const secrets = [token, basic, Buffer.from(token).toString("base64")];
const repo = { owner: "octo", name: "widget" };
const remote = "https://github.com/octo/widget.git";
const branch = "feat/new";
const ref = `refs/heads/${branch}`;
const headSha = "a".repeat(40);
const root = mkdtempSync(join(tmpdir(), "github-test-"));

const mirrorPath = join(root, "mirror");
mkdirSync(join(mirrorPath, ".git", "objects", "aa"), { recursive: true });
mkdirSync(join(mirrorPath, ".git", "objects", "pack"));
const push = { repo, branch, headSha, expectedOldSha: null, mirrorPath };
const probe = { repo, branch, expectedSha: headSha };
const page = { total_count: 1, repositories: [{ full_name: "octo/widget" }] };
const success = { code: 0, stdout: "" };

function open(gitExec?: github.GitExec, scope = page, init: github.GitExec = async () => success, timeoutMs = 5000) {
  const grants: unknown[] = [];
  let waited = 0;
  const host = github.githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => now + waited,
    timeoutMs,
    ...(gitExec && { gitExec: (command) => (command.args[0] === "init" ? init(command) : gitExec(command)) }),
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "GET") return Response.json(scope);
      const body: { permissions: unknown } = await request.json();
      grants.push(body.permissions);
      return Response.json(
        {
          token,
          expires_at: new Date(now + 3600000).toISOString(),
          permissions: body.permissions,
          repository_selection: "selected",
          repositories: scope.repositories,
        },
        { status: 201 },
      );
    },
  });
  const advance = (ms: number) => {
    waited += ms;
  };
  return { advance, host, grants };
}

function failure(result: CodeHostResult<unknown>) {
  if (result.ok) expect.unreachable("expected failure");
  return result.error;
}

const outside = join(mirrorPath, ".git");
const outsideSha = headSha;
const store = join(outside, "objects");
const loose = outsideSha.slice(0, 2);

describe("git", () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    const errors: unknown[] = [];
    for (const close of cleanup.splice(0).reverse()) {
      try {
        close();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // Why: invalid refspecs, ambiguous leases and exploratory work outside its namespace must never reach GitHub.
  it("validates the target, object IDs and both exploratory guards before authentication", async () => {
    const { host, grants } = open(async () => success);
    for (const change of [
      { repo: { ...repo, name: "../other" } },
      { mirrorPath: "" },
      { mirrorPath: "/x\0y" },
      ...["refs/heads/main", "topic/.hidden", "a/-flag", "a.lock/x", "x..y", "a:b", "x\n"].map((branch) => ({
        branch,
      })),
      { headSha: "a".repeat(39) },
      { headSha: "0".repeat(40) },
      { expectedOldSha: "bad" },
      { expectedOldSha: "b".repeat(64) },
    ])
      if (failure(await host.pushBranch({ ...push, ...change })).kind !== "invalid_spec") expect.unreachable();
    for (const change of [{ workType: "poc" }, { branchPolicy: "poc_only" as const, branch: "poc/Upper" }]) {
      const error = failure(await host.pushBranch({ ...push, ...change }));
      if (!(error.kind === "policy_violation" && error.rule === "poc_branch_required")) expect.unreachable();
    }
    for (const change of [{ branch: "--help" }, { expectedSha: "bad" }, { repo: { ...repo, owner: "bad/" } }]) {
      const result = await host.probeRef({ ...probe, ...change });
      if (!(!result.ok && result.failure.code === "invalid_spec")) expect.unreachable();
    }
    if (grants.length !== 0) expect.unreachable();
  });

  // Why: the settle time counts on it. A push that was held up for minutes must not start when its absence may be proved.
  it("a push that would start more than two minutes after its call is not sent", async () => {
    for (const [late, pushes] of [
      [120_000, 1],
      [120_001, 0],
    ] as const) {
      let calls = 0;
      const { host, advance } = open(
        async () => {
          calls += 1;
          return success;
        },
        page,
        async () => {
          advance(late);
          return success;
        },
      );
      if (failure(await host.pushBranch(push)).kind !== "ambiguous") expect.unreachable();
      if (calls !== pushes) expect.unreachable();
    }
  });

  // Why: a grant naming another repository cannot authorize Git.
  it("blocks both operations when the installation cannot prove repository access", async () => {
    let calls = 0;
    const { host } = open(
      async () => {
        calls++;
        return success;
      },
      { ...page, repositories: [{ full_name: "octo/other" }] },
    );
    if (failure(await host.pushBranch(push)).kind !== "auth_failed") expect.unreachable();
    const result = await host.probeRef(probe);
    if (!(!result.ok && result.failure.code === "auth_failed")) expect.unreachable();
    if (calls !== 0) expect.unreachable();
  });

  // Why: the installation credential must only reach Git through the scoped header, without personal settings.
  it("isolates credentials and requests separate write and read grants", async () => {
    const calls: Parameters<github.GitExec>[0][] = [];
    const { host, grants } = open(async (command) => {
      const path = command.env.GIT_CONFIG_GLOBAL ?? "";
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
      expect(statSync(path).mode & 0o777).toBe(0o600);
      calls.push(command);
      return success;
    });
    await host.pushBranch({ ...push, branch: "poc/test-1", workType: "poc" });
    await host.probeRef(probe);
    if (calls.length !== 2) expect.unreachable();
    expect(grants[0]).toStrictEqual({ contents: "write", metadata: "read" });
    expect(grants[1]).toMatchObject({ contents: "read" });
    for (const { args, env } of calls) {
      if (secrets.some((secret) => JSON.stringify({ args, env }).includes(secret))) expect.unreachable();
      if (!(args.includes(remote) && args.includes("core.hooksPath=/dev/null") && args.includes("credential.helper=")))
        expect.unreachable();
      expect(existsSync(dirname(env.GIT_CONFIG_GLOBAL ?? ""))).toBe(false);
      if (env.HOME !== "/nonexistent") expect.unreachable();
      if (env.GIT_TERMINAL_PROMPT !== "0") expect.unreachable();
      if (env.GIT_CONFIG_NOSYSTEM !== "1") expect.unreachable();
      if (env.USER !== undefined) expect.unreachable();
      if (env.SSH_AUTH_SOCK !== undefined) expect.unreachable();
    }
    const args = calls[0]?.args ?? [];
    if (
      !(
        args.includes("core.multiPackIndex=false") &&
        args.includes("--atomic") &&
        args.includes("--no-verify") &&
        args.includes("--force-with-lease=refs/heads/poc/test-1:")
      )
    )
      expect.unreachable();
    if (!args.includes(`${headSha}:refs/heads/poc/test-1`)) expect.unreachable();
  });

  it("a remote refusal leaves its diagnostics behind", async () => {
    const { host } = open(async () => ({
      code: 1,
      stdout: `!\t${headSha}:${ref}\t[remote rejected] (${secrets.join(" ")})\n`,
    }));
    const error = failure(await host.pushBranch(push));
    if (!(error.kind === "precondition_failed" && error.reason === "remote_rejected")) expect.unreachable();
    if (secrets.some((secret) => JSON.stringify(error).includes(secret))) expect.unreachable();
  });

  // Why: a broken connection may follow a committed write. Diagnostics cannot prove rejection or escape to callers.
  it("never retries an uncertain push or returns Git diagnostics", async () => {
    const noise = `${secrets.join(" ")} [rejected] (stale info)`;
    for (const execute of [
      async () => ({ code: 128, stdout: noise, stderr: noise }),
      async () => ({ code: 0, stdout: noise }),
      async () => ({ code: 1, stdout: `!\t${headSha}:${ref}\t[rejected] (stale info)\n`, timedOut: true }),
      async () => ({ code: null, stdout: noise }),
      async () => {
        throw new Error(noise);
      },
    ]) {
      let calls = 0;
      let directory = "";
      const { host } = open(async ({ env }) => {
        calls++;
        directory = dirname(env.GIT_CONFIG_GLOBAL ?? "");
        return execute();
      });
      const error = failure(await host.pushBranch(push));
      expect(existsSync(directory)).toBe(false);
      if (!(error.kind === "ambiguous" && error.operation === "git_push")) expect.unreachable();
      if (secrets.some((secret) => JSON.stringify(error).includes(secret))) expect.unreachable();
      if (calls !== 1) expect.unreachable();
    }
  });

  // Why: a failed listing or a partial or unrelated ref must never be treated as absence or success.
  it("rejects malformed, failed and interrupted remote reads without echoing their output", async () => {
    for (const reply of [
      { code: 128, stdout: "" },
      { code: null, stdout: "" },
      { code: 2, stdout: token },
      success,
      ...[token, basic, `${headSha}\t${ref}-other\n`, `${headSha}\t${ref}\n`.repeat(2), `bad\t${ref}\n`].map(
        (stdout) => ({ code: 0, stdout }),
      ),
    ]) {
      const { host } = open(async () => reply);
      const result = await host.probeRef(probe);
      if (result.ok) expect.unreachable();
      if (secrets.some((secret) => JSON.stringify(result).includes(secret))) expect.unreachable();
    }
  });

  for (const [kind, path, link, contents] of [
    ["alternates", "objects/info/alternates", null, store],
    ["http-alternates", "objects/info/http-alternates", null, store],
    ["objects link", "objects", store],
    ["objects file", "objects", null, ""],
    [".git link", ".", outside],
    ["linked bare root", ".", outside],
    [".git file", ".", null, `gitdir: ${outside}`],
    ["loose link", `objects/${loose}`, join(store, loose)],
    ["pack link", "objects/pack", join(store, "pack")],
  ] as const) {
    it(`rejects a mirror with ${kind} before Git or authentication`, async () => {
      const cwd = mkdtempSync(join(root, "source-"));
      const entry = join(cwd, ".git", path);
      mkdirSync(dirname(entry), { recursive: true });
      if (link) symlinkSync(link, entry);
      else writeFileSync(entry, `${contents}\n`);
      const source = kind === "linked bare root" ? `${entry}/` : cwd;
      let starts = 0;
      const { host, grants } = open(
        async () => expect.unreachable(),
        page,
        async () => {
          starts++;
          return success;
        },
      );
      const result = await host.pushBranch({ ...push, mirrorPath: source, headSha: outsideSha });
      expect({ starts, grants: grants.length, outcome: result.ok ? "pushed" : result.error.kind }).toStrictEqual({
        starts: 0,
        grants: 0,
        outcome: "invalid_spec",
      });
      expect(failure(result)).toMatchObject({ field: "mirrorPath" });
    });
  }

  // Why: an invalid deadline must not start Git or become a retryable setup failure.
  it("checks options before preparing either repository", async () => {
    let starts = 0;
    const { host, grants } = open(
      async () => success,
      page,
      async () => {
        starts++;
        return { code: null, stdout: "" };
      },
      0,
    );
    const error = failure(await host.pushBranch(push));
    const reply = await host.probeRef(probe);
    expect([error.kind, reply.ok || reply.failure.code, starts, grants.length]).toStrictEqual([
      "invalid_spec",
      "invalid_spec",
      0,
      0,
    ]);
  });

  // Why: a committed update stays successful if the temporary folder cannot be removed.
  it("cleanup failure preserves a successful push receipt", async () => {
    const { host } = open(async ({ cwd }) => {
      const locked = join(cwd, "locked");
      mkdirSync(locked);
      writeFileSync(join(locked, "file"), "");
      chmodSync(locked, 0);
      cleanup.push(() => {
        if (existsSync(locked)) chmodSync(locked, 0o700);
        rmSync(cwd, { recursive: true, force: true });
      });
      return { code: 0, stdout: `*\t${headSha}:${ref}\t[new branch]\n` };
    });
    if ((await host.pushBranch(push)).ok !== true) expect.unreachable();
  });

  // Why: spawn can fail before creating either a process or a pipe, with no close event.
  describe("Git startup failures", () => {
    let kill: ReturnType<typeof spyOn<typeof process, "kill">>;
    beforeEach(() => {
      kill = spyOn(process, "kill").mockReturnValue(true);
    });
    afterEach(() => {
      kill.mockRestore();
    });

    for (const mode of ["ENOENT", "EMFILE", "EBADF", "no stdout"]) {
      it(`Git startup failure (${mode}) returns unavailable before authentication`, async () => {
        const execute = github.gitExecutor(() => {
          if (mode === "EBADF") throw Object.assign(new Error(mode), { code: mode });
          const child = Object.assign(new EventEmitter(), {
            pid: mode === "no stdout" ? 100 : undefined,
            stdin: null,
            stdout: null,
          });
          if (mode === "no stdout")
            queueMicrotask(() => {
              child.emit("exit", 0);
              child.emit("close", 0);
            });
          else queueMicrotask(() => child.emit("error", Object.assign(new Error(mode), { code: mode })));
          return child;
        });
        const { host, grants } = open(execute, { ...page, repositories: [] }, execute);
        if (failure(await host.pushBranch(push)).kind !== "unavailable") expect.unreachable();
        const result = await host.probeRef(probe);
        if (!(!result.ok && result.failure.code === "upstream_unavailable")) expect.unreachable();
        if (grants.length !== 0) expect.unreachable();
        await host.dispose();
      });
    }
  });

  // Why: an incomplete or unreadable mirror must fail closed before minting write credentials, and a forced-update flag from Git can never count as a fast-forward receipt.
  describe("unverified mirror ancestry", () => {
    let cwd: string;
    beforeEach(() => {
      cwd = mkdtempSync(join(tmpdir(), "github-unverified-"));
    });
    afterEach(() => rmSync(cwd, { recursive: true, force: true }));

    it("fails closed on unverified mirror ancestry, local ancestry timeouts and forced-update receipts", async () => {
      mkdirSync(join(cwd, ".git", "objects"), { recursive: true });
      const [c1, c3, tag, missing] = ["1", "3", "4", "e"].map((digit) => digit.repeat(40));
      if (!c1 || !c3 || !tag || !missing) expect.unreachable();

      let pushes = 0;
      const { host, grants } = open(async (command) => {
        const { args } = command;
        if (args.includes("push")) pushes++;
        if (args.includes("cat-file")) {
          const id = args.at(-1);
          if (id === missing) return { code: 128, stdout: "" };
          return { code: 0, stdout: id === tag ? "tag\n" : "commit\n" };
        }
        if (args.includes("merge-base") || args.includes("rev-list")) return { code: 128, stdout: "" };
        expect.unreachable(args.join(" "));
      });
      for (const [oldSha, nextSha, reason] of [
        [c1, missing, "host_unreadable"],
        [c1, tag, "ancestry_unverified"],
        [tag, c1, "ancestry_unverified"],
        [c1, c3, "host_unreadable"],
        [missing, c3, "host_unreadable"],
      ] as const) {
        expect(
          failure(await host.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: oldSha, headSha: nextSha })),
        ).toStrictEqual({
          kind: "precondition_failed",
          expected: oldSha,
          actual: nextSha,
          reason,
          notSent: true,
        });
      }
      if (grants.length !== 0) expect.unreachable();
      if (pushes !== 0) expect.unreachable();

      let timedOutPushes = 0;
      const { host: slowHost, grants: slowGrants } = open(async (command) => {
        if (command.args.includes("push")) timedOutPushes++;
        return { code: null, stdout: "", timedOut: true };
      });
      expect(
        failure(await slowHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })),
      ).toStrictEqual({
        kind: "precondition_failed",
        expected: c1,
        actual: c3,
        reason: "host_unreadable",
        notSent: true,
      });
      if (slowGrants.length !== 0) expect.unreachable();
      if (timedOutPushes !== 0) expect.unreachable();

      const { host: spawnFailedHost, grants: spawnFailedGrants } = open(async (command) => {
        if (command.args.includes("cat-file"))
          return command.args.at(-1) === c3 ? { code: 0, stdout: "commit\n" } : { code: null, stdout: "" };
        if (command.args.includes("rev-list")) return { code: 0, stdout: "" };
        expect.unreachable(`unexpected command: ${command.args.join(" ")}`);
      });
      expect(
        failure(await spawnFailedHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })),
      ).toStrictEqual({
        kind: "precondition_failed",
        expected: c1,
        actual: c3,
        reason: "host_unreadable",
        notSent: true,
      });
      if (spawnFailedGrants.length !== 0) expect.unreachable();

      const { host: forcedHost } = open(async (command) => {
        if (command.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
        if (command.args.includes("merge-base")) return { code: 0, stdout: "" };
        return { code: 0, stdout: `+\t${c3}:${ref}\t${c1}...${c3} (forced update)\n` };
      });
      if (
        failure(await forcedHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })).kind !==
        "ambiguous"
      )
        expect.unreachable();
    });
  });
});
