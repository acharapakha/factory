import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type GitExec, githubCodeHost } from "@acharapakha/factory-connectors/github";

const repo = { owner: "octo", name: "widget" };
const url = "https://github.com/octo/widget.git";
const login = "gho_synthetic_canary";
const secrets = [login, Buffer.from(`x-access-token:${login}`).toString("base64")];
const env = {
  PATH: "/usr/bin:/bin:/opt/homebrew/bin",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Tester",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Tester",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

/** A local repository answers for GitHub. Real Git runs, and a stand-in answers for the gh program. */
function setup(t: TestContext, format = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "github-mirror-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const upstream = join(root, "upstream");
  const git = (...args: string[]) => execFileSync("git", ["-C", upstream, ...args], { env, encoding: "utf8" }).trim();
  mkdirSync(upstream);
  git("init", "--quiet", "--template=", "--initial-branch=main", `--object-format=${format}`);
  const commit = (message: string, ...args: string[]) => {
    git("commit", "--quiet", "--allow-empty", "-m", message, ...args);
    return git("rev-parse", "HEAD");
  };
  const seen: Parameters<GitExec>[0][] = [];
  const hooks: { config?: GitExec; fetched?: (() => Promise<unknown>) | undefined } = {};
  const gitExec: GitExec = (command) =>
    new Promise((resolve) => {
      seen.push(command);
      if (hooks.config && command.args.includes("config")) return resolve(hooks.config(command));
      const args = ["-c", `url.${upstream}.insteadOf=${url}`, ...command.args];
      const options = { cwd: command.cwd, env: { ...command.env, GIT_ALLOW_PROTOCOL: "file" } };
      execFile("git", args, options, async (error, stdout) => {
        const { fetched } = hooks;
        if (fetched && args.includes("fetch")) {
          hooks.fetched = undefined;
          await fetched();
        }
        resolve({ code: error ? (typeof error.code === "number" ? error.code : null) : 0, stdout });
      });
    });
  const options: Parameters<typeof githubCodeHost>[0] = {
    gh: { hostname: "github.com", account: "octo", allowedRepos: [repo], exec: async () => `${login}\n` },
    transport: async (request) =>
      request.url.endsWith("/user")
        ? Response.json({ login: "octo" })
        : Response.json({
            url: request.url,
            full_name: "octo/widget",
            permissions: { pull: true },
            visibility: "private",
          }),
  };
  const host = githubCodeHost({ ...options, gitExec });
  /** Runs Git itself, so it must never get as far as the network. */
  const real = githubCodeHost(options);
  t.after(() => Promise.all([host.dispose(), real.dispose()]));
  const path = join(root, "data", "sources", "widget");
  return { root, upstream, git, commit, seen, hooks, host, real, path, mirror: { repo, branch: "main", path } };
}

const files = (path: string) =>
  readdirSync(path, { recursive: true, encoding: "utf8" })
    .map((name) => join(path, name))
    .filter((name) => statSync(name).isFile());

// Why: runs start from this copy, so it must follow the remote branch in both object formats, also after a rewrite.
for (const format of ["sha1", "sha256"])
  test(`makes and updates a bare ${format} copy of one branch`, async (t) => {
    const { commit, git, host, mirror, path } = setup(t, format);
    const first = commit("one");
    git("branch", "other");
    git("tag", "v1");
    assert.deepEqual(await host.mirrorRepository(mirror), { ok: true, value: { revision: first } });
    const refs = () => execFileSync("git", ["--git-dir", path, "show-ref"], { env, encoding: "utf8" });
    assert.equal(refs(), `${first} refs/heads/main\n`);
    assert.equal(statSync(path).mode & 0o077, 0);
    assert.deepEqual(readdirSync(join(path, "..")), ["widget"]);
    const second = commit("two");
    assert.deepEqual(await host.mirrorRepository(mirror), { ok: true, value: { revision: second } });
    const rewritten = commit("rewritten", "--amend");
    assert.deepEqual(await host.mirrorRepository(mirror), { ok: true, value: { revision: rewritten } });
    assert.equal(refs(), `${rewritten} refs/heads/main\n`);
  });

// Why: an outage must stop the start. The last known commit would look like the current one.
test("a failed fetch is an error and leaves no half copy", async (t) => {
  const { commit, host, mirror, path, upstream } = setup(t);
  commit("one");
  renameSync(upstream, `${upstream}-away`);
  const missing = await host.mirrorRepository(mirror);
  assert.ok(!missing.ok && missing.error.kind === "unavailable");
  assert.deepEqual(readdirSync(join(path, "..")), []);
  renameSync(`${upstream}-away`, upstream);
  assert.ok((await host.mirrorRepository(mirror)).ok);
  renameSync(upstream, `${upstream}-away`);
  const stale = await host.mirrorRepository(mirror);
  assert.ok(!stale.ok && stale.error.kind === "unavailable");
});

// Why: a run starts from the revision this call reports. A call at the same time must not change it.
test("a second update at the same time doesn't change what the first one reports", async (t) => {
  const { commit, hooks, host, mirror, path } = setup(t);
  const first = commit("one");
  assert.ok((await host.mirrorRepository(mirror)).ok);
  let second = "";
  hooks.fetched = async () => {
    second = commit("two");
    assert.deepEqual(await host.mirrorRepository(mirror), { ok: true, value: { revision: second } });
  };
  assert.deepEqual(await host.mirrorRepository(mirror), { ok: true, value: { revision: first } });
  assert.notEqual(second, "");
  const refs = execFileSync("git", ["--git-dir", path, "for-each-ref", "--format=%(refname)"], {
    env,
    encoding: "utf8",
  });
  assert.equal(refs, "refs/heads/main\n");
});

// Why: a folder of another repository or a stranger's folder must never be overwritten or served as this one.
test("refuses a folder that holds something else and a repository outside the login's list", async (t) => {
  const { commit, host, mirror, path, seen } = setup(t);
  commit("one");
  assert.ok((await host.mirrorRepository(mirror)).ok);
  execFileSync("git", ["--git-dir", path, "config", "remote.origin.url", "https://github.com/octo/other.git"], { env });
  const taken = await host.mirrorRepository(mirror);
  assert.ok(!taken.ok && taken.error.kind === "precondition_failed");
  // Git fetches from the first of two addresses and reports the last one, and a rewrite hides the real address.
  for (const [key, value] of [
    ["remote.origin.url", url],
    ["url.https://github.com/octo/other.git.insteadOf", url],
    ["include.path", "elsewhere"],
  ] as const) {
    rmSync(path, { recursive: true });
    assert.ok((await host.mirrorRepository(mirror)).ok);
    execFileSync("git", ["--git-dir", path, "config", "--add", key, value], { env });
    const changed = await host.mirrorRepository(mirror);
    assert.ok(!changed.ok && changed.error.kind === "precondition_failed", key);
  }
  seen.length = 0;
  const other = await host.mirrorRepository({ ...mirror, repo: { owner: "octo", name: "other" } });
  assert.ok(!other.ok && other.error.kind === "permission_denied");
  for (const change of [{ path: "relative" }, { branch: "--upload-pack=x" }, { repo: { owner: "octo", name: ".." } }]) {
    const bad = await host.mirrorRepository({ ...mirror, ...change });
    assert.ok(!bad.ok && bad.error.kind === "invalid_spec");
  }
  assert.equal(seen.length, 0);
});

// Why: other processes can list arguments, and the copy stays on disk. Only the remote calls may hold the login.
test("the login reaches neither an argument, nor the copy, nor a local step", async (t) => {
  const { commit, host, mirror, path, seen } = setup(t);
  commit("one");
  assert.ok((await host.mirrorRepository(mirror)).ok);
  assert.ok(existsSync(path));
  for (const file of files(path)) for (const secret of secrets) assert.ok(!readFileSync(file).includes(secret), file);
  for (const { args, env: given } of seen) {
    for (const secret of secrets) assert.ok(!args.join(" ").includes(secret));
    const remote = args.includes("clone") || args.includes("fetch");
    assert.equal(
      Object.values(given)
        .join(" ")
        .includes(secrets[1] ?? ""),
      remote,
      args.join(" "),
    );
    if (remote) assert.equal(given.GIT_ALLOW_PROTOCOL, "https");
  }
});

// Why: an interrupted read cannot establish that the copy belongs to a different repository.
test("a config timeout makes the copy unavailable, a foreign address refuses it", async (t) => {
  const { commit, host, mirror, path, hooks } = setup(t);
  commit("one");
  assert.ok((await host.mirrorRepository(mirror)).ok);
  hooks.config = async () => ({ code: null, timedOut: true, stdout: "" });
  const stopped = await host.mirrorRepository(mirror);
  assert.ok(!stopped.ok && stopped.error.kind === "unavailable");
  delete hooks.config;
  execFileSync("git", ["--git-dir", path, "config", "remote.origin.url", "https://github.com/octo/other.git"], { env });
  const foreign = await host.mirrorRepository(mirror);
  assert.ok(!foreign.ok && foreign.error.kind === "precondition_failed");
});

// Why: a configuration too long to read is never a plain copy. Taken for an interruption, it would be tried for hours.
test("a copy with an overlong configuration is refused", async (t) => {
  const { commit, host, real, mirror, path } = setup(t);
  commit("one");
  assert.ok((await host.mirrorRepository(mirror)).ok);
  // Every key is one that a plain copy may have, so only the length can refuse it.
  appendFileSync(join(path, "config"), `[remote "origin"]\n${"\ttagOpt = --no-tags\n".repeat(3_000)}`);
  const refused = await real.mirrorRepository(mirror);
  assert.ok(!refused.ok && refused.error.kind === "precondition_failed");
});
