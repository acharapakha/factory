import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CheckEntry,
  type CheckSuite,
  type ChecksRead,
  judgeChecks,
  type RequiredCheck,
} from "@acharapakha/factory-ports/code-host";

const run = (name: string, conclusion: CheckEntry["conclusion"] = "success", more: Partial<CheckEntry> = {}) =>
  ({ name, kind: "check_run", status: conclusion ? "completed" : "in_progress", conclusion, ...more }) as const;
const suite = (
  status: string | null,
  runs = 1,
  conclusion: string | null = null,
  mayNeverStart = true,
): CheckSuite => ({
  mayNeverStart,
  status,
  conclusion,
  runs,
});
const done = suite("completed", 1, "success");
const byProject = (name: string): RequiredCheck => ({ name, mustSucceed: true });
const byHost = (name: string, appId?: number): RequiredCheck => ({
  name,
  mustSucceed: false,
  ...(appId === undefined ? {} : { appId }),
});

// Why: this table is the whole rule for a merge. Too much "green" merges untested code, too much "failed" ends work for
// good, and a wait without a name leaves the owner guessing.
const CASES: readonly (readonly [string, Partial<ChecksRead>, string])[] = [
  ["a success", {}, "green"],
  [
    "a success next to skipped and neutral ones",
    { entries: [run("a"), run("b", "skipped"), run("c", "neutral")] },
    "green",
  ],
  ["a host without suites", { suites: [] }, "green"],
  ["an app that never starts its suite", { suites: [done, suite("queued", 0)] }, "green"],

  ["a workflow that is about to start", { suites: [done, suite("queued", 0, null, false)] }, "pending"],
  ["a suite that is over without a result", { suites: [suite("completed")] }, "pending"],
  ["a suite that is over and pending", { suites: [suite("completed", 1, "pending")] }, "pending"],
  ["a suite with a result nobody knows", { suites: [suite("completed", 1, "new")] }, "pending"],

  ["nothing at all", { entries: [], suites: [] }, "none ci_never_started"],
  ["only a suite that never starts", { entries: [], suites: [suite("queued", 0)] }, "none ci_never_started"],

  ["suites that changed while they were read", { settled: false }, "pending"],
  ["a job that waits for others", { suites: [suite("in_progress", 2)] }, "pending"],
  ["a queued suite with runs", { suites: [suite("queued", 1)] }, "pending"],
  ["a second workflow before its first job", { suites: [done, suite("in_progress", 0)] }, "pending"],
  ["a workflow held back", { suites: [done, suite("waiting", 0)] }, "pending"],
  ["a workflow behind another one", { suites: [done, suite("pending", 0)] }, "pending"],
  ["a suite without a status", { suites: [suite(null, 0)] }, "pending"],
  ["a first suite without a check", { entries: [], suites: [suite("in_progress", 0)] }, "pending"],
  ["a running check", { entries: [run("a"), run("b", null)] }, "pending"],
  ["a pending status", { entries: [run("a"), run("b", "pending")] }, "pending"],
  [
    "an old failure while a re-run is on",
    { entries: [run("a", "failure")], suites: [suite("in_progress")] },
    "pending",
  ],
  ["an old failure in changing suites", { entries: [run("a", "failure")], settled: false }, "pending"],

  ["a failure", { entries: [run("a"), run("b", "failure")] }, "failed ci_failed:b"],
  ["a cancelled check", { entries: [run("a"), run("b", "cancelled")] }, "failed ci_failed:b"],
  ["a failure next to a pending status", { entries: [run("a", "failure"), run("b", "pending")] }, "failed ci_failed:a"],
  ["a workflow that could not start", { suites: [done, suite("completed", 0, "startup_failure")] }, "failed ci_failed"],
  ["that alone", { entries: [], suites: [suite("completed", 0, "startup_failure")] }, "failed ci_failed"],
  ["a failed suite", { suites: [suite("completed", 1, "failure")] }, "failed ci_failed"],
  [
    "two failures with names from outside",
    {
      entries: [run("package (api) / test", "failure"), run("x:y\u001b[2J", "failure"), run("x:y\u001b[2J", "failure")],
    },
    "failed ci_failed:package_api_test:x_y_2J",
  ],
  [
    "a failure whose name has no usable letter",
    { entries: [run("Größe", "failure"), run("✓", "failure")] },
    "failed ci_failed:Gr_e",
  ],
  [
    "more failures than a code can hold",
    { entries: [run("a".repeat(100), "failure"), run("b".repeat(100), "failure"), run("c", "failure")] },
    `failed ci_failed:${"a".repeat(100)}:c`,
  ],
  [
    "a skipped check of the project",
    { entries: [run("a"), run("b", "skipped")], required: [byProject("b")] },
    "failed ci_failed:b",
  ],
  [
    "a skipped check of the project while another is missing",
    { entries: [run("a", "skipped")], required: [byProject("late"), byProject("a")] },
    "failed ci_failed:a",
  ],
  [
    "one of two checks with the project's name",
    { entries: [run("a"), run("a", "neutral")], required: [byProject("a")] },
    "failed ci_failed:a",
  ],

  ["a missing check of the project", { required: [byProject("ci-ok")] }, "pending ci_check_missing:ci-ok"],
  ["a missing check of the host", { required: [byHost("ci-ok")] }, "pending ci_check_missing:ci-ok"],
  ["a missing check while others run", { entries: [run("a", null)], required: [byHost("ci-ok")] }, "pending"],
  ["a name that is no identifier", { required: [byHost("Build / Größe")] }, "pending ci_check_missing:Build_Gr_e"],
  ["a skipped check of the host", { entries: [run("a"), run("b", "skipped")], required: [byHost("b")] }, "green"],
  ["the right app", { entries: [run("a", "success", { appId: 7 })], required: [byHost("a", 7)] }, "green"],
  [
    "another app",
    { entries: [run("a", "success", { appId: 8 })], required: [byHost("a", 7)] },
    "pending ci_check_missing:a",
  ],
  [
    "a status with an app's name",
    { entries: [run("a", "success", { kind: "commit_status", appId: 7 })], required: [byHost("a", 7)] },
    "pending ci_check_missing:a",
  ],
  ["only skipped checks", { entries: [run("a", "skipped"), run("b", "neutral")] }, "pending ci_only_skipped"],
];
for (const [name, read, expected] of CASES) {
  test(`${name}: ${expected}`, () => {
    const { overall, awaited } = judgeChecks({
      entries: [run("a")],
      suites: [done],
      required: [],
      settled: true,
      ...read,
    });
    assert.equal([overall, awaited].filter(Boolean).join(" "), expected);
  });
}

test("a long name still gives an identifier", () => {
  const long = "x".repeat(300);
  for (const read of [{ required: [byHost(long)] }, { entries: [run(long, "failure")] }]) {
    const { awaited } = judgeChecks({ entries: [run("a")], suites: [], required: [], settled: true, ...read });
    assert.equal(awaited?.length, 128);
  }
});
