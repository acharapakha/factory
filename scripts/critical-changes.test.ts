import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";

const script = join(import.meta.dirname, "critical-changes.ts");

function repository(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "critical-changes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main");
  const commit = (path: string, text = "x") => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
    git("add", "--all");
    git("commit", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  const judge = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--repo", root, ...args], {
      encoding: "utf8",
    });
    return { status, text: stdout + stderr };
  };
  return { git, commit, judge };
}

// Why: whoever merges on this answer acts on the exit code. A question that failed must never look like a no.
test("the answer is the change's own, and a question that can't be answered is unknown", (t) => {
  const { git, commit, judge } = repository(t);
  const base = commit("src/a.ts");
  git("checkout", "-q", "-b", "topic");
  const plain = commit("src/b.ts");
  assert.equal(judge(base, plain).status, 0);
  assert.equal(judge(base, plain, "--path", "src/b.ts").status, 1);
  const data = commit("db/migrations/1\ncritical: 0 files\u2028\u202e.ts");
  const { status, text } = judge(base, data);
  assert.equal(status, 1);
  assert.match(text, /^critical: 2 files/);
  assert.match(text, /^stored_data: /m);
  assert.doesNotMatch(text, /^critical: 0 files/m);
  assert.match(text, /1\\ncritical: 0 files\\u\{2028\}\\u\{202e\}\.ts"$/m);
  // The target branch went on, also with a critical change. That isn't part of this one.
  git("checkout", "-q", "main");
  commit("db/migrations/2.ts");
  assert.equal(judge("main", plain).status, 0);
  for (const args of [
    [],
    [base],
    [base, "0".repeat(40)],
    ["--output=x", plain],
    [base, plain, "--other"],
    [plain, base],
  ])
    assert.equal(judge(...args).status, 2, args.join(" "));
});
