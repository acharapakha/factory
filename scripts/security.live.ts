// Real-binary integration tests for scripts/security.ts. Runs in the security CI job with the
// pinned gitleaks binary (SECURITY_SCANNER_BIN) and fails immediately if the binary is missing.

import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanDiff } from "./security.ts";

const GIT_ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
// Constructed at run time so no secret-shaped literal sits in the repository.
const TEST_SECRET = `${["sk", "ant", "oat01", "FAKE"].join("-")}${"Ab9Cd8Ef7Gh6Ij5Kl4Mn3Op2Qr1St0Uv9Wx8Yz7A"}`;

const runGit = (cwd: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
    cwd,
    env: GIT_ENV,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

function makeRepo() {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-live-")));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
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

// biome-ignore lint/suspicious/noUndeclaredEnvVars: CI runs this proof directly with the pinned scanner.
const binaryPath = process.env.SECURITY_SCANNER_BIN;
if (!(binaryPath && binaryPath.length > 0))
  expect.unreachable("SECURITY_SCANNER_BIN must be set to the pinned gitleaks binary");
const scan = (cwd: string, base: string, head: string) => scanDiff({ cwd, base, head, binaryPath });

const cli = (cwd: string, base: string, env: NodeJS.ProcessEnv) =>
  spawnSync(
    process.execPath,
    [join(import.meta.dirname, "security.ts"), "scan-diff", "--base", base, "--scanner", binaryPath],
    {
      cwd,
      env: { PATH: process.env.PATH, ...env },
      encoding: "utf8",
    },
  );

test("neither the job nor the scanner reads global or system Git configuration", () => {
  const { root, commit } = makeRepo();
  const base = commit({});
  commit({ file: "clean" });
  const config = join(root, "broken");
  fs.writeFileSync(config, "[");
  if (cli(root, base, { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_SYSTEM: config }).status !== 0) expect.unreachable();
});

// Why: the metadata can be intact when only the patch command reports a problem on stderr.
test("the CLI fails without echoing a diagnostic from an otherwise successful patch command", () => {
  const { root, commit } = makeRepo();
  const base = commit({ "a.txt": "before\n" });
  commit({ "a.txt": "after\n" });
  fs.writeFileSync(
    join(root, "git"),
    `#!/bin/sh
case " $* " in *" -p "*) printf 'diagnostic' >&2 ;; esac
PATH="\${PATH#*:}" exec git "$@"
`,
    { mode: 0o755 },
  );
  const result = cli(root, base, { PATH: `${root}:${GIT_ENV.PATH}` });
  if (result.status !== 1) expect.unreachable();
  if (result.stdout !== "") expect.unreachable();
  if (result.stderr !== "security: failed (git_failed)\n") expect.unreachable();
});

// Why: proves the real pinned gitleaks binary passes clean diffs and catches secrets across files, messages, merges, renames, and -diff lockfiles.
test("real pinned gitleaks binary enforces diff, message, merge, rename, and -diff scanning", () => {
  const twoStep = (
    baseFiles: Readonly<Record<string, string>>,
    headFiles: Readonly<Record<string, string>>,
    msg = "head",
  ) => {
    const { root, commit } = makeRepo();
    return scan(root, commit(baseFiles, "base"), commit(headFiles, msg));
  };

  // Clean diff passes with real binary SHA-256 verification.
  expect(twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = 2;\n" })).toStrictEqual({
    ok: true,
    commits: 1,
    code: "clean",
  });
  // Secret in file diff fails without echoing the secret.
  const fileLeak = twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": `export const k = "${TEST_SECRET}";\n` });
  expect(fileLeak).toStrictEqual({ ok: false, commits: 1, code: "diff_scan_failed", exitCode: 1 });
  expect(JSON.stringify(fileLeak).includes(TEST_SECRET)).toBe(false);
  // Secret in commit message fails via stdin scan.
  expect(
    twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = 2;\n" }, `leaked ${TEST_SECRET}`),
  ).toStrictEqual({ ok: false, commits: 1, code: "message_scan_failed", exitCode: 1 });
  // Secret inside a -diff lockfile is caught by the omitted-blob stdin pass.
  expect(
    twoStep(
      { ".gitattributes": "pnpm-lock.yaml -diff\n", "pnpm-lock.yaml": "v: 9\n" },
      { "pnpm-lock.yaml": `v: 9\n# ${TEST_SECRET}\n` },
    ),
  ).toStrictEqual({ ok: false, commits: 1, code: "omitted_file_scan_failed", exitCode: 1 });
  // Secret added and removed on a merged branch is still caught.
  {
    const { root, commit, git } = makeRepo();
    commit({ "a.ts": "export const a = 1;\n" }, "base");
    git("checkout", "-b", "feat");
    commit({ "leak.txt": `${TEST_SECRET}\n` }, "oops");
    commit({ "leak.txt": null, "ok.txt": "clean\n" }, "remove");
    git("checkout", "main");
    const base = commit({ "main.txt": "main\n" }, "main");
    git("merge", "--no-ff", "feat", "-m", "merge feat");
    if (scan(root, base, git("rev-parse", "HEAD")).code !== "diff_scan_failed") expect.unreachable();
  }
  // What a merge of main brings in was there before. What the merge itself adds is caught, also in a conflict.
  for (const [own, code] of [
    [{ "a.ts": "both\n" }, "clean"],
    [{ "a.ts": `both ${TEST_SECRET}\n` }, "diff_scan_failed"],
    [{ "a.ts": "both\n", "new.txt": `${TEST_SECRET}\n` }, "diff_scan_failed"],
  ] as const) {
    const { root, commit, git } = makeRepo();
    commit({ "a.ts": "start\n" }, "base");
    git("checkout", "-b", "feat");
    commit({ "a.ts": "feat\n" }, "feat");
    git("checkout", "main");
    const base = commit({ "a.ts": "main\n", "old.txt": `${TEST_SECRET}\n` }, "main");
    git("checkout", "feat");
    expect(() => git("merge", "main")).toThrow();
    const head = commit(own, "merge main");
    if (scan(root, base, head).code !== code) expect.unreachable();
    if ("new.txt" in own) {
      // Neither the net commit nor the remerge should need write access to the repository.
      const objects = join(root, ".git/objects");
      fs.chmodSync(objects, 0o555);
      try {
        expect(scan(root, base, head)).toStrictEqual({ ok: false, commits: 2, code: "diff_scan_failed", exitCode: 1 });
      } finally {
        fs.chmodSync(objects, 0o755);
      }
    }
  }
  // Secret in an unchanged renamed file is caught because rename detection is disabled.
  {
    const { root, commit } = makeRepo();
    const base = commit({ "old.txt": `${TEST_SECRET}\n` }, "base");
    fs.renameSync(join(root, "old.txt"), join(root, "moved.txt"));
    if (scan(root, base, commit({}, "rename")).code !== "diff_scan_failed") expect.unreachable();
  }
});

// Why: only octopus merges need a diff against each parent, including files added by the merge itself.
test("octopus merges scan both the patch and omitted blobs", () => {
  for (const [main, own, code] of [
    ["main", {}, "clean"],
    [TEST_SECRET, {}, "diff_scan_failed"], // Only visible against the other parents.
    ["main", { "new.txt": TEST_SECRET }, "diff_scan_failed"],
    ["main", { "new.bin": TEST_SECRET }, "omitted_file_scan_failed"],
  ] as const) {
    const { root, commit, git } = makeRepo();
    commit({ ".gitattributes": "*.bin -diff\n" });
    for (const name of ["left", "right"]) {
      git("checkout", "-b", name, "main");
      commit({ [name]: "clean\n" });
    }
    git("checkout", "main");
    const base = commit({ "main.txt": main });
    git("merge", "-s", "octopus", "--no-commit", "left", "right");
    const head = commit(own);
    if (git("show", "-s", "--format=%P", head).split(" ").length !== 3) expect.unreachable();
    if (scan(root, base, head).code !== code) expect.unreachable();
  }
});

// Why: a different merge strategy must neither rescan the base nor hide new content.
test("two-parent merges scan the resolution and unrelated roots", () => {
  for (const strategy of ["ours", "resolve", "unrelated"]) {
    const { root, commit, git } = makeRepo();
    commit({ "start.txt": "start\n" });
    git("checkout", strategy === "unrelated" ? "--orphan" : "-b", "side");
    commit({ "side.txt": strategy === "unrelated" ? TEST_SECRET : "side\n" });
    git("checkout", "main");
    const base = commit({ "old.txt": TEST_SECRET });
    const options = strategy === "unrelated" ? ["--allow-unrelated-histories"] : ["-s", strategy];
    git("merge", "--no-commit", ...options, "side");
    const head = commit(strategy === "resolve" ? { "own.txt": TEST_SECRET } : {});
    expect(scan(root, base, head).code, strategy).toBe(strategy === "ours" ? "clean" : "diff_scan_failed");
  }
});

// Why: signatures at the start or at fixed offsets must not suppress the rest of the scan.
for (const [signature, offset] of [
  ["%PDF-1.7", 0],
  ["%!PS-Adobe-3.0", 0],
  ["DICM", 128],
  ["ustar", 257],
  ["CD001", 32769],
] as const) {
  test(`patch with ${signature} at byte ${offset} still scans later files`, () => {
    const { root, commit } = makeRepo();
    const base = commit({});
    const head = commit({ "00.txt": "x".repeat(offset) + signature, "src/file.ts": TEST_SECRET });
    if (scan(root, base, head).code !== "diff_scan_failed") expect.unreachable();
  });
}

test("a signature does not suppress additions in the same hunk", () => {
  const { root, commit } = makeRepo();
  const headFiles = { "file.txt": `%PDF-1.7\n${TEST_SECRET}` };
  if (scan(root, commit({}), commit(headFiles)).code !== "diff_scan_failed") expect.unreachable();
});

test("a signature in a later commit cannot hide an earlier addition", () => {
  const { root, commit } = makeRepo();
  const base = commit({});
  commit({ "file.txt": TEST_SECRET });
  const head = commit({ "file.txt": null, "00.txt": "%PDF-1.4\n" });
  if (scan(root, base, head).code !== "diff_scan_failed") expect.unreachable();
});

test("messages with a file signature still reach the scanner", () => {
  const { root, commit } = makeRepo();
  if (scan(root, commit({}), commit({}, `%PDF-1.7\n${TEST_SECRET}`)).code !== "message_scan_failed")
    expect.unreachable();
});

for (const header of ["%PDF-1.7", "\x7fELF", "PK\x03\x04"]) {
  test(`omitted blobs with signature ${JSON.stringify(header)} still reach the scanner`, () => {
    const { root, commit } = makeRepo();
    const base = commit({ ".gitattributes": "*.bin -diff\n" });
    if (scan(root, base, commit({ "file.bin": `${header}\n${TEST_SECRET}` })).code !== "omitted_file_scan_failed")
      expect.unreachable();
  });
}

// Why: remerging may show only deleted conflict markers, or no change at all.
for (const [conflict, main] of [
  ["content", "one\nthree\n"],
  ["delete", null],
  ["binary", "main\0"],
] as const) {
  test(`restoring a secret from one side of a ${conflict} conflict fails`, () => {
    const { root, commit, git } = makeRepo();
    const original = `one\n${TEST_SECRET}\nthree\n`;
    const side = `side\n${TEST_SECRET}\nthree\n`;
    commit({ file: original });
    git("checkout", "-b", "side");
    commit({ file: side });
    git("checkout", "main");
    const base = commit({ file: main });
    git("checkout", "side");
    expect(() => git("merge", "main")).toThrow();
    const head = commit({ file: side });
    expect(scan(root, base, head).code).toBe(conflict === "binary" ? "omitted_file_scan_failed" : "diff_scan_failed");
  });
}

// Why: repository settings must not change the bytes, paths or modes seen by either Git invocation.
for (const [key, value] of [
  ["diff.clean.textconv", "echo clean"],
  ["diff.ignoreSubmodules", "all"],
  ["i18n.logOutputEncoding", "utf-16le"],
  ["diff.relative", "true"],
] as const) {
  test(`scanning ignores ${key}`, () => {
    const { root, commit, git } = makeRepo();
    const base = commit({ ".gitattributes": "*.txt diff=clean\n", "sub/file": "ok" });
    git("config", key, value);
    if (key === "diff.ignoreSubmodules") {
      git("update-index", "--add", "--cacheinfo", `160000,${base},link`);
      git("commit", "-m", "link");
      if (scan(root, base, "HEAD").code !== "unscanned_change") expect.unreachable();
    } else if (key === "i18n.logOutputEncoding") {
      if (scan(root, base, commit({}, TEST_SECRET)).code !== "message_scan_failed") expect.unreachable();
    } else {
      if (scan(join(root, "sub"), base, commit({ "file.txt": TEST_SECRET })).code !== "diff_scan_failed")
        expect.unreachable();
    }
  });
}

// The scanner can split a long line in the middle of a token on stdin.
for (const source of ["message", "blob"]) {
  test(`scans a token across a long ${source} read boundary`, () => {
    const { root, commit } = makeRepo();
    const base = commit({ ".gitattributes": "*.dat -diff\n" });
    const line = `${"x".repeat(84_730)}"${TEST_SECRET}"`;
    const head = source === "message" ? commit({}, line) : commit({ "file.dat": line });
    expect(scan(root, base, head).code).toBe(source === "message" ? "message_scan_failed" : "omitted_file_scan_failed");
  });
}

for (const [path, body] of [
  ["store.p12", "\x30\x82\0\x01"],
  ["store.pfx", ""],
  ["keys/store.JKS", "fixture"],
  ["store.keystore", "\0"],
] as const) {
  test(`refuses ${path} by name regardless of contents`, () => {
    const { root, commit } = makeRepo();
    if (scan(root, commit({}), commit({ [path]: body })).code !== "key_store_forbidden") expect.unreachable();
  });
}

// Keep path-specific rules, but never exempt provider tokens or private keys by path.
for (const [path, body] of [
  ["config.yaml", `kind: Secret\ndata:\n  name: ${Buffer.from("sample value").toString("base64")}\n`],
  ["nuget.config", `<add key="ClearTextPassword" value="${"abcd".repeat(4)}" />`],
  ["config.php", `'secret_key' => 'sk_${"a".repeat(29)}'`],
  ["config.tf", `password = "${"abcde".repeat(2)}"`],
  ["package-lock.json", TEST_SECRET],
  ["pnpm-lock.yaml", TEST_SECRET],
  ["icon.svg", TEST_SECRET],
  ["jquery-3.7.1.min.js", TEST_SECRET],
  ["gitleaks.toml", TEST_SECRET],
  ["node_modules/@octokit/auth-token/README.md", `ghp_${TEST_SECRET.slice(-36)}`],
  ["key.bin", `-----BEGIN PRIVATE KEY-----\n${"x".repeat(80)}\n-----END PRIVATE KEY-----`],
] as const) {
  test(`applies scanner path rules to ${path}`, () => {
    const { root, commit } = makeRepo();
    const result = scan(root, commit({}), commit({ [path]: body }));
    if (result.code !== "diff_scan_failed") expect.unreachable();
  });
}

const digest = `"${"0123456789abcdef".repeat(4)}"`;

test("the generic key rule accepts the test command UUID and ignores lockfile hashes", () => {
  const { root, commit } = makeRepo();
  const uuid = "0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11";
  const headFiles = { "test.ts": `const cancelKey = "${uuid}";`, "package-lock.json": `"token": ${digest}` };
  if (scan(root, commit({}), commit(headFiles)).code !== "clean") expect.unreachable();
});

// Why: a key and an unrelated value in separate files or hunks must not form one match.
for (const [key, value] of [
  ["const heroku =", '"f47ac10b-58cc-4372-a567-0e02b2c3d479"'],
  ["export const token =", digest],
] as const) {
  test(`does not join ${key} to a different file`, () => {
    const { root, commit } = makeRepo();
    if (scan(root, commit({}), commit({ "a.ts": key, "b.ts": value })).code !== "clean") expect.unreachable();
  });
}

test("does not join separate hunks of the same file", () => {
  const { root, commit } = makeRepo();
  const middle = "unchanged\n".repeat(16);
  const base = commit({ "doc.ts": middle });
  const head = commit({ "doc.ts": `export const apiKey =\n${middle}${digest}\n` });
  if (scan(root, base, head).code !== "clean") expect.unreachable();
});
