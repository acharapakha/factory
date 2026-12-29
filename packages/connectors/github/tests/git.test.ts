import assert from "node:assert/strict";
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
import { after, type TestContext, test } from "node:test";
import { promisify } from "node:util";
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
const env = { PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const root = mkdtempSync(join(tmpdir(), "github-test-"));
after(() => rmSync(root, { recursive: true, force: true }));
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
  if (result.ok) assert.fail("expected failure");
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
    assert.equal(failure(await host.pushBranch({ ...push, ...change })).kind, "invalid_spec");
  for (const change of [{ workType: "poc" }, { branchPolicy: "poc_only" as const, branch: "poc/Upper" }]) {
    const error = failure(await host.pushBranch({ ...push, ...change }));
    assert.ok(error.kind === "policy_violation" && error.rule === "poc_branch_required");
  }
  for (const change of [{ branch: "--help" }, { expectedSha: "bad" }, { repo: { ...repo, owner: "bad/" } }]) {
    const result = await host.probeRef({ ...probe, ...change });
    assert.ok(!result.ok && result.failure.code === "invalid_spec");
  }
  assert.equal(grants.length, 0);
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
    assert.equal(failure(await host.pushBranch(push)).kind, "ambiguous");
    assert.equal(calls, pushes);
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
  assert.equal(failure(await host.pushBranch(push)).kind, "auth_failed");
  const result = await host.probeRef(probe);
  assert.ok(!result.ok && result.failure.code === "auth_failed");
  assert.equal(calls, 0);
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
  assert.equal(calls.length, 2);
  assert.deepEqual(grants[0], { contents: "write", metadata: "read" });
  assert.partialDeepStrictEqual(grants[1], { contents: "read" });
  for (const { args, env } of calls) {
    assert.ok(!secrets.some((secret) => args.join(" ").includes(secret)));
    assert.ok(
      args.includes(remote) && args.includes("core.hooksPath=/dev/null") && args.includes("credential.helper="),
    );
    assert.ok(env.GIT_CONFIG_VALUE_0 === `Authorization: Basic ${basic}`);
    assert.equal(env.GIT_CONFIG_KEY_0, "http.https://github.com/.extraHeader");
    assert.equal(env.GIT_CONFIG_COUNT, "1");
    assert.equal(env.HOME, "/nonexistent");
    assert.equal(env.GIT_TERMINAL_PROMPT, "0");
    assert.equal(env.GIT_CONFIG_GLOBAL, "/dev/null");
    assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
    assert.equal(env.USER, undefined);
    assert.equal(env.SSH_AUTH_SOCK, undefined);
  }
  const args = calls[0]?.args ?? [];
  assert.ok(
    args.includes("core.multiPackIndex=false") &&
      args.includes("--atomic") &&
      args.includes("--no-verify") &&
      args.includes("--force-with-lease=refs/heads/poc/test-1:"),
  );
  assert.ok(args.includes(`${headSha}:refs/heads/poc/test-1`));
});

test("a remote refusal leaves its diagnostics behind", async () => {
  const { host } = open(async () => ({
    code: 1,
    stdout: `!\t${headSha}:${ref}\t[remote rejected] (${secrets.join(" ")})\n`,
  }));
  const error = failure(await host.pushBranch(push));
  assert.ok(error.kind === "precondition_failed" && error.reason === "remote_rejected");
  assert.ok(!secrets.some((secret) => JSON.stringify(error).includes(secret)));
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
    assert.ok(error.kind === "ambiguous" && error.operation === "git_push");
    assert.ok(!secrets.some((secret) => JSON.stringify(error).includes(secret)));
    assert.equal(calls, 1);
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
    assert.ok(!result.ok);
    assert.ok(!secrets.some((secret) => JSON.stringify(result).includes(secret)));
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
    assert.deepEqual(
      { starts, grants: grants.length, outcome: result.ok ? "pushed" : result.error.kind },
      { starts: 0, grants: 0, outcome: "invalid_spec" },
    );
    assert.partialDeepStrictEqual(failure(result), { field: "mirrorPath" });
  });
}

// Why: a parent repository can redirect a credentialed probe through its URL settings.
test("isolates probes even when the temporary path contains a colon", async (t) => {
  const parent = join(root, "parent:repo");
  local("init", "--template=", parent);
  const target = join(root, "empty.git");
  local("init", "--bare", "--template=", target);
  local("-C", parent, "config", `url.${root}/missing.insteadOf`, target);
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = parent;
  t.after(() => {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  });
  const { host } = open(redirect(target), page, runGit);
  const reply = await host.probeRef(probe);
  assert.equal(reply.ok ? reply.result.variant : reply.failure.code, "absent");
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
  assert.deepEqual(
    [error.kind, reply.ok || reply.failure.code, starts, grants.length],
    ["invalid_spec", "invalid_spec", 0, 0],
  );
});

// Why: a committed update stays successful if the temporary folder cannot be removed.
test("cleanup failure preserves a successful push receipt", async (t) => {
  const { host } = open(async ({ cwd }) => {
    const locked = join(cwd, "locked");
    mkdirSync(locked);
    writeFileSync(join(locked, "file"), "");
    chmodSync(locked, 0);
    t.after(() => {
      if (existsSync(locked)) chmodSync(locked, 0o700);
      rmSync(cwd, { recursive: true, force: true });
    });
    return { code: 0, stdout: `*\t${headSha}:${ref}\t[new branch]\n` };
  });
  assert.equal((await host.pushBranch(push)).ok, true);
});

for (const format of ["sha1", "sha256"]) {
  // Why: only real Git can prove the lease survives concurrent writers, and a lost reply requires remote evidence.
  test(`pushes and reconciles ${format} branches against a bare remote`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "github-push-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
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
    assert.deepEqual(await read(first), {
      ok: true,
      result: { variant: "absent", authoritative: true, observedAt: now, evidence: { ...evidence, headSha: null } },
    });
    assert.deepEqual(await write(first, null), { ok: true, value: { branch, headSha: first, previousSha: null } });
    assert.equal(failure(await write(second, null)).kind, "precondition_failed");
    assert.equal(failure(await write(first, null)).kind, "precondition_failed");
    // The competing update lands before Git advertises the ref, while third is still a fast-forward from second.
    advanceBeforePush = true;
    assert.partialDeepStrictEqual(failure(await write(third, first)), {
      kind: "precondition_failed",
      reason: "Stale ref lease",
    });
    const conflict = await read(third);
    assert.ok(conflict.ok && conflict.result.variant === "present_conflicting");
    assert.deepEqual(conflict.result.difference.mismatches, [{ field: "headSha", expected: third, actual: second }]);
    drop = true;
    assert.equal(failure(await write(fourth, second)).kind, "ambiguous");
    assert.deepEqual(await read(fourth), {
      ok: true,
      result: { variant: "present_matching", targetId: ref, evidence: { ...evidence, headSha: fourth } },
    });
    assert.equal(git("--git-dir", destination, "rev-parse", ref), fourth);
    assert.ok(!existsSync(marker));
    assert.ok(config.equals(readFileSync(join(mirrorPath, "config"))));
  });

  // Why: once a branch was pushed, rewriting, rolling back or re-pushing the same commit would overwrite approved history, including in a packed frozen mirror where the old commit is omitted.
  test(`requires a strict fast-forward for ${format} pushes onto an existing branch before authentication or sending`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "github-ff-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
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
    assert.deepEqual(await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: first }), {
      ok: true,
      value: { branch, headSha: first, previousSha: null },
    });
    assert.deepEqual(await writer.pushBranch({ ...push, mirrorPath: cwd, headSha: second, expectedOldSha: first }), {
      ok: true,
      value: { branch, headSha: second, previousSha: first },
    });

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
      assert.deepEqual(
        failure(
          await host.pushBranch({
            ...push,
            mirrorPath: source,
            headSha: candidate,
            expectedOldSha: second,
          }),
        ),
        {
          kind: "precondition_failed",
          expected: second,
          actual: candidate,
          reason: github.NON_FAST_FORWARD,
          notSent: true,
        },
      );
    }
    assert.equal(grants.length, 0);
    assert.equal(pushes, 0);
    assert.equal(git("--git-dir", destination, "rev-parse", ref), second);
  });
}

// Why: an incomplete or unreadable mirror must fail closed before minting write credentials, and a forced-update flag from Git can never count as a fast-forward receipt.
test("fails closed on unverified mirror ancestry, local ancestry timeouts and forced-update receipts", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "github-unverified-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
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
    assert.deepEqual(
      failure(await host.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: oldSha, headSha: nextSha })),
      {
        kind: "precondition_failed",
        expected: oldSha,
        actual: nextSha,
        reason,
        notSent: true,
      },
    );
  }
  assert.equal(grants.length, 0);
  assert.equal(pushes, 0);

  let timedOutPushes = 0;
  const { host: slowHost, grants: slowGrants } = open(async (command) => {
    if (command.args.includes("push")) timedOutPushes++;
    return { code: null, stdout: "", timedOut: true };
  });
  assert.deepEqual(failure(await slowHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })), {
    kind: "precondition_failed",
    expected: c1,
    actual: c3,
    reason: "host_unreadable",
    notSent: true,
  });
  assert.equal(slowGrants.length, 0);
  assert.equal(timedOutPushes, 0);

  const { host: spawnFailedHost, grants: spawnFailedGrants } = open(async (command) => {
    if (command.args.includes("cat-file"))
      return command.args.at(-1) === c3 ? { code: 0, stdout: "commit\n" } : { code: null, stdout: "" };
    if (command.args.includes("rev-list")) return { code: 0, stdout: "" };
    assert.fail(`unexpected command: ${command.args.join(" ")}`);
  });
  assert.deepEqual(
    failure(await spawnFailedHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })),
    {
      kind: "precondition_failed",
      expected: c1,
      actual: c3,
      reason: "host_unreadable",
      notSent: true,
    },
  );
  assert.equal(spawnFailedGrants.length, 0);

  const { host: forcedHost } = open(async (command) => {
    if (command.args.includes("cat-file")) return { code: 0, stdout: "commit\n" };
    if (command.args.includes("merge-base")) return { code: 0, stdout: "" };
    return { code: 0, stdout: `+\t${c3}:${ref}\t${c1}...${c3} (forced update)\n` };
  });
  assert.equal(
    failure(await forcedHost.pushBranch({ ...push, mirrorPath: cwd, expectedOldSha: c1, headSha: c3 })).kind,
    "ambiguous",
  );
});

// Why: spawn can fail before creating either a process or a pipe, with no close event.
for (const mode of ["ENOENT", "EMFILE", "EBADF", "no stdout"]) {
  test(`Git startup failure (${mode}) returns unavailable before authentication`, { timeout: 3000 }, async (t) => {
    const spawn = childProcess.spawn;
    t.mock.method(childProcess, "spawn", () => {
      if (mode === "ENOENT") return spawn(join(root, "missing"));
      if (mode === "EBADF") throw new Error(mode);
      if (mode === "no stdout") return spawn("true", { detached: true, stdio: "ignore" });
      const child = new ChildProcess();
      process.nextTick(() => child.emit("error", new Error(mode)));
      return child;
    });
    const { host, grants } = open(undefined, { ...page, repositories: [] });
    assert.equal(failure(await host.pushBranch(push)).kind, "unavailable");
    const result = await host.probeRef(probe);
    assert.ok(!result.ok && result.failure.code === "upstream_unavailable");
    assert.equal(grants.length, 0);
    await host.dispose();
  });
}

// Exercise the default runner offline by substituting a local Git alias for the push.
function stall(t: TestContext, timeoutMs: number) {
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
  t.after(() => {
    unsubscribe(channel, intercept);
  });
  const { host } = open(undefined, page, undefined, timeoutMs);
  const pending = host.pushBranch(push);
  return { host, pending, started: started.promise, marker };
}

// Why: the application alone decides whether to reload, ignore a signal or shut down.
test("Git leaves host signal handlers untouched", { timeout: 5000 }, async (t) => {
  const handlers = () => (["SIGTERM", "SIGINT", "SIGHUP"] as const).map((name) => process.listeners(name));
  const before = handlers();
  const { host, started } = stall(t, 3000);
  await started;
  const during = handlers();
  await host.dispose();
  assert.deepEqual(during, before);
});

// Why: process.exit cannot wait for disposal, and detached Git would survive it.
test("the exit hook synchronously kills the live Git group and is removed afterwards", { timeout: 5000 }, async (t) => {
  const before = process.listeners("exit");
  const { host, started, pending } = stall(t, 3000);
  const { child } = await started;
  const kill = t.mock.method(process, "kill");
  for (const hook of process.listeners("exit")) if (!before.includes(hook)) hook(0);
  const killed = kill.mock.calls.some(
    ({ arguments: [pid, signal] }) => pid === -Number(child.pid) && signal === "SIGKILL",
  );
  await pending;
  assert.ok(killed);
  assert.equal(child.signalCode, "SIGKILL");
  assert.deepEqual(process.listeners("exit"), before);
  await host.dispose();
});

// Why: disposal must wait for credential-bearing Git processes and remove their working directories.
test("dispose stops an active push and waits for cleanup", { timeout: 5000 }, async (t) => {
  const { host, pending, started } = stall(t, 3000);
  const { child, cwd } = await started;
  await host.dispose();
  const stopped = child.signalCode;
  const removed = !existsSync(cwd);
  await pending;
  assert.deepEqual([stopped, removed], ["SIGKILL", true]);
  assert.equal(failure(await host.pushBranch(push)).kind, "auth_failed");
  const reply = await host.probeRef(probe);
  assert.equal(!reply.ok && reply.failure.code, "auth_failed");
});

// Why: a kill request can precede exit and a helper can outlive Git.
test("a deadline waits for Git and ends its descendants", { timeout: 5000 }, async (t) => {
  const { pending, started, marker } = stall(t, 500);
  const { child, cwd } = await started;
  const kill = process.kill;
  t.mock.method(process, "kill", (pid: number, signal: NodeJS.Signals) => {
    if (pid !== -(child.pid ?? 0)) return kill(pid, signal);
    setTimeout(() => kill(pid, signal), 100);
    return true;
  });
  const result = await pending;
  assert.equal(failure(result).kind, "ambiguous");
  assert.equal(child.signalCode, "SIGKILL");
  assert.ok(!existsSync(cwd));
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.ok(!existsSync(marker));
});
