// The next step for an open pull request, over every combination of what can be seen on it.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { reasonText } from "@acharapakha/factory-contracts/words";
import { prWatch } from "../src/workflows/index.ts";

const { nextStep, STOP_REASONS } = prWatch;
type SeenPullRequest = prWatch.SeenPullRequest;
type MergeWay = prWatch.MergeWay;

const PUBLISHED = "a".repeat(40);
const OTHER = "b".repeat(40);
const WAYS: readonly MergeWay[] = ["direct", "queue", "external"];

/** An open pull request with all that the rules require. */
const READY: SeenPullRequest = {
  state: { variant: "open" },
  head: PUBLISHED,
  mergeable: "yes",
  checks: "passed",
  review: "enough",
};

const step = (seen: Partial<SeenPullRequest>, way: MergeWay = "direct") =>
  nextStep({ ...READY, ...seen }, PUBLISHED, way);

const merged = (commit: string): SeenPullRequest["state"] => ({ variant: "merged", commit });
const CLOSED: SeenPullRequest["state"] = { variant: "closed" };

const OPEN_FACTS = (["yes", "conflict", "behind", "unknown"] as const).flatMap((mergeable) =>
  (["passed", "failed", "running", "unknown"] as const).flatMap((checks) =>
    (["enough", "missing", "changes_requested", "unknown"] as const).map((review) => ({ mergeable, checks, review })),
  ),
);

describe("each step", () => {
  test("a merge of the published commit is accepted", () => {
    assert.deepEqual(step({ state: merged(PUBLISHED) }), { step: "accept" });
  });

  test("a closed pull request, another merged commit and a push by somebody else stop with their reason", () => {
    assert.deepEqual(step({ state: CLOSED }), { step: "stop", reason: "pr_closed" });
    assert.deepEqual(step({ state: merged(OTHER) }), { step: "stop", reason: "pr_merged_other_commit" });
    assert.deepEqual(step({ head: OTHER }), { step: "stop", reason: "pr_pushed_by_other" });
  });

  test("a conflict or a branch that has to be brought up to date is joined", () => {
    assert.deepEqual(step({ mergeable: "conflict" }), { step: "join" });
    assert.deepEqual(step({ mergeable: "behind" }), { step: "join" });
  });

  test("a failed required check returns the work", () => {
    assert.deepEqual(step({ checks: "failed" }), { step: "return" });
  });

  test("the factory merges directly or through the queue", () => {
    assert.deepEqual(step({}, "direct"), { step: "merge" });
    assert.deepEqual(step({}, "queue"), { step: "merge" });
  });

  test("a wait says what it waits for", () => {
    assert.deepEqual(step({ checks: "running" }), { step: "wait", for: "checks" });
    assert.deepEqual(step({ review: "missing" }), { step: "wait", for: "review" });
    assert.deepEqual(step({ review: "changes_requested" }), { step: "wait", for: "changes" });
    for (const unknown of [{ mergeable: "unknown" }, { checks: "unknown" }, { review: "unknown" }] as const)
      assert.deepEqual(step(unknown), { step: "wait", for: "host" });
    assert.deepEqual(step({}, "external"), { step: "wait", for: "outside" });
  });
});

describe("when several apply", () => {
  test("a merge of the published commit counts before anything else that was seen", () => {
    for (const facts of OPEN_FACTS)
      assert.deepEqual(step({ ...facts, state: merged(PUBLISHED), head: OTHER }), { step: "accept" });
  });

  test("a stop counts before all that the open facts say", () => {
    for (const facts of OPEN_FACTS) {
      assert.deepEqual(step({ ...facts, state: CLOSED, head: OTHER }), { step: "stop", reason: "pr_closed" });
      assert.deepEqual(step({ ...facts, state: merged(OTHER), head: OTHER }), {
        step: "stop",
        reason: "pr_merged_other_commit",
      });
      assert.deepEqual(step({ ...facts, head: OTHER }), { step: "stop", reason: "pr_pushed_by_other" });
    }
  });

  test("a join counts before a return, and a return before a merge or a wait", () => {
    for (const way of WAYS)
      for (const facts of OPEN_FACTS) {
        const next = step(facts, way).step;
        if (facts.mergeable === "conflict" || facts.mergeable === "behind") assert.equal(next, "join");
        else if (facts.checks === "failed") assert.equal(next, "return");
        else assert.ok(next === "merge" || next === "wait");
      }
  });

  test("a wait names the checks first, then the review, then the host, then the one outside", () => {
    const all = { checks: "running", review: "missing", mergeable: "unknown" } as const;
    assert.deepEqual(step(all, "external"), { step: "wait", for: "checks" });
    assert.deepEqual(step({ ...all, checks: "passed" }, "external"), { step: "wait", for: "review" });
    assert.deepEqual(step({ ...all, checks: "passed", review: "enough" }, "external"), { step: "wait", for: "host" });
  });
});

test("an unknown fact never leads to a merge", () => {
  for (const way of WAYS)
    for (const facts of OPEN_FACTS.filter((f) => Object.values(f).includes("unknown")))
      assert.notEqual(step(facts, way).step, "merge");
});

test("a project where somebody outside merges never gets a merge", () => {
  for (const facts of OPEN_FACTS) assert.notEqual(step(facts, "external").step, "merge");
});

test("every reason of a stop has words for the owner", () => {
  assert.deepEqual(STOP_REASONS, ["pr_closed", "pr_merged_other_commit", "pr_pushed_by_other"]);
  assert.deepEqual(
    STOP_REASONS.filter((code) => reasonText(code) === code),
    [],
  );
});
