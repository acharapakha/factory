import assert from "node:assert/strict";
import { test } from "node:test";
import { type QueueApproval, type QueueObservation, queueProof } from "../src/activities/index.ts";
import { base, head, merged } from "./fixture.ts";

const first = "4".repeat(40);
const second = "5".repeat(40);
const other = "6".repeat(40);
const tree = "7".repeat(40);
const approved = {
  headRevision: head,
  baseRevision: base,
  baseBranch: "main",
  prNumber: 3,
  mergeMethod: "merge",
  requiredChecks: ["build", "test"],
} as const;
const queue = {
  state: "merged",
  prNumber: 3,
  headRevision: head,
  baseBranch: "main",
  mergedRevision: merged,
  groupRevision: merged,
} as const;
const landed = { revision: merged, tree, parents: [second, head] };
const build = { name: "build", passed: true };
const suite = { name: "test", passed: true };
const checks = { event: "merge_group", headSha: merged, entries: [build, suite] } as const;
const earlier = {
  revision: first,
  parents: [base],
  mergedPr: { prNumber: 1, mergedRevision: first, baseBranch: "main" },
};
const later = {
  revision: second,
  parents: [first, other],
  mergedPr: { prNumber: 2, mergedRevision: second, baseBranch: "main" },
};
const observed = { queue, landed, checks, joinTree: tree, history: [later, earlier] };

// Why: the actual base includes both earlier PRs and becomes the parent for the next acceptance.
test("a merge behind two earlier changes proves its first parent", () => {
  assert.deepEqual(queueProof(approved, observed), { variant: "proved", mergedRevision: merged, firstParent: second });
});

// Why: a squash loses the head parent but preserves the automatic join's tree.
test("a squash behind two earlier changes proves its only parent", () => {
  const squash = { ...approved, mergeMethod: "squash" } as const;
  const result = queueProof(squash, { ...observed, landed: { ...landed, parents: [second] } });
  assert.deepEqual(result, { variant: "proved", mergedRevision: merged, firstParent: second });
});

// Why: the first change in the queue has no intervening merges to explain.
test("the approved base itself needs an empty history", () => {
  const result = queueProof(approved, { ...observed, landed: { ...landed, parents: [base, head] }, history: [] });
  assert.deepEqual(result, { variant: "proved", mergedRevision: merged, firstParent: base });
});

// Why: a repository can have jobs that may fail, and the queue merges all the same.
test("a failed job that nobody requires stops nothing", () => {
  const entries = [build, suite, { name: "optional", passed: false }];
  assert.equal(queueProof(approved, { ...observed, checks: { ...checks, entries } }).variant, "proved");
});

function refuses(
  name: string,
  reason: string,
  field: string,
  change: Partial<QueueObservation>,
  approval: Partial<QueueApproval> = {},
) {
  test(name, () => {
    assert.deepEqual(queueProof({ ...approved, ...approval }, { ...observed, ...change }), {
      variant: "refused",
      reason,
      field,
    });
  });
}

// Why: admission can be followed by removal without any merge.
refuses("admission alone", "merge_unproved", "queue", { queue: { state: "admitted" } });
// Why: leaving the queue says nothing about where the head landed.
refuses("removal", "merge_unproved", "queue", { queue: { state: "removed" } });
// Why: even a matching commit cannot replace the host's account of the merge.
refuses("unread queue", "merge_unproved", "queue", { queue: null });

// Why: another PR can point to the same head.
refuses("another PR", "approval_unproved", "prNumber", { queue: { ...queue, prNumber: 4 } });
// Why: a later push needs its own approval.
refuses("another head", "approval_unproved", "headRevision", { queue: { ...queue, headRevision: other } });
// Why: a retargeted PR can have the same head and number.
refuses("another branch", "approval_unproved", "baseBranch", { queue: { ...queue, baseBranch: "next" } });
// Why: matching malformed IDs cannot identify an approved change.
refuses(
  "invalid head",
  "approval_unproved",
  "headRevision",
  { queue: { ...queue, headRevision: "bad" } },
  { headRevision: "bad" },
);

// Why: the host's receipt must name the commit being inspected.
refuses("another merge commit", "group_unproved", "mergedRevision", { queue: { ...queue, mergedRevision: other } });
// Why: the tested group can be rebuilt after a change ahead drops out.
refuses("another tested group", "group_unproved", "groupRevision", { queue: { ...queue, groupRevision: other } });
// Why: a missing group cannot be inferred from green checks.
refuses("unknown group", "group_unproved", "groupRevision", { queue: { ...queue, groupRevision: null } });
// Why: matching host fields alone cannot establish what landed.
refuses("unread commit", "group_unproved", "landed", { landed: null });

// Why: the second parent is the approved change in a merge.
refuses("another second parent", "parents_unproved", "parents", { landed: { ...landed, parents: [second, other] } });
// Why: a merge must retain the head as a parent.
refuses("missing second parent", "parents_unproved", "parents", { landed: { ...landed, parents: [second] } });
// Why: an extra parent brings in an unapproved change.
refuses("third parent", "parents_unproved", "parents", { landed: { ...landed, parents: [second, head, other] } });
// Why: the owner chose the method even if the resulting tree is identical.
refuses("two parents for squash", "parents_unproved", "parents", {}, { mergeMethod: "squash" });
// Why: the actual base cannot be guessed from the supplied history.
refuses("unread parents", "parents_unproved", "parents", { landed: { ...landed, parents: null } });

// Why: a manual edit during the merge can leave the parents intact.
refuses("changed tree", "join_unproved", "tree", { landed: { ...landed, tree: other } });
// Why: a conflict leaves no clean automatic tree for comparison.
refuses("no clean join", "join_unproved", "joinTree", { joinTree: null });
// Why: the computed join alone cannot tell what landed.
refuses("unknown landed tree", "join_unproved", "tree", { landed: { ...landed, tree: null } });

// Why: an empty requirement would pass without running anything.
refuses("no required checks", "checks_unproved", "requiredChecks", {}, { requiredChecks: [] });
// Why: an unavailable run cannot stand in for the required evidence.
refuses("unread checks", "checks_unproved", "checks", { checks: null });
// Why: the PR's run has a different trigger even if it reports the same commit.
refuses("PR checks", "checks_unproved", "event", { checks: { ...checks, event: "pull_request" } });
// Why: a green run on the original head did not test the join.
refuses("green on another commit", "checks_unproved", "headSha", { checks: { ...checks, headSha: head } });
// Why: all required names must be accounted for.
refuses("missing check", "checks_unproved", "entries", { checks: { ...checks, entries: [build] } });
// Why: one passing job cannot cover a failed job.
refuses("failed check", "checks_unproved", "entries", {
  checks: { ...checks, entries: [build, { ...suite, passed: false }] },
});
// Why: an unread result is not a pass.
refuses("unknown result", "checks_unproved", "entries", {
  checks: { ...checks, entries: [build, { ...suite, passed: "unknown" }] },
});
// Why: a job without a name could be a failed one that is required.
refuses("unnamed check", "checks_unproved", "entries", {
  checks: { ...checks, entries: [build, suite, { name: null, passed: false }] },
});
// Why: a passing duplicate must not mask a failure with the same name.
refuses("conflicting results", "checks_unproved", "entries", {
  checks: { ...checks, entries: [build, suite, { ...suite, passed: false }] },
});

// Why: the proof starts at the actual parent, even if the supplied history looks complete.
refuses("unexplained parent move", "history_unproved", "history", { landed: { ...landed, parents: [other, head] } });
// Why: the history cannot skip the link between two merges.
refuses("gap", "history_unproved", "history", { history: [{ ...later, parents: [other, first] }, earlier] });
// Why: a prefix is insufficient until it reaches the pinned base.
refuses("short history", "history_unproved", "history", { history: [later] });
// Why: an unread history cannot explain intervening commits.
refuses("unknown history", "history_unproved", "history", { history: null });
// Why: revisiting a commit with different parents can fabricate a path to the base.
refuses("repeated commit", "history_unproved", "history", {
  history: [{ ...later, parents: [second], mergedPr: { ...later.mergedPr, prNumber: 4 } }, later, earlier],
});
// Why: a direct push has no merged PR to explain it.
refuses("direct push", "history_unproved", "mergedPr", { history: [later, { ...earlier, mergedPr: null }] });
// Why: a nearby merge cannot vouch for a different commit.
refuses("PR for another commit", "history_unproved", "mergedPr", {
  history: [{ ...later, mergedPr: { ...later.mergedPr, mergedRevision: other } }, earlier],
});
// Why: a merge into another branch does not explain an advance of this one.
refuses("PR for another branch", "history_unproved", "mergedPr", {
  history: [{ ...later, mergedPr: { ...later.mergedPr, baseBranch: "next" } }, earlier],
});
// Why: one PR can account for only one advance.
refuses("repeated PR", "history_unproved", "mergedPr", {
  history: [{ ...later, mergedPr: { ...later.mergedPr, prNumber: 1 } }, earlier],
});
// Why: the approved PR cannot have already landed earlier in its own queue.
refuses("approved PR in history", "history_unproved", "mergedPr", {
  history: [{ ...later, mergedPr: { ...later.mergedPr, prNumber: 3 } }, earlier],
});
// Why: even parents off the first-parent path must be valid Git IDs.
refuses("invalid side parent", "history_unproved", "history", {
  history: [{ ...later, parents: [first, "g".repeat(40)] }, earlier],
});
// Why: two individually valid object formats cannot describe one repository.
refuses("mixed ID lengths", "history_unproved", "history", {
  history: [{ ...later, parents: [first, "a".repeat(64)] }, earlier],
});
// Why: reaching the approved base ends the walk, even if the remaining links circle back to it.
refuses("history past the approved base", "history_unproved", "history", {
  history: [
    later,
    earlier,
    { revision: base, parents: [base], mergedPr: { ...earlier.mergedPr, prNumber: 4, mergedRevision: base } },
  ],
});
// Why: a commit cannot be its own base.
refuses("merge as its own parent", "parents_unproved", "parents", { landed: { ...landed, parents: [merged, head] } });
// Why: an unknown check list cannot be filled in from the jobs that happened to run.
refuses("unknown requirements", "checks_unproved", "requiredChecks", {}, { requiredChecks: null });

// Why: the port also admits repositories with 64-digit IDs.
test("a queue can prove a merge with SHA-256 IDs", () => {
  const headRevision = "a".repeat(64);
  const baseRevision = "b".repeat(64);
  const mergedRevision = "c".repeat(64);
  const joinTree = "d".repeat(64);
  const result = queueProof(
    { ...approved, headRevision, baseRevision },
    {
      queue: { ...queue, headRevision, mergedRevision, groupRevision: mergedRevision },
      landed: { revision: mergedRevision, parents: [baseRevision, headRevision], tree: joinTree },
      checks: { ...checks, headSha: mergedRevision },
      joinTree,
      history: [],
    },
  );
  assert.deepEqual(result, { variant: "proved", mergedRevision, firstParent: baseRevision });
});

// Why: the host must identify the PR, even if its number is known from the approval.
refuses("unknown PR", "approval_unproved", "prNumber", { queue: { ...queue, prNumber: null } });
// Why: neither parent can be the landed merge itself.
refuses(
  "merge as its own second parent",
  "parents_unproved",
  "parents",
  {
    queue: { ...queue, headRevision: merged },
    landed: { ...landed, parents: [second, merged] },
  },
  { headRevision: merged },
);
