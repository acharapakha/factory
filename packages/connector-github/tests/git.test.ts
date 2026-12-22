import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as github from "@acharapakha/factory-connector-github";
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
const push = { repo, branch, headSha, expectedOldSha: null, mirrorPath: "/virtual/mirror.git" };
const probe = { repo, branch, expectedSha: headSha };
const page = { total_count: 1, repositories: [{ full_name: "octo/widget" }] };
const success = { code: 0, stdout: "" };

function open(gitExec: github.GitExec, scope = page, init: github.GitExec = async () => success) {
  const grants: unknown[] = [];
  const host = github.githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => now,
    timeoutMs: 5000,
    gitExec: (command) => (command.args[0] === "init" ? init(command) : gitExec(command)),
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
          repositories: page.repositories,
        },
        { status: 201 },
      );
    },
  });
  return { host, grants };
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

// Why: even a correctly minted token cannot authorize Git after a repository scope mismatch.
test("blocks both operations when the installation cannot prove repository access", async () => {
  let calls = 0;
  const { host } = open(
    async () => {
      calls++;
      return success;
    },
    { ...page, repositories: [{ full_name: "octo/other" }] },
  );
  assert.equal(failure(await host.pushBranch(push)).kind, "permission_denied");
  const result = await host.probeRef(probe);
  assert.ok(!result.ok && result.failure.code === "permission_denied");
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
    args.includes("--atomic") &&
      args.includes("--no-verify") &&
      args.includes("--force-with-lease=refs/heads/poc/test-1:"),
  );
  assert.ok(args.includes(`${headSha}:refs/heads/poc/test-1`));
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

for (const format of ["sha1", "sha256"]) {
  // Why: only real Git can prove the lease survives concurrent writers, and a lost reply requires remote evidence.
  test(`pushes and reconciles ${format} branches against a bare remote`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "github-push-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const env = { PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    async function git(...args: string[]) {
      const result = await github.runGit({
        cwd,
        env,
        args: ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args],
        timeoutMs: 5000,
      });
      assert.equal(result.code, 0, args[0]);
      return result.stdout.trim();
    }
    const destination = join(cwd, "remote.git");
    const mirrorPath = join(cwd, ".git");
    await git("init", "--template=", `--object-format=${format}`, ".");
    await git("init", "--bare", "--template=", `--object-format=${format}`, destination);
    async function commit(message: string) {
      await git("commit", "--allow-empty", "-m", message);
      return git("rev-parse", "HEAD");
    }
    const first = await commit("first");
    const second = await commit("second");
    const third = await commit("third");
    const marker = join(cwd, "unexpected");
    const trap = `touch "${marker}"; exit 1`;
    writeFileSync(join(cwd, "pre-push"), `#!/bin/sh\n${trap}\n`, { mode: 0o755 });
    await git("config", "core.hooksPath", cwd);
    await git("config", "credential.helper", `!${trap}`);
    await git("config", `url.${cwd}/wrong.pushInsteadOf`, destination);
    const config = readFileSync(join(mirrorPath, "config"));
    let drop = false;
    const { host } = open(
      async (command) => {
        if (!command.args.includes(remote)) throw new Error("unexpected remote");
        const reply = await github.runGit({
          ...command,
          args: command.args.map((arg) => (arg === remote ? destination : arg)),
        });
        if (drop && command.args.includes("push")) throw new Error("lost reply");
        return reply;
      },
      page,
      github.runGit,
    );
    const read = (expectedSha: string) => host.probeRef({ ...probe, expectedSha });
    const write = (headSha: string, expectedOldSha: string | null) =>
      host.pushBranch({ ...push, mirrorPath: format === "sha1" ? cwd : mirrorPath, headSha, expectedOldSha });
    const evidence = { probe: "ref_equals_sha", observedAtMs: now, branch };
    assert.deepEqual(await read(first), {
      ok: true,
      result: { variant: "absent", authoritative: false, observedAt: now, evidence: { ...evidence, headSha: null } },
    });
    assert.deepEqual(await write(first, null), { ok: true, value: { branch, headSha: first, previousSha: null } });
    assert.equal(failure(await write(second, null)).kind, "precondition_failed");
    assert.equal(failure(await write(first, null)).kind, "precondition_failed");
    const race = await Promise.all([write(second, first), write(third, first)]);
    assert.equal(race.filter((result) => result.ok).length, 1);
    const winner = race[0]?.ok ? second : third;
    const loser = race[0]?.ok ? third : second;
    const rejected = race.find((result) => !result.ok);
    assert.ok(rejected && ["precondition_failed", "conflict"].includes(rejected.error.kind));
    assert.deepEqual(race.find((result) => result.ok)?.value, { branch, headSha: winner, previousSha: first });
    assert.equal(failure(await write(loser, first)).kind, "precondition_failed");
    const conflict = await read(loser);
    assert.ok(conflict.ok && conflict.result.variant === "present_conflicting");
    assert.deepEqual(conflict.result.difference.mismatches, [{ field: "headSha", expected: loser, actual: winner }]);
    drop = true;
    assert.equal(failure(await write(first, winner)).kind, "ambiguous");
    assert.deepEqual(await read(first), {
      ok: true,
      result: { variant: "present_matching", targetId: ref, evidence: { ...evidence, headSha: first } },
    });
    assert.equal(await git("--git-dir", destination, "rev-parse", ref), first);
    assert.ok(!existsSync(marker));
    assert.ok(config.equals(readFileSync(join(mirrorPath, "config"))));
  });
}

// Why: killing Git alone can leave a credential-bearing helper running after the caller times out.
test("a deadline ends Git and its descendants", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "github-timeout-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const result = await github.runGit({
    cwd,
    env: { PATH: "/usr/bin:/bin" },
    timeoutMs: 500,
    args: ["-c", "alias.stall=!echo started > started && (sleep 1 && touch survived) & wait", "stall"],
  });
  assert.equal(result.code, null);
  assert.ok(existsSync(join(cwd, "started")));
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.ok(!existsSync(join(cwd, "survived")));
});
