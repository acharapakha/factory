// Real-binary integration tests for scripts/security.ts. Runs in the security CI job with the
// pinned gitleaks binary (SECURITY_SCANNER_BIN) and fails immediately if the binary is missing.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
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

function makeRepo(t: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-live-")));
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

// Why: proves the real pinned gitleaks binary passes clean diffs and catches secrets across files, messages, merges, renames, and -diff lockfiles.
test("real pinned gitleaks binary enforces diff, message, merge, rename, and -diff scanning", (t) => {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: set by the security CI job to the fetched gitleaks binary.
  const binaryPath = process.env.SECURITY_SCANNER_BIN;
  assert.ok(binaryPath && binaryPath.length > 0, "SECURITY_SCANNER_BIN must be set to the pinned gitleaks binary");
  const scan = (cwd: string, base: string, head: string) => scanDiff({ cwd, base, head, binaryPath });
  const twoStep = (
    baseFiles: Readonly<Record<string, string>>,
    headFiles: Readonly<Record<string, string>>,
    msg = "head",
  ) => {
    const { root, commit } = makeRepo(t);
    return scan(root, commit(baseFiles, "base"), commit(headFiles, msg));
  };

  // Clean diff passes with real binary SHA-256 verification.
  assert.deepEqual(twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = 2;\n" }), {
    ok: true,
    commits: 1,
    code: "clean",
  });
  // Secret in file diff fails without echoing the secret.
  const fileLeak = twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": `export const k = "${TEST_SECRET}";\n` });
  assert.deepEqual(fileLeak, { ok: false, commits: 1, code: "diff_scan_failed", exitCode: 1 });
  assert.equal(JSON.stringify(fileLeak).includes(TEST_SECRET), false);
  // Secret in commit message fails via stdin scan.
  assert.deepEqual(
    twoStep({ "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = 2;\n" }, `leaked ${TEST_SECRET}`),
    { ok: false, commits: 1, code: "message_scan_failed", exitCode: 1 },
  );
  // Secret inside a -diff lockfile is caught by the omitted-blob stdin pass.
  assert.deepEqual(
    twoStep(
      { ".gitattributes": "pnpm-lock.yaml -diff\n", "pnpm-lock.yaml": "v: 9\n" },
      { "pnpm-lock.yaml": `v: 9\n# ${TEST_SECRET}\n` },
    ),
    { ok: false, commits: 1, code: "omitted_file_scan_failed", exitCode: 1 },
  );
  // Secret added and removed on a merged branch is still caught.
  {
    const { root, commit, git } = makeRepo(t);
    commit({ "a.ts": "export const a = 1;\n" }, "base");
    git("checkout", "-b", "feat");
    commit({ "leak.txt": `${TEST_SECRET}\n` }, "oops");
    commit({ "leak.txt": null, "ok.txt": "clean\n" }, "remove");
    git("checkout", "main");
    const base = commit({ "main.txt": "main\n" }, "main");
    git("merge", "--no-ff", "feat", "-m", "merge feat");
    assert.equal(scan(root, base, git("rev-parse", "HEAD")).code, "diff_scan_failed");
  }
  // What a merge of main brings in was there before. What the merge itself adds is caught, also in a conflict.
  for (const [own, code] of [
    [{ "a.ts": "both\n" }, "clean"],
    [{ "a.ts": `both ${TEST_SECRET}\n` }, "diff_scan_failed"],
    [{ "a.ts": "both\n", "new.txt": `${TEST_SECRET}\n` }, "diff_scan_failed"],
  ] as const) {
    const { root, commit, git } = makeRepo(t);
    commit({ "a.ts": "start\n" }, "base");
    git("checkout", "-b", "feat");
    commit({ "a.ts": "feat\n" }, "feat");
    git("checkout", "main");
    const base = commit({ "a.ts": "main\n", "old.txt": `${TEST_SECRET}\n` }, "main");
    git("checkout", "feat");
    assert.throws(() => git("merge", "main"));
    assert.equal(scan(root, base, commit(own, "merge main")).code, code);
  }
  // Secret in an unchanged renamed file is caught because rename detection is disabled.
  {
    const { root, commit } = makeRepo(t);
    const base = commit({ "old.txt": `${TEST_SECRET}\n` }, "base");
    fs.renameSync(join(root, "old.txt"), join(root, "moved.txt"));
    assert.equal(scan(root, base, commit({}, "rename")).code, "diff_scan_failed");
  }
});
