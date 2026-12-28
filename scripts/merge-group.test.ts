import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replace(/^ *#.*\n/gm, "");
const steps = ["ci", "package"].flatMap((name) => workflow(name).split(/^ {6}- /m));

// Why: a queued commit can hold several changes, and HEAD^1 would leave all but the last one unchecked.
test("a check of what changed compares a queued commit with the base that the queue names", () => {
  const compared = steps.filter((step) => step.includes("HEAD^1"));
  // Only a pull request chooses its jobs. A queue runs all of them.
  const choosing =
    /if \[ "\$EVENT" = pull_request \]; then git diff .* HEAD\^1 |github\.event_name == 'pull_request' && 'HEAD\^1' \|\| ''/;
  const checks = compared.filter((step) => !choosing.test(step));
  assert.equal(checks.length, 3);
  for (const step of checks) {
    assert.match(step, /BASE: \$\{\{ .*github\.event\.merge_group\.base_sha \|\| 'HEAD\^1' \}\}/);
    assert.match(step, /--base "\$BASE"/);
    assert.doesNotMatch(step, /--base "?HEAD/);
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
