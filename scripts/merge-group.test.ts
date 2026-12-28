import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replace(/^ *#.*\n/gm, "");
const steps = ["ci", "package"].flatMap((name) => workflow(name).split(/^ {6}- /m));

// Why: a group can hold several pull requests, and HEAD^1 would leave all but the last one unchecked.
test("every comparison with the previous commit uses the base of a merge group instead", () => {
  const compared = steps.filter((step) => /HEAD\^1/.test(step));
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
