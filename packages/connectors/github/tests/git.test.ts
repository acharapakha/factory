import { afterAll, afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import childProcess, { ChildProcess, execFile, execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import * as github from "@acharapakha/factory-connectors/github";
import type { CodeHostResult } from "@acharapakha/factory-ports/code-host";

afterEach(() => {
  mock.restore();
});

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
const env = { PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const root = mkdtempSync(join(tmpdir(), "github-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const mirrorPath = join(root, "mirror");
function local(...args: string[]) {
  return execFileSync(
    "git",
    ["-c", "init.defaultBranch=main", "-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args],
    { env, cwd: root, encoding: "utf8" },
  ).trim();
}
local("init", "--template=", "--object-format=sha1", mirrorPath);
local("-C", mirrorPath, "commit", "--allow-empty", "-m", "outside");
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

// Why: invalid refspecs, ambiguous leases and exploratory work outside its namespace must never reach GitHub.
test("validates the target, object IDs and both exploratory guards before authentication", async () => {
  const { host, grants } = open(async () => success);
  for (const change of [
    { repo: { ...repo, name: "../other" } },
    { mirrorPath: "" },
    { mirrorPath: "/x\0y" },
    ...["refs/heads/main", "topic/.hidden", "a/-flag", "a.lock/x", "x..y", "a:b", "x\n"].map((branch) => ({ branch })),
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
test("a push that would start more than two minutes after its call is not sent", async () => {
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
test("blocks both operations when the installation cannot prove repository access", async () => {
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
test("isolates credentials and requests separate write and read grants", async () => {
  const calls: Parameters<github.GitExec>[0][] = [];
  const { host, grants } = open(async (command) => {
    calls.push(command);
    return success;
  });
  await host.pushBranch({ ...push, branch: "poc/test-1", workType: "poc" });
  await host.probeRef(probe);
  if (calls.length !== 2) expect.unreachable();
  expect(grants[0]).toStrictEqual({ contents: "write", metadata: "read" });
  expect(grants[1]).toMatchObject({ contents: "read" });
  for (const { args, env } of calls) {
    if (secrets.some((secret) => args.join(" ").includes(secret))) expect.unreachable();
    if (!(args.includes(remote) && args.includes("core.hooksPath=/dev/null") && args.includes("credential.helper=")))
      expect.unreachable();
    if (!(env.GIT_CONFIG_VALUE_0 === `Authorization: Basic ${basic}`)) expect.unreachable();
    if (env.GIT_CONFIG_KEY_0 !== "http.https://github.com/.extraHeader") expect.unreachable();
    if (env.GIT_CONFIG_COUNT !== "1") expect.unreachable();
    if (env.HOME !== "/nonexistent") expect.unreachable();
    if (env.GIT_TERMINAL_PROMPT !== "0") expect.unreachable();
    if (env.GIT_CONFIG_GLOBAL !== "/dev/null") expect.unreachable();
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

test("a remote refusal leaves its diagnostics behind", async () => {
  const { host } = open(async () => ({
    code: 1,
    stdout: `!\t${headSha}:${ref}\t[remote rejected] (${secrets.join(" ")})\n`,
  }));
  const error = failure(await host.pushBranch(push));
  if (!(error.kind === "precondition_failed" && error.reason === "remote_rejected")) expect.unreachable();
  if (secrets.some((secret) => JSON.stringify(error).includes(secret))) expect.unreachable();
});

// Why: a broken connection may follow a committed write. Diagnostics cannot prove rejection or escape to callers.
test("never retries an uncertain push or returns Git diagnostics", async () => {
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
    const { host } = open(async () => {
      calls++;
      return execute();
    });
    const error = failure(await host.pushBranch(push));
    if (!(error.kind === "ambiguous" && error.operation === "git_push")) expect.unreachable();
    if (secrets.some((secret) => JSON.stringify(error).includes(secret))) expect.unreachable();
    if (calls !== 1) expect.unreachable();
  }
});

// Why: a failed listing or a partial or unrelated ref must never be treated as absence or success.
test("rejects malformed, failed and interrupted remote reads without echoing their output", async () => {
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

const runGit: github.GitExec = async ({ args, env, cwd, timeoutMs, signal }) => {
  try {
    const { stdout } = await promisify(execFile)("git", args, { cwd, env, timeout: timeoutMs, signal });
    return { code: 0, stdout };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      typeof error.code === "number" &&
      "stdout" in error &&
      typeof error.stdout === "string"
    )
      return { code: error.code, stdout: error.stdout };
    throw error;
  }
};

function redirect(destination: string): github.GitExec {
  return (command) => runGit({ ...command, args: command.args.map((arg) => (arg === remote ? destination : arg)) });
}

// Why: an apparently empty mirror can borrow an unrelated repository's commits.
const outside = join(mirrorPath, ".git");
const outsideSha = local("-C", mirrorPath, "rev-parse", "HEAD");
const store = join(outside, "objects");
const loose = outsideSha.slice(0, 2);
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
  test(`rejects a mirror with ${kind} before Git or authentication`, async () => {
    const cwd = mkdtempSync(join(root, "source-"));
    const target = join(cwd, "remote.git");
    local("init", "--bare", "--template=", target);
    const entry = join(cwd, ".git", path);
    mkdirSync(dirname(entry), { recursive: true });
    if (link) symlinkSync(link, entry);
    else writeFileSync(entry, `${contents}\n`);
    const source = kind === "linked bare root" ? `${entry}/` : cwd;
    let starts = 0;
    const { host, grants } = open(redirect(target), page, (command) => {
      starts++;
      return runGit(command);
    });
    const result = await host.pushBranch({ ...push, mirrorPath: source, headSha: outsideSha });
    expect({ starts, grants: grants.length, outcome: result.ok ? "pushed" : result.error.kind }).toStrictEqual({
      starts: 0,
      grants: 0,
      outcome: "invalid_spec",
    });
    expect(failure(result)).toMatchObject({ field: "mirrorPath" });
  });
}

// Why: a parent repository can redirect a credentialed probe through its URL settings.
test("isolates probes even when the temporary path contains a colon", async () => {
  const parent = join(root, "parent:repo");
  local("init", "--template=", parent);
  const target = join(root, "empty.git");
  local("init", "--bare", "--template=", target);
  local("-C", parent, "config", `url.${root}/missing.insteadOf`, target);
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = parent;
  onTestFinished(() => {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  });
  const { host } = open(redirect(target), page, runGit);
  const reply = await host.probeRef(probe);
  if ((reply.ok ? reply.result.variant : reply.failure.code) !== "absent") expect.unreachable();
});

// Why: an invalid deadline must not start Git or become a retryable setup failure.
test("checks options before preparing either repository", async () => {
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
test("cleanup failure preserves a successful push receipt", async () => {
  const { host } = open(async ({ cwd }) => {
    const locked = join(cwd, "locked");
    mkdirSync(locked);
    writeFileSync(join(locked, "file"), "");
    chmodSync(locked, 0);
    onTestFinished(() => {
      if (existsSync(locked)) chmodSync(locked, 0o700);
      rmSync(cwd, { recursive: true, force: true });
    });
    return { code: 0, stdout: `*\t${headSha}:${ref}\t[new branch]\n` };
  });
  if ((await host.pushBranch(push)).ok !== true) expect.unreachable();
});

for (const format of ["sha1", "sha256"]) {
  // Why: only real Git can prove the lease survives concurrent writers, and a lost reply requires remote evidence.
  test(`pushes and reconciles ${format} branches against a bare remote`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), "github-push-"));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const git = (...args: string[]) => local("-C", cwd, ...args);
    const destination = join(cwd, "remote.git");
    const mirrorPath = join(cwd, ".git");
    git("init", "--template=", `--object-format=${format}`, ".");
    git("init", "--bare", "--template=", `--object-format=${format}`, destination);
    function commit(message: string) {
      git("commit", "--allow-empty", "-m", message);
      return git("rev-parse", "HEAD");
    }
    const first = commit("first");
    const second = commit("second");
    const third = commit("third");
    const fourth = commit("fourth");
    const marker = join(cwd, "unexpected");
    const trap = `touch "${marker}"; exit 1`;
    writeFileSync(join(cwd, "pre-push"), `#!/bin/sh\n${trap}\n`, { mode: 0o755 });
    git("config", "core.hooksPath", cwd);
    git("config", "credential.helper", `!${trap}`);
    git("config", `url.${cwd}/wrong.pushInsteadOf`, destination);
    const config = readFileSync(join(mirrorPath, "config"));
    let drop = false;
    let advanceBeforePush = false;
    const send = redirect(destination);
    const { host } = open(
      async (command) => {
        if ((command.args.includes("push") || command.args.includes("ls-remote")) && !command.args.includes(remote))
          throw new Error("unexpected remote");
        if (advanceBeforePush && command.args.includes("push")) {
          advanceBeforePush = false;
          git("--git-dir", destination, "fetch", "--quiet", "--no-tags", mirrorPath, `${second}:${ref}`);
        }
        const reply = await send(command);
        if (drop && command.args.includes("push")) throw new Error("lost reply");
        return reply;
      },
      page,
      runGit,
    );
    const read = (expectedSha: string) => host.probeRef({ ...probe, expectedSha });
    const write = (headSha: string, expectedOldSha: string | null) =>
      host.pushBranch({ ...push, mirrorPath: format === "sha1" ? cwd : mirrorPath, headSha, expectedOldSha });
    const evidence = { probe: "ref_equals_sha", observedAtMs: now, branch };
    expect<unknown>(await read(first)).toStrictEqual({
      ok: true,
      result: { variant: "absent", authoritative: true, observedAt: now, evidence: { ...evidence, headSha: null } },
    });
    expect(await write(first, null)).toStrictEqual({ ok: true, value: { branch, headSha: first, previousSha: null } });
    if (failure(await write(second, null)).kind !== "precondition_failed") expect.unreachable();
    if (failure(await write(first, null)).kind !== "precondition_failed") expect.unreachable();
    // The competing update lands before Git advertises the ref, while third is still a fast-forward from second.
    advanceBeforePush = true;
    expect(failure(await write(third, first))).toMatchObject({
      kind: "precondition_failed",
      reason: "Stale ref lease",
    });
    const conflict = await read(third);
    if (!(conflict.ok && conflict.result.variant === "present_conflicting")) expect.unreachable();
    expect(conflict.result.difference.mismatches).toStrictEqual([
      { field: "headSha", expected: third, actual: second },
    ]);
    drop = true;
    if (failure(await write(fourth, second)).kind !== "ambiguous") expect.unreachable();
    expect<unknown>(await read(fourth)).toStrictEqual({
      ok: true,
      result: { variant: "present_matching", targetId: ref, evidence: { ...evidence, headSha: fourth } },
    });
    expect(git("--git-dir", destination, "rev-parse", ref)).toBe(fourth);
    if (existsSync(marker)) expect.unreachable();
    if (!config.equals(readFileSync(join(mirrorPath, "config")))) expect.unreachable();
  });

  // Why: once a branch was pushed, rewriting, rolling back or re-pushing the same commit would overwrite approved history, including in a packed frozen mirror where the old commit is omitted.
  test(`requires a strict fast-forward for ${format} pushes onto an existing branch before authentication or sending`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), "github-ff-"));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const git = (...args: string[]) => local("-C", cwd, ...args);
    const destination = join(cwd, "remote.git");
    git("init", "--template=", `--object-format=${format}`, ".");
    git("init", "--bare", "--template=", `--object-format=${format}`, destination);
    git("commit", "--allow-empty", "-m", "root");
    git("commit", "--allow-empty", "-m", "draft");
    // Amendment before the first push remains allowed because expectedOldSha is null.
    git("commit", "--amend", "--allow-empty", "-m", "first");
    const first = git("rev-parse", "HEAD");
    git("commit", "--allow-empty", "-m", "second");
    const second = git("rev-parse", "HEAD");

    const send = redirect(destination);
    const { host: writer } = open(send, page, runGit);
    expect(await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: first })).toStrictEqual({
      ok: true,
      value: { branch, headSha: first, previousSha: null },
    });
    expect(await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: second, expectedOldSha: first })).toStrictEqual(
      {
        ok: true,
        value: { branch, headSha: second, previousSha: first },
      },
    );

    git("commit", "--amend", "--allow-empty", "-m", "second-amended");
    const amended = git("rev-parse", "HEAD");
    // Even a forged replace graft in the mirror must not disguise an amended commit as a descendant.
    git("replace", "--graft", amended, second);

    // Build a runner-style frozen bare mirror containing only objects reachable from the amended commit.
    const frozen = join(cwd, "frozen.git");
    git("init", "--bare", "--template=", `--object-format=${format}`, frozen);
    execFileSync("git", ["-C", frozen, "pack-objects", "--revs", "--no-reuse-object", "objects/pack/pack"], {
      env: { ...env, GIT_OBJECT_DIRECTORY: join(cwd, ".git", "objects") },
      input: `${amended}\n`,
    });

    let pushes = 0;
    const { host, grants } = open(
      (command) => {
        if (command.args.includes("push")) pushes++;
        return send(command);
      },
      page,
      runGit,
    );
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
    if (pushes !== 0) expect.unreachable();
    expect(git("--git-dir", destination, "rev-parse", ref)).toBe(second);
  });
}

// Why: an incomplete or unreadable mirror must fail closed before minting write credentials, and a forced-update flag from Git can never count as a fast-forward receipt.
test("fails closed on unverified mirror ancestry, local ancestry timeouts and forced-update receipts", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "github-unverified-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => local("-C", cwd, ...args);
  git("init", "--template=", "--object-format=sha1", ".");
  git("commit", "--allow-empty", "-m", "c1");
  const c1 = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-m", "c2");
  const c2 = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-m", "c3");
  const c3 = git("rev-parse", "HEAD");
  git("tag", "-a", "v1", c3, "-m", "annotated");
  const tag = git("rev-parse", "v1");
  rmSync(join(cwd, ".git", "objects", c2.slice(0, 2), c2.slice(2)));
  const missing = "e".repeat(40);

  let pushes = 0;
  const { host, grants } = open(
    (command) => {
      if (command.args.includes("push")) pushes++;
      return runGit(command);
    },
    page,
    runGit,
  );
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

// Why: spawn can fail before creating either a process or a pipe, with no close event.
for (const mode of ["ENOENT", "EMFILE", "EBADF", "no stdout"]) {
  test(`Git startup failure (${mode}) returns unavailable before authentication`, async () => {
    const spawn = childProcess.spawn;
    spyOn(childProcess, "spawn").mockImplementation(() => {
      if (mode === "ENOENT") return spawn(join(root, "missing"));
      if (mode === "EBADF") throw new Error(mode);
      if (mode === "no stdout") return spawn("true", { detached: true, stdio: "ignore" });
      const child = new ChildProcess();
      process.nextTick(() => child.emit("error", new Error(mode)));
      return child;
    });
    const { host, grants } = open(undefined, { ...page, repositories: [] });
    if (failure(await host.pushBranch(push)).kind !== "unavailable") expect.unreachable();
    const result = await host.probeRef(probe);
    if (!(!result.ok && result.failure.code === "upstream_unavailable")) expect.unreachable();
    if (grants.length !== 0) expect.unreachable();
    await host.dispose();
  }, 3000);
}

// Exercise the default runner offline by substituting a local Git alias for the push.
function stall(timeoutMs: number) {
  const marker = join(mkdtempSync(join(root, "stall-")), "survived");
  const started = Promise.withResolvers<{ child: ChildProcess; cwd: string }>();
  function intercept(message: unknown) {
    const {
      process: child,
      options: { args, cwd },
    } = message as { process: ChildProcess; options: { args: string[]; cwd: string } };
    if (!args.includes("push")) return;
    args.splice(1, args.length, "-c", `alias.stall=!echo ready && (sleep 1 && touch "${marker}") & wait`, "stall");
    child.once("spawn", () => child.stdout?.once("data", () => started.resolve({ child, cwd })));
  }
  const channel = "tracing:child_process.spawn:start";
  subscribe(channel, intercept);
  onTestFinished(() => {
    unsubscribe(channel, intercept);
  });
  const { host } = open(undefined, page, undefined, timeoutMs);
  const pending = host.pushBranch(push);
  return { host, pending, started: started.promise, marker };
}

// Why: the application alone decides whether to reload, ignore a signal or shut down.
test("Git leaves host signal handlers untouched", async () => {
  const handlers = () => (["SIGTERM", "SIGINT", "SIGHUP"] as const).map((name) => process.listeners(name));
  const before = handlers();
  const { host, started } = stall(3000);
  await started;
  const during = handlers();
  await host.dispose();
  expect(during).toStrictEqual(before);
}, 5000);

// Why: process.exit cannot wait for disposal, and detached Git would survive it.
test("the exit hook synchronously kills the live Git group and is removed afterwards", async () => {
  const before = process.listeners("exit");
  const { host, started, pending } = stall(3000);
  const { child } = await started;
  const kill = spyOn(process, "kill");
  for (const hook of process.listeners("exit")) if (!before.includes(hook)) hook(0);
  const killed = kill.mock.calls.some(
    ({ arguments: [pid, signal] }) => pid === -Number(child.pid) && signal === "SIGKILL",
  );
  await pending;
  if (!killed) expect.unreachable();
  if (child.signalCode !== "SIGKILL") expect.unreachable();
  expect(process.listeners("exit")).toStrictEqual(before);
  await host.dispose();
}, 5000);

// Why: disposal must wait for credential-bearing Git processes and remove their working directories.
test("dispose stops an active push and waits for cleanup", async () => {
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
test("a deadline waits for Git and ends its descendants", async () => {
  const { pending, started, marker } = stall(500);
  const { child, cwd } = await started;
  const kill = process.kill;
  spyOn(process, "kill").mockImplementation((pid: number, signal: NodeJS.Signals) => {
    if (pid !== -(child.pid ?? 0)) return kill(pid, signal);
    setTimeout(() => kill(pid, signal), 100);
    return true;
  });
  const result = await pending;
  if (failure(result).kind !== "ambiguous") expect.unreachable();
  if (child.signalCode !== "SIGKILL") expect.unreachable();
  if (existsSync(cwd)) expect.unreachable();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  if (existsSync(marker)) expect.unreachable();
}, 5000);
