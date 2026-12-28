import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replace(/^ *#.*\n/gm, "");
const steps = ["ci", "package"].flatMap((name) => workflow(name).split(/^ {6}- /m));

// Why: a queued commit can hold several changes, and HEAD^1 would leave all but the last one unchecked.
test("a check of what changed compares a queued commit with the base that the queue names", () => {
  const compared = steps.filter((step) => step.includes("HEAD^1"));
  const checks = compared.filter((step) => step.includes('--base "$BASE"'));
  const choices = compared.filter((step) => step.includes("git diff"));
  assert.equal(choices.length, 2);
  for (const step of choices) {
    assert.match(step, /BASE: .*github\.event\.merge_group\.base_sha/);
    assert.match(step, /if \[ "\$EVENT" != push \]; then git diff .* "\$BASE" HEAD/);
  }
  const ci = workflow("ci");
  assert.match(ci, /git fetch .*origin "\$BASE"[\s\S]*since: .*github\.event\.merge_group\.base_sha/);
  assert.match(choices[1] ?? "", /git fetch .*origin "\$BASE"/);
  assert.equal(checks.length, 3);
  for (const step of checks) {
    assert.match(step, /BASE: \$\{\{ .*github\.event\.merge_group\.base_sha \|\| 'HEAD\^1' \}\}/);
    assert.match(step, /--base "\$BASE"/);
    assert.doesNotMatch(step, /--base "?HEAD/);
  }
  // A shallow checkout doesn't have that base. The secret scan has the whole history.
  const fetching =
    /if \[ "\$BASE" != "HEAD\^1" \]; then git fetch --quiet --depth=1 origin "\$BASE"; fi\n[\s\S]*--base "\$BASE"/;
  const [scan, ...others] = checks.filter((step) => !fetching.test(step));
  assert.match(scan ?? "", /scan-diff/);
  assert.equal(others.length, 0);
  const security =
    workflow("ci")
      .split(/^ {2}security:\n/m)[1]
      ?.split(/^ {2}\w/m)[0] ?? "";
  assert.match(security, /fetch-depth: 0\n/);
});

test("a merge group starts the checks and never a release, and its run lets nobody release", () => {
  assert.match(workflow("release-client"), /workflows\/ci\.yml\/runs\?head_sha=\$GITHUB_SHA&event=push&branch=main/);
  const ci = workflow("ci");
  assert.match(ci, /group: ci-\$\{\{ github.event_name == 'pull_request' && github.ref \|\| github.sha \}\}/);
  assert.match(ci, /group: release-\$\{\{ matrix.package.id \}\}\n +cancel-in-progress: false/);
  assert.match(ci, /^ {2}merge_group:\n {4}types: \[checks_requested\]$/m);
  assert.match(ci, /^ {2}release:\n(?: {4}.*\n)*? {4}if: github\.event_name == 'push' && /m);
  // Nothing else may act outside: only the release has an environment or may do more than read.
  const [before = "", release = ""] = ci.split(/^ {2}release:\n/m);
  assert.match(release, /environment: npm/);
  assert.doesNotMatch(before + workflow("package"), /secrets\.|environment:|: write\b/);
});
