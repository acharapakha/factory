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
    assert.match(step, /pull_request\|draft\|merge_group\) git diff .* "\$BASE" HEAD/);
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
  assert.match(
    ci,
    /group: ci-\$\{\{ .*'full-run' \|\| github.event_name == 'pull_request' && github.ref \|\| github.sha \}\}/,
  );
  assert.match(ci, /group: release-\$\{\{ matrix.package.id \}\}\n(?: +#.*\n)* +queue: max/);
  assert.match(ci, /^ {2}merge_group:\n {4}types: \[checks_requested\]$/m);
  assert.match(ci, /^ {2}release:\n(?: {4}.*\n)*? {4}if: github\.event_name == 'push' && /m);
  // The checks before release are read-only.
  const [before = "", release = ""] = ci.split(/^ {2}release:\n/m);
  assert.match(release, /environment: npm/);
  assert.doesNotMatch(before + workflow("package"), /secrets\.|environment:|: write\b/);
});

// Why: dispatch can pick another branch, and a scheduled run shares its commit with a push.
test("only main reports full runs, in a separate queue, after all checks", () => {
  const ci = workflow("ci");
  assert.doesNotMatch(ci, /schedule/);
  assert.match(ci, /^ {2}workflow_dispatch:/m);
  assert.match(ci, /^ {2}ci-ok:\n {4}if: always\(\)$/m);
  assert.match(ci, /github.event.pull_request.draft && 'ci-ok \(draft\)'/);
  assert.match(ci, /group: ci-.*'workflow_dispatch'.*'full-run'/);
  const report = ci.split("\n  full-run:\n")[1] ?? "";
  assert.match(report, /if: always\(\).*github.ref == 'refs\/heads\/main'.*'workflow_dispatch'/);
  assert.match(report, /permissions:\n +issues: write\n +actions: read\n +contents: read/);
  assert.match(report, /node scripts\/full-run.ts/);
  const needs = report
    .match(/needs:\s*\[([^\]]+)\]/)?.[1]
    ?.split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  assert.deepEqual(
    needs,
    [...(ci.split("\njobs:\n")[1]?.matchAll(/^ {2}([\w-]+):$/gm) ?? [])].map((m) => m[1]).slice(0, -1),
  );
  assert.match(
    ci,
    /if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'\n[\s\S]*node scripts\/already-tested.ts/,
  );
  assert.match(ci, /prepare \(main #/);
  assert.match(ci, /prepare \(queue for main\)/);
  assert.match(ci, /steps.proof.outputs.run && steps.discover.outputs.releases/);
  assert.match(ci, /needs.prepare.outputs.proof[\s\S]*node scripts\/already-tested.ts verify/);
  assert.match(workflow("release-client"), /node scripts\/already-tested.ts release/);
});

// Why: even a skipped run of ci.yml would enter the history that main relies on.
test("only the small main job is scheduled and can dispatch CI", () => {
  const schedule = workflow("full-run");
  assert.match(schedule, /on:\n {2}schedule:\n {4}- cron: "17 2 \* \* \*"\n {4}- cron: "17 8,14,20 \* \* \*"/);
  assert.deepEqual(schedule.split("jobs:")[1]?.match(/^ {2}[\w-]+:$/gm), ["  dispatch:"]);
  assert.match(schedule, /^concurrency: full-run-check$/m);
  assert.match(schedule, /permissions: \{\}/);
  assert.match(schedule, /permissions:\n {6}actions: write\n {6}contents: read\n {4}\w/);
  assert.match(schedule, /test "\$GITHUB_REF" = refs\/heads\/main[\s\S]*actions\/checkout@[a-f0-9]{40}/);
  assert.match(schedule, /persist-credentials: false/);
  assert.match(schedule, /GITHUB_TOKEN: \$\{\{ github.token \}\}/);
  assert.match(schedule, /github.event.schedule == '17 2 \* \* \*'/);
  assert.match(schedule, /node scripts\/schedule-full-run.ts/);
  assert.doesNotMatch(schedule, /install|secrets\.|workflow_dispatch|pull_request/);
});
