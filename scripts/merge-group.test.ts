import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replace(/^ *#.*\n/gm, "");
const steps = ["ci", "package"].flatMap((name) => workflow(name).split(/^ {6}- /m));

// Why: a group can hold several pull requests, and HEAD^1 would leave all but the last one unchecked.
test("every comparison with the previous commit uses the base of a merge group instead", () => {
  const compared = steps.filter((step) => step.includes("HEAD^1"));
  assert.ok(compared.length >= 5);
  for (const step of compared) {
    assert.match(step, /github\.event\.merge_group\.base_sha \|\| '/);
    // The previous commit is only the default of the expression, or what tells that nothing has to be fetched.
    for (const line of step.split("\n").filter((line) => line.includes("HEAD^1")))
      assert.match(line, /\$\{\{ github\.event.*\}\}|if \[ "\$BASE" != "HEAD\^1" \]/, line);
  }
});

test("a merge group starts the checks and never a release", () => {
  const ci = workflow("ci");
  assert.match(ci, /^ {2}merge_group:\n {4}types: \[checks_requested\]$/m);
  assert.match(ci, /^ {2}release:\n(?: {4}.*\n)*? {4}if: github\.event_name == 'push' && /m);
  // Nothing else may act outside: only the release has an environment or may do more than read.
  const [before = "", release = ""] = ci.split(/^ {2}release:\n/m);
  assert.match(release, /environment: npm/);
  assert.doesNotMatch(before + workflow("package"), /secrets\.|environment:|: write\b/);
});

test("the jobs chosen by changed files see every pull request of a group", (t) => {
  const run = steps.find((step) => step.startsWith("id: changes"))?.match(/^ {8}run: \|\n((?: {10}.*\n)+)/m)?.[1];
  assert.ok(run);
  const root = mkdtempSync(join(tmpdir(), "merge-group-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=a", "-c", "user.email=a@example.invalid", "-c", "core.hooksPath=/dev/null", ...args],
      {
        cwd: root,
        encoding: "utf8",
      },
    ).trim();
  const commit = (path: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), "text\n");
    git("add", "-A");
    git("commit", "-qm", path);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const base = commit("README.md");
  commit("deploy/local/compose.yaml");
  commit("docs/note.md");
  const chosen = (from: string) => {
    const output = join(root, ".git", "output");
    writeFileSync(output, "");
    const done = spawnSync("bash", ["-e", "-c", run], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, BEFORE: "", BASE: from, RUNNER_TEMP: join(root, ".git"), GITHUB_OUTPUT: output },
    });
    assert.equal(done.status, 0, done.stderr);
    return readFileSync(output, "utf8").split("\n");
  };
  assert.ok(chosen("HEAD^1").includes("local-stack=false"));
  assert.ok(chosen(base).includes("local-stack=true"));
});
