import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { type RunScanner, scanDiff, verifyScannerBinary } from "./security.ts";

const GIT_ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const neverRun: RunScanner = () => assert.fail("scanner should not run");
const runGit = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
    cwd,
    env: GIT_ENV,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

function makeRepo(t: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-diff-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  runGit(root, "init", "--template=", "-b", "main");
  const commit = (files: Readonly<Record<string, string | null>>, message = "change") => {
    for (const [p, body] of Object.entries(files)) {
      const full = join(root, p);
      if (body === null) fs.rmSync(full, { force: true });
      else {
        fs.mkdirSync(dirname(full), { recursive: true });
        fs.writeFileSync(full, body);
      }
    }
    runGit(root, "add", "--all");
    runGit(root, "commit", "-m", message, "--allow-empty");
    return runGit(root, "rev-parse", "HEAD");
  };
  return { root, commit, git: (...args: string[]) => runGit(root, ...args) };
}

// Why: invalid scanner paths must return fixed error codes without leaking OS error text.
test("verifyScannerBinary returns fixed codes for invalid scanner paths", (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-bin-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fakeBin = join(dir, "fake-gitleaks");
  const link = join(dir, "link-gitleaks");
  fs.writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });
  fs.symlinkSync(fakeBin, link);
  for (const [path, code] of [
    ["gitleaks", "binary_path_not_absolute"],
    [link, "binary_is_link"],
    [dir, "binary_not_file"],
    [join(dir, "missing"), "binary_unreadable"],
    [fakeBin, "binary_checksum_mismatch"],
  ] as const) {
    assert.equal(verifyScannerBinary(path), code);
  }
});

// Why: shallow checkouts and unreadable, empty, or reversed commit ranges must fail closed before running the scanner.
test("scanDiff refuses shallow repos and unreadable, empty, or invalid ranges", (t) => {
  const { root, commit } = makeRepo(t);
  const [c1, c2, c3] = [commit({ "a.txt": "1\n" }), commit({ "a.txt": "2\n" }), commit({ "a.txt": "3\n" })];
  const shallow = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-shallow-")));
  t.after(() => fs.rmSync(shallow, { recursive: true, force: true }));
  runGit(shallow, "clone", "--depth=2", `file://${root}`, ".");

  for (const [cwd, base, head, code] of [
    [shallow, c2, c3, "shallow_repository"],
    [root, c3, c3, "empty_range"],
    [root, c3, c1, "unreadable_range"],
    [root, "deadbeef", c3, "unreadable_range"],
    [root, "--bad", c3, "invalid_revision"],
    [root, "0".repeat(40), c3, "invalid_revision"],
  ] as const) {
    assert.equal(scanDiff({ cwd, base, head, binaryPath: "/bin/true", verifyBinary: false, run: neverRun }).code, code);
  }
});

// Why: a checkout or commit in range must never be able to disable or reconfigure the scanner with control files.
test("scanDiff rejects .gitleaksignore and .gitleaks.toml in worktree, index, or commit history", (t) => {
  const { root, commit } = makeRepo(t);
  const [base, head] = [commit({ "a.txt": "base\n" }), commit({ "a.txt": "head\n" })];
  const check = (h: string) =>
    scanDiff({ cwd: root, base, head: h, binaryPath: "/bin/true", verifyBinary: false, run: neverRun }).code;

  for (const name of [".gitleaksignore", ".gitleaks.toml"]) {
    fs.writeFileSync(join(root, name), "rule:line\n");
    assert.equal(check(head), "ignore_file_forbidden");
    fs.rmSync(join(root, name));
  }
  fs.symlinkSync(join(root, "a.txt"), join(root, ".gitleaksignore"));
  assert.equal(check(head), "ignore_file_forbidden");
  fs.rmSync(join(root, ".gitleaksignore"));

  commit({ ".gitleaksignore": "fp\n" }, "add ignore");
  assert.equal(check(commit({ ".gitleaksignore": null, "b.txt": "ok\n" }, "remove ignore")), "ignore_file_forbidden");

  // Tracked nested control file present from before the scanned range.
  const nestedBase = commit({ "sub/.gitleaksignore": "fp\n" }, "tracked nested");
  const nestedHead = commit({ "c.txt": "ok\n" }, "unrelated");
  assert.equal(
    scanDiff({
      cwd: root,
      base: nestedBase,
      head: nestedHead,
      binaryPath: "/bin/true",
      verifyBinary: false,
      run: neverRun,
    }).code,
    "ignore_file_forbidden",
  );
});

// Why: merged branches, renames, and -diff lockfiles must all be scanned, with stdin isolated and failures closed.
test("scanDiff scans merged branches without --first-parent, disables renames, and scans -diff blobs via isolated stdin", (t) => {
  const { root, commit, git } = makeRepo(t);
  commit({ ".gitattributes": "pnpm-lock.yaml -diff\n", "keep.txt": "hello\n" }, "base");
  git("checkout", "-b", "feat");
  commit({ "temp.txt": "ephemeral\n", "pnpm-lock.yaml": "lockfileVersion: 9\n" }, "branch commit 1");
  fs.renameSync(join(root, "keep.txt"), join(root, "renamed.txt"));
  commit({ "temp.txt": null }, "branch commit 2");
  git("checkout", "main");
  const base = commit({ "main.txt": "main\n" }, "main tip");
  git("merge", "--no-ff", "feat", "-m", "merge feat");
  const head = git("rev-parse", "HEAD");

  const calls: {
    readonly args: readonly string[];
    readonly cwd: string;
    readonly input: string | Buffer | undefined;
    readonly config: string | undefined;
  }[] = [];
  const recorder =
    (failAt?: "git" | "msg" | "blob" | "spawn"): RunScanner =>
    (_bin, args, opts) => {
      calls.push({ args, cwd: opts.cwd, input: opts.input, config: opts.env.GITLEAKS_CONFIG_TOML });
      if (failAt === "spawn") return { status: null, spawnError: "ENOENT" };
      if (failAt === "git" && args[0] === "git") return { status: 1 };
      if (failAt === "msg" && args[0] === "stdin" && typeof opts.input === "string") return { status: 1 };
      if (failAt === "blob" && args[0] === "stdin" && Buffer.isBuffer(opts.input)) return { status: 1 };
      return { status: 0 };
    };
  const runWith = (failAt?: "git" | "msg" | "blob" | "spawn") =>
    scanDiff({ cwd: root, base, head, binaryPath: "/bin/true", verifyBinary: false, run: recorder(failAt) });

  assert.deepEqual(runWith(), { ok: true, commits: 3, code: "clean" });
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.args[1], `--log-opts=--remerge-diff --no-renames ${base}..${head}`);
  assert.equal(calls[0]?.args[1]?.includes("--first-parent"), false);
  assert.ok(calls[0]?.args.includes("--redact=100") && calls[0]?.args.includes("--ignore-gitleaks-allow"));
  assert.match(calls[0]?.config ?? "", /anthropic-oauth-token/);
  assert.notEqual(calls[1]?.cwd, root);
  assert.match(String(calls[1]?.input ?? ""), /branch commit 1/);
  assert.notEqual(calls[2]?.cwd, root);
  assert.equal(Buffer.isBuffer(calls[2]?.input) ? calls[2].input.toString("utf8") : "", "lockfileVersion: 9\n");

  for (const [mode, code] of [
    ["git", "diff_scan_failed"],
    ["msg", "message_scan_failed"],
    ["blob", "omitted_file_scan_failed"],
    ["spawn", "diff_scan_failed"],
  ] as const) {
    assert.equal(runWith(mode).code, code);
  }
});

// Why: child stdout and stderr may carry sensitive text and must never appear in scan results.
test("scanDiff never returns child process output on failure", (t) => {
  const { root, commit } = makeRepo(t);
  const [base, head] = [commit({ "a.txt": "1\n" }), commit({ "a.txt": "2\n" })];
  const canary = "CANARY_SECRET_OUTPUT_NEVER_ECHO";
  const fakeBin = join(root, "noisy-scanner.sh");
  fs.writeFileSync(fakeBin, `#!/bin/sh\necho "${canary}"\necho "${canary}" >&2\nexit 1\n`, { mode: 0o755 });

  const result = scanDiff({ cwd: root, base, head, binaryPath: fakeBin, verifyBinary: false });
  assert.deepEqual(result, { ok: false, commits: 1, code: "diff_scan_failed", exitCode: 1 });
  assert.equal(JSON.stringify(result).includes(canary), false);
});
