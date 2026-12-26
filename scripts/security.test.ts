import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { PROVIDER_TOKENS } from "../packages/platform/scan/tests/support/fixtures.ts";
import { type RunScanner, scanDiff, verifyPromises, verifyScannerBinary } from "./security.ts";
import { SECURITY_PROMISES, type SecurityPromise } from "./security-promises.ts";

function makeRepo(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "security-diff-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.invalid", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main");
  const commit = (files: Readonly<Record<string, string>>, message = "change") => {
    for (const [path, content] of Object.entries(files)) {
      const full = join(root, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    git("add", "--all");
    git("commit", "-m", message, "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  return { root, commit };
}

// Why: every promise in the checked list must resolve to real, active, unskipped tests in this repo.
test("every listed security promise resolves to active tests in this repository", () => {
  assert.equal(SECURITY_PROMISES.length, 9);
  const result = verifyPromises(SECURITY_PROMISES, join(import.meta.dirname, ".."));
  assert.equal(result.ok, true, result.errors.join("\n"));
});

// Why: a missing, duplicated, commented-out, skipped, or narrowed test must fail check-promises.
test("verifyPromises fails on missing, duplicated, commented, skipped, or narrowed tests", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "security-promises-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry: SecurityPromise = {
    id: "p1",
    promise: "Example",
    tests: [{ job: "package", file: "a.test.ts", test: "holds" }],
  };

  assert.equal(verifyPromises([{ id: "empty", promise: "Empty", tests: [] }], dir).ok, false);
  const gap = verifyPromises([{ id: "g", promise: "Gap", tests: [], openGap: { reason: "needs docker" } }], dir);
  assert.equal(gap.ok, true);
  assert.ok(gap.summaryLines.some((line) => line.includes("OPEN GAP (needs docker)")));
  assert.equal(verifyPromises([entry], dir).ok, false);

  writeFileSync(join(dir, "a.test.ts"), `test("holds", () => {});\n`);
  assert.equal(verifyPromises([entry], dir).ok, true);

  for (const [label, source] of [
    ["missing", `test("other", () => {});`],
    ["duplicate", `test("holds", () => {});\ntest("holds", () => {});`],
    ["commented", `// test("holds", () => {});`],
    ["test.skip", `test("holds", () => {});\ntest.skip("other", () => {});`],
    ["test.todo", `test("holds", () => {});\ntest.todo("other", () => {});`],
    ["test.only", `test("holds", () => {});\ntest.only("other", () => {});`],
    ["skip option", `test("holds", { skip: true }, () => {});`],
    ["todo option", `test("holds", { todo: "later" }, () => {});`],
  ] as const) {
    writeFileSync(join(dir, "a.test.ts"), source);
    assert.equal(verifyPromises([entry], dir).ok, false, `expected failure for ${label}`);
  }
});

// Why: scanDiff must verify the scanner binary, reject empty/bad ranges, pass redaction/rules flags, and fail closed.
test("scanDiff runs gitleaks git and stdin modes with factory rules and fails closed", (t) => {
  const { root, commit } = makeRepo(t);
  const base = commit({ "a.ts": "export const a = 1;\n" }, "base");
  const head = commit({ "a.ts": "export const a = 2;\n" }, `msg ${PROVIDER_TOKENS["anthropic-oauth-token"]}`);

  // Binary verification rejects relative paths, symlinks, and checksum mismatches.
  assert.match(verifyScannerBinary("gitleaks") ?? "", /absolute/);
  const fakeBin = join(root, "fake-gitleaks");
  writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });
  assert.match(verifyScannerBinary(fakeBin) ?? "", /SHA-256/);
  const link = join(root, "link-gitleaks");
  symlinkSync(fakeBin, link);
  assert.match(verifyScannerBinary(link) ?? "", /symlink/);

  const calls: {
    readonly args: readonly string[];
    readonly input: string | undefined;
    readonly config: string | undefined;
  }[] = [];
  const recorder =
    (failOn: "none" | "git" | "stdin" | "spawn"): RunScanner =>
    (_bin, args, opts) => {
      calls.push({ args, input: opts.input, config: opts.env.GITLEAKS_CONFIG_TOML });
      if (failOn === "spawn") return { status: null, stdout: "", stderr: "", error: new Error("ENOENT") };
      if (failOn === "git" && args[0] === "git") return { status: 1, stdout: "", stderr: "leaks found: 1" };
      if (failOn === "stdin" && args[0] === "stdin") return { status: 1, stdout: "", stderr: "leaks found: 1" };
      return { status: 0, stdout: "", stderr: "" };
    };

  // Empty or invalid commit ranges fail closed without running the scanner.
  assert.equal(
    scanDiff({ cwd: root, base: head, head, binaryPath: fakeBin, verifyBinary: false, run: recorder("none") }).ok,
    false,
  );
  assert.equal(
    scanDiff({ cwd: root, base: "--bad", head, binaryPath: fakeBin, verifyBinary: false, run: recorder("none") }).ok,
    false,
  );
  assert.equal(
    scanDiff({ cwd: root, base: "0".repeat(40), head, binaryPath: fakeBin, verifyBinary: false, run: recorder("none") })
      .ok,
    false,
  );
  assert.equal(calls.length, 0);

  // Clean pass invokes git mode with --log-opts + --redact=100 + factory rules, then stdin mode with commit messages.
  const clean = scanDiff({ cwd: root, base, head, binaryPath: fakeBin, verifyBinary: false, run: recorder("none") });
  assert.equal(clean.ok, true, clean.detail);
  assert.equal(clean.commits, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.args[0], "git");
  assert.equal(calls[0]?.args[1], `--log-opts=-m --first-parent ${base}..${head}`);
  assert.ok(calls[0]?.args.includes("--redact=100"));
  assert.ok(calls[0]?.args.includes("--ignore-gitleaks-allow"));
  assert.match(calls[0]?.config ?? "", /anthropic-oauth-token/);
  assert.equal(calls[1]?.args[0], "stdin");
  assert.ok(calls[1]?.args.includes("--redact=100"));
  assert.ok(calls[1]?.input?.includes(PROVIDER_TOKENS["anthropic-oauth-token"]));

  // Non-zero exit on git diff, commit messages, or spawn error all fail closed.
  for (const mode of ["git", "stdin", "spawn"] as const) {
    assert.equal(
      scanDiff({ cwd: root, base, head, binaryPath: fakeBin, verifyBinary: false, run: recorder(mode) }).ok,
      false,
      mode,
    );
  }
});
