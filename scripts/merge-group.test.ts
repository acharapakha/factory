import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8").replace(/^ *#.*\n/gm, "");
const steps = ["ci", "package"].flatMap((name) => workflow(name).split(/^ {6}- /m));
const job = (name: string) =>
  workflow("ci")
    .split(`\n  ${name}:\n`)[1]
    ?.split(/^ {2}[\w-]+:\n/m)[0] ?? "";

describe("merge group", () => {
  // Why: a queued commit can hold several changes, and HEAD^1 would leave all but the last one unchecked.
  it("a check of what changed compares a queued commit with the base that the queue names", () => {
    const compared = steps.filter((step) => step.includes("HEAD^1"));
    const checks = compared.filter((step) => step.includes('--base "$BASE"'));
    const choices = compared.filter((step) => step.includes("git diff"));
    if (choices.length !== 2) expect.unreachable();
    for (const step of choices) {
      expect(step).toMatch(/BASE: .*github\.event\.merge_group\.base_sha/);
      expect(step).toMatch(/pull_request\|draft\|merge_group\) git diff .* "\$BASE" HEAD/);
    }
    const prepare = job("prepare");
    expect(prepare).toMatch(
      /if: github\.event_name == 'merge_group'\n +env:\n +BASE: \$\{\{ github\.event\.merge_group\.base_sha \}\}\n +run: git fetch .*origin "\$BASE"[\s\S]*since: .*github\.event\.merge_group\.base_sha[\s\S]*git diff/,
    );
    expect(job("ci-ok")).toMatch(/git fetch .*origin "\$BASE"[\s\S]*git diff/);
    if (checks.length !== 3) expect.unreachable();
    for (const step of checks) {
      expect(step).toMatch(/BASE: \$\{\{ .*github\.event\.merge_group\.base_sha \|\| 'HEAD\^1' \}\}/);
      expect(step).toMatch(/--base "\$BASE"/);
      expect(step).not.toMatch(/--base "?HEAD/);
    }
    // A shallow checkout doesn't have that base. The secret scan has the whole history.
    const fetching =
      /if (?:\[ "\$BASE" != "HEAD\^1" \]|\[\[ "\$BASE" != HEAD\^1 \]\]); then git fetch --quiet --depth=1 origin "\$BASE"; fi\n[\s\S]*--base "\$BASE"/;
    const [scan, ...others] = checks.filter((step) => !fetching.test(step));
    expect(scan ?? "").toMatch(/scan-diff/);
    if (others.length !== 0) expect.unreachable();
    expect(job("security")).toMatch(/fetch-depth: 0\n[\s\S]*scan-diff/);
  });

  // A speculative commit must never receive release permissions.
  it("a merge group starts the checks and never a release, and its run lets nobody release", () => {
    expect(workflow("release-client")).toMatch(
      /workflows\/ci\.yml\/runs\?head_sha=\$GITHUB_SHA&event=push&branch=main/,
    );
    const ci = workflow("ci");
    expect(ci).toMatch(
      /group: ci-\$\{\{ .*'full-run' \|\| github.event_name == 'pull_request' && github.ref \|\| github.sha \}\}/,
    );
    expect(ci).toMatch(/group: release-\$\{\{ matrix.package.id \}\}\n(?: +#.*\n)* +queue: max/);
    expect(ci).toMatch(/^ {2}merge_group:\n {4}types: \[checks_requested\]$/m);
    expect(ci).toMatch(/^ {2}release:\n(?: {4}.*\n)*? {4}if: github\.event_name == 'push' && /m);
    // The checks before release are read-only.
    const [before = "", release = ""] = ci.split(/^ {2}release:\n/m);
    expect(release).toMatch(/environment: npm/);
    expect(before + workflow("package")).not.toMatch(/secrets\.|environment:|: write\b/);
  });

  // Why: dispatch can pick another branch, and a scheduled run shares its commit with a push.
  it("only main reports full runs, in a separate queue, after all checks", () => {
    const ci = workflow("ci");
    expect(ci).not.toMatch(/schedule/);
    expect(ci).toMatch(/^ {2}workflow_dispatch:/m);
    expect(ci).toMatch(/^ {2}ci-ok:\n {4}if: always\(\)$/m);
    expect(ci).toMatch(/github.event.pull_request.draft && 'ci-ok \(draft\)'/);
    expect(ci).toMatch(/group: ci-.*'workflow_dispatch'.*'full-run'/);
    const report = ci.split("\n  full-run:\n")[1] ?? "";
    expect(report).toMatch(/if: always\(\).*github.ref == 'refs\/heads\/main'.*'workflow_dispatch'/);
    expect(report).toMatch(/permissions:\n +issues: write\n +actions: read\n +contents: read/);
    expect(report).toMatch(/node scripts\/full-run.ts/);
    const needs = report
      .match(/needs:\s*\[([^\]]+)\]/)?.[1]
      ?.split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    expect<unknown>(needs).toStrictEqual(
      [...(ci.split("\njobs:\n")[1]?.matchAll(/^ {2}([\w-]+):$/gm) ?? [])].map((m) => m[1]).slice(0, -1),
    );
    expect(ci).toMatch(
      /if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'\n[\s\S]*node scripts\/already-tested.ts/,
    );
    expect(ci).toMatch(/prepare \(main #/);
    expect(ci).toMatch(/prepare \(queue for main\)/);
    expect(ci).toMatch(/steps.proof.outputs.run && steps.discover.outputs.releases/);
    expect(ci).toMatch(/needs.prepare.outputs.proof[\s\S]*node scripts\/already-tested.ts verify/);
    expect(workflow("release-client")).toMatch(/node scripts\/already-tested.ts release/);
  });

  // Why: even a skipped run of ci.yml would enter the history that main relies on.
  it("only the small main job is scheduled and can dispatch CI", () => {
    const schedule = workflow("full-run");
    expect(schedule).toMatch(/on:\n {2}schedule:\n {4}- cron: "17 2 \* \* \*"\n {4}- cron: "17 8,14,20 \* \* \*"/);
    expect(schedule.split("jobs:")[1]?.match(/^ {2}[\w-]+:$/gm)).toStrictEqual(["  dispatch:"]);
    expect(schedule).toMatch(/^concurrency: full-run-check$/m);
    expect(schedule).toMatch(/permissions: \{\}/);
    expect(schedule).toMatch(/permissions:\n {6}actions: write\n {6}contents: read\n {4}\w/);
    expect(schedule).toMatch(/test "\$GITHUB_REF" = refs\/heads\/main[\s\S]*actions\/checkout@[a-f0-9]{40}/);
    expect(schedule).toMatch(/persist-credentials: false/);
    expect(schedule).toMatch(/GITHUB_TOKEN: \$\{\{ github.token \}\}/);
    expect(schedule).toMatch(/github.event.schedule == '17 2 \* \* \*'/);
    expect(schedule).toMatch(/node scripts\/schedule-full-run.ts/);
    expect(schedule).not.toMatch(/install|secrets\.|workflow_dispatch|pull_request/);
  });

  it("the merge queue gates both stack suites and every unit test part", () => {
    const tests = job("test");
    const stack = job("local-stack");
    const gate = job("ci-ok");
    expect(tests).toMatch(/name: test \(.*matrix\.part.*\)/);
    expect(stack).toMatch(/name: local-stack \(.*matrix\.part.*\)/);
    expect(stack).toMatch(/if: matrix\.part == 'nats'\s+shell: bash\s+run: \|[\s\S]*nats\.test\.sh --stack/);
    expect(stack).toMatch(/if: matrix\.part == 'upgrade'\s+run: deploy\/local\/test\/upgrade\.test\.sh/);
    expect(gate).toMatch(/needs: \[[^\]]*\btest\b[^\]]*\blocal-stack\b/);
  });
});
