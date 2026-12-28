import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { compositionPath } from "@acharapakha/factory-features/session/activities/host";

// Only the worker's own programs import bindings. Replace the two database reads before loading it.
const program = `
  import assert from "node:assert/strict";
  import childProcess from "node:child_process";
  import fs from "node:fs/promises";
  import { join } from "node:path";
  import { mock } from "node:test";
  import * as db from "@acharapakha/factory-platform-db";
  const { root, input, fault, projectId, key, nextKey } = JSON.parse(process.env.GIVEN);
  let failing = fault;
  mock.module("@acharapakha/factory-platform-db", { exports: {
    ...db,
    readStageRuntime: async () => failing === "runtime" ? undefined : { settingsSnapshotRef: "stage" },
    readTogether: async (_, read) => read({
      settingsSnapshotByRef: async () => {
        if (failing === "policy") throw new Error("database down");
        return { values: { "policy.hard_deny": [], "policy.protected_paths": ["stage/**"] } };
      },
      settingsLayer: async () => ({ values: { "policy.protected_paths": ["project/**"] } }),
    }),
  } });
  const { helperComposer } = await import("./src/bindings/helpers.ts");
  const { accountEmails } = await import("./src/bindings/check-log.ts");
  const stat = fs.lstat;
  mock.method(fs, "lstat", async (path, ...args) => {
    if (failing === "mirror" && path.endsWith("/left.git"))
      throw Object.assign(new Error("unreadable"), { code: "EACCES" });
    return stat(path, ...args);
  });
  const exec = childProcess.execFile;
  mock.method(childProcess, "execFile", (file, args, options, callback) => {
    if (failing === "inspection" && options.cwd.endsWith("/checked") && args.includes("fsck"))
      return exec(process.execPath, ["-e", "process.exit(2)"], options, callback);
    return exec(file, args, options, callback);
  });
  let reads = 0;
  const secretsRoot = join(root, "secrets");
  const list = fs.readdir;
  mock.method(fs, "readdir", async (path, ...args) => {
    if (failing === "values" && path === secretsRoot) throw new Error("cannot list protected values");
    return list(path, ...args);
  });
  const accounts = join(root, "accounts");
  const compose = helperComposer({
    dataRoot: root, secretsRoot, projectId, repoId: "repo", context: {},
    accounts: async () => {
      const first = ++reads === 1;
      await fs.writeFile(accounts, first ? "before@example.org" : "after@example.org", { mode: 0o600 });
      if (!first && failing === "accounts") await fs.chmod(accounts, 0o000);
      if (first) await fs.writeFile(join(secretsRoot, "runner/key"), nextKey);
      return accountEmails(accounts, ["claude"]);
    },
    scanner: { scan: async () => {
      if (failing === "timeout") return { ok: false, error: { kind: "timeout", limitMs: 1 } };
      if (failing === "scanner") throw new Error("offline");
      return { ok: true, value: [] };
    } },
    report: () => {},
  });
  if (fault) {
    await assert.rejects(compose(input), fault === "key" ? /Runner key unavailable/ : /interrupted/, fault);
    failing = undefined;
    reads = 0;
    if (fault === "accounts") await fs.chmod(accounts, 0o600);
    await fs.writeFile(join(secretsRoot, "runner/key"), key, { mode: 0o600 });
  }
  console.log(JSON.stringify(await compose(input)));
`;

const key = "first-synthetic-key";
const nextKey = "second-synthetic-key";
const projectId = "11111111-aaaa-4111-8111-111111111111";

function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "worker-helpers-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const host = join(root, projectId, "host");
  mkdirSync(host, { recursive: true, mode: 0o700 });
  const runner = join(root, "secrets", "runner");
  mkdirSync(runner, { recursive: true, mode: 0o700 });
  const git = (cwd: string, args: string[], input?: string) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd,
      input,
      encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    }).trim();
  const repo = join(host, "writer.git");
  git(host, ["init", "--bare", "--initial-branch=main", "--template=", repo]);
  const tree = git(repo, ["mktree"], "");
  const startHead = git(repo, ["commit-tree", tree, "-m", "writer"]);
  const writer = { headRevision: startHead, journalId: "writer" };
  function seal(index: number, name: string, text: string, link = false) {
    const blob = git(repo, ["hash-object", "-w", "--stdin"], text);
    const tree = git(repo, ["mktree"], `${link ? "120000" : "100644"} blob ${blob}\t${name}\n`);
    const headRevision = git(repo, ["commit-tree", tree, "-p", startHead, "-m", name]);
    git(repo, ["update-ref", `refs/heads/${name}`, headRevision]);
    git(host, ["clone", "-q", "--bare", repo, `${name}.git`]);
    return { index, startHead, headRevision, journalId: name };
  }
  function run(contributions: ReturnType<typeof seal>[], fault?: string) {
    if (fault !== "key") writeFileSync(join(runner, "key"), key, { mode: 0o600 });
    const input = {
      writer,
      contributions,
      itemId: "item",
      traversalId: "visit",
      writerRunId: "writer",
      planDigest: digest("plan"),
      labels: { untrusted: true, uSources: ["writer"], sensitive: false, sSources: [] },
    };
    const { status, stderr, stdout } = spawnSync(
      process.execPath,
      ["--experimental-test-module-mocks", "--input-type=module", "--eval", program],
      {
        cwd: new URL("../", import.meta.url),
        encoding: "utf8",
        env: { ...process.env, GIVEN: JSON.stringify({ root, input, fault, projectId, key, nextKey }) },
      },
    );
    assert.equal(status, 0, stderr);
    return JSON.parse(stdout);
  }
  function combined(fault?: string) {
    const result = run([seal(0, "left", "one"), seal(1, "right", "two")], fault);
    const path = compositionPath(host, "item", result.compositionKey);
    assert.equal(git(path, ["rev-parse", `${result.headRevision}^`]), writer.headRevision);
    assert.equal(git(path, ["show", `${result.headRevision}:left`]), "one");
    assert.equal(git(path, ["show", `${result.headRevision}:right`]), "two");
  }
  return { writer, seal, run, combined };
}

test("the composer keeps the writer or a matching journal and publishes a combined commit", (t) => {
  const { writer, seal, run, combined } = fixture(t);
  assert.deepEqual(run([]), writer);
  const part = seal(0, "single", "only");
  assert.deepEqual(run([part]), { headRevision: part.headRevision, journalId: part.journalId });
  combined();
});

for (const path of ["stage", "project"])
  test(`the composer checks links against ${path} protections`, (t) => {
    const { run, seal } = fixture(t);
    assert.deepEqual(run([seal(0, "redirect", `${path}/file`, true)]), { reason: "protected_path" });
  });

for (const [label, value] of [
  ["initial account", "before@example.org"],
  ["current account", "after@example.org"],
  ["initial runner key", key],
  ["current runner key", nextKey],
] as const)
  test(`the composer withholds the ${label}`, (t) => {
    const { run, seal } = fixture(t);
    assert.deepEqual(run([seal(0, "file", value)]), { reason: "exact_match" });
  });

for (const fault of ["timeout", "runtime", "accounts", "policy", "mirror", "inspection", "scanner", "values", "key"])
  test(`the composer can repeat the same input after a fault in ${fault}`, (t) => fixture(t).combined(fault));
