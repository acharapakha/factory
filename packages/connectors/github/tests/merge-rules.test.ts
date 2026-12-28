import assert from "node:assert/strict";
import { test } from "node:test";
import { createFactsHost, json, okValue } from "./facts-host.ts";

const branch = "/repos/acme/widget/branches/main";
const bare = json({ name: "main", protected: false });
const protectedBranch = json({ name: "main", protected: true });
const queue = { type: "merge_queue" };
const reviews = (count: number, owners: boolean, resolve: boolean) => ({
  type: "pull_request",
  parameters: {
    required_approving_review_count: count,
    require_code_owner_review: owners,
    required_review_thread_resolution: resolve,
  },
});
const denied = { status: "unknown", reason: "missing_permission" };
const invalid = { status: "unknown", reason: "upstream_error" };

async function read(rules: Response, summary = bare, protection = json({}, 404), live = json({}, 403)) {
  const { host, repo } = createFactsHost({
    "/graphql": live,
    "/repos/acme/widget/rules/branches/main?per_page=100": rules,
    [branch]: summary,
    [`${branch}/protection`]: protection,
  });
  return okValue(await host.mergeRule(repo, "main"));
}

// Why: a queue can be the only restriction on the merge.
test("a queue does not imply reviews or checks", async () => {
  assert.deepEqual(await read(json([queue])), {
    requiresChecks: false,
    requiresUpToDate: false,
    requiresMergeQueue: true,
    requiredApprovals: 0,
    requiresCodeOwnerReview: false,
    requiresConversationResolution: false,
  });
});

// Why: even a single rule can require more than one person and a code owner.
test("a pull request rule gives the count and both review conditions", async () => {
  assert.partialDeepStrictEqual(await read(json([reviews(2, true, true)])), {
    requiresMergeQueue: false,
    requiredApprovals: 2,
    requiresCodeOwnerReview: true,
    requiresConversationResolution: true,
  });
});

// Why: each condition can come from a different rule, regardless of their order.
test("the stricter requirement wins for each field", async () => {
  const rules = [reviews(3, false, true), reviews(1, true, false)];
  for (const order of [rules, rules.toReversed()]) {
    assert.partialDeepStrictEqual(await read(json(order)), {
      requiredApprovals: 3,
      requiresCodeOwnerReview: true,
      requiresConversationResolution: true,
    });
  }
});

// Why: the ordinary branch reply leaves out classic review requirements.
test("classic protection can raise the count and require resolution", async () => {
  const protection = json({
    required_pull_request_reviews: { required_approving_review_count: 3, require_code_owner_reviews: false },
    required_conversation_resolution: { enabled: true },
  });
  assert.partialDeepStrictEqual(await read(json([reviews(1, true, false)]), protectedBranch, protection), {
    requiredApprovals: 3,
    requiresCodeOwnerReview: true,
    requiresConversationResolution: true,
  });
});

// Why: GitHub calls a branch protected when only a ruleset covers it, and then has no classic details to show.
test("a ruleset alone leaves nothing unknown", async () => {
  const summary = json({
    name: "main",
    protected: true,
    protection: { enabled: false, required_status_checks: { enforcement_level: "off", contexts: [], checks: [] } },
  });
  assert.deepEqual(await read(json([reviews(1, false, true)]), summary), {
    requiresChecks: false,
    requiresUpToDate: false,
    requiresMergeQueue: false,
    requiredApprovals: 1,
    requiresCodeOwnerReview: false,
    requiresConversationResolution: true,
  });
});

// Why: GitHub leaves out of a classic protection what it doesn't ask for.
test("a classic protection without reviews asks for none", async () => {
  assert.partialDeepStrictEqual(await read(json([]), protectedBranch, json({ enforce_admins: { enabled: true } })), {
    requiredApprovals: 0,
    requiresCodeOwnerReview: false,
    requiresConversationResolution: false,
  });
});

// Why: hidden reviews might raise the count but cannot undo a known requirement.
test("a protected branch with hidden details keeps only conclusive requirements", async () => {
  const rules = json([queue, reviews(2, true, false)]);
  assert.partialDeepStrictEqual(await read(rules, protectedBranch, json({}, 403)), {
    requiresMergeQueue: true,
    requiredApprovals: denied,
    requiresCodeOwnerReview: true,
    requiresConversationResolution: denied,
  });
});

// Why: classic protection cannot ask for more than six approvals.
test("a hidden classic protection cannot raise the maximum count", async () => {
  assert.partialDeepStrictEqual(await read(json([reviews(6, false, true)]), protectedBranch), {
    requiredApprovals: 6,
    requiresCodeOwnerReview: { status: "unknown", reason: "unverified_404" },
    requiresConversationResolution: true,
  });
});

// Why: the branch alone cannot rule out a queue or stricter review rules.
test("unreadable rules leave each unproven requirement unknown", async () => {
  assert.partialDeepStrictEqual(await read(json({}, 403)), {
    requiresMergeQueue: denied,
    requiredApprovals: denied,
    requiresCodeOwnerReview: denied,
    requiresConversationResolution: denied,
  });
});

// Why: a rule that asks for a queue counts, whatever a classic protection says.
test("a queue remains known when the branch cannot be read", async () => {
  assert.partialDeepStrictEqual(await read(json([queue]), json({}, 502)), {
    requiresMergeQueue: true,
    requiredApprovals: invalid,
    requiresCodeOwnerReview: invalid,
    requiresConversationResolution: invalid,
  });
});

// Why: a classic protection can require a queue too, and no REST answer shows it.
test("a queue of a classic protection is found, and never guessed away", async () => {
  const live = (mergeQueue: unknown, more = {}) => json({ data: { repository: { mergeQueue } }, ...more });
  for (const [answer, requiresMergeQueue] of [
    [live({ id: "queue" }), true],
    [live(null), false],
    [live(null, { errors: [{ type: "FORBIDDEN" }] }), invalid],
    [live(undefined), invalid],
    [json({ data: { repository: null } }), invalid],
    [json({}, 403), denied],
  ] as const)
    assert.partialDeepStrictEqual(await read(json([]), protectedBranch, json({}), answer), { requiresMergeQueue });
});

// Why: malformed fields prove neither zero approvals nor permission to leave threads open.
test("bad review fields leave the other fields intact", async () => {
  const rule = {
    type: "pull_request",
    parameters: { required_approving_review_count: -1, require_code_owner_review: false },
  };
  assert.partialDeepStrictEqual(await read(json([rule])), {
    requiresMergeQueue: false,
    requiredApprovals: invalid,
    requiresCodeOwnerReview: false,
    requiresConversationResolution: invalid,
  });
});

// Why: a named team can be the only required reviewer. A count of zero then hides that somebody still has to approve.
test("the required review of a team is never reported as no review", async () => {
  const { type, parameters } = reviews(0, false, false);
  const rule = (required_reviewers: unknown) => ({ type, parameters: { ...parameters, required_reviewers } });
  const team = { file_patterns: ["*"], reviewer: { id: 1, type: "Team" } };
  for (const [teams, requiredApprovals] of [
    [[{ ...team, minimum_approvals: 1 }], { status: "unknown", reason: "team_review_required" }],
    [[team], { status: "unknown", reason: "team_review_required" }],
    [{}, { status: "unknown", reason: "team_review_required" }],
    [[{ ...team, minimum_approvals: 0 }], 0],
    [[], 0],
  ] as const)
    assert.partialDeepStrictEqual(await read(json([rule(teams)])), { requiredApprovals });
  const both = [rule([{ ...team, minimum_approvals: 1 }]), reviews(2, false, false)];
  assert.partialDeepStrictEqual(await read(json(both)), { requiredApprovals: 2 });
});

// Why: a rule without a type could be a queue or another review rule.
test("an unidentified rule cannot prove the absence of a requirement", async () => {
  assert.partialDeepStrictEqual(await read(json([{}, reviews(1, false, true)])), {
    requiresMergeQueue: denied,
    requiredApprovals: invalid,
    requiresCodeOwnerReview: invalid,
    requiresConversationResolution: true,
  });
});

// Why: a missing protection flag gives no evidence that classic reviews are off.
test("an incomplete branch summary cannot rule out classic requirements", async () => {
  assert.partialDeepStrictEqual(await read(json([]), json({ name: "main" })), {
    requiresMergeQueue: denied,
    requiredApprovals: invalid,
    requiresCodeOwnerReview: invalid,
    requiresConversationResolution: invalid,
  });
});

// Why: even when rules are hidden a classic code owner requirement still binds.
test("classic protection proves code owner review independently of the count", async () => {
  const protection = json({
    required_pull_request_reviews: { required_approving_review_count: 2, require_code_owner_reviews: true },
    required_conversation_resolution: { enabled: false },
  });
  assert.partialDeepStrictEqual(await read(json({}, 403), protectedBranch, protection), {
    requiresMergeQueue: denied,
    requiredApprovals: denied,
    requiresCodeOwnerReview: true,
    requiresConversationResolution: denied,
  });
});

// Why: an incomplete protection answer cannot establish that checks may run on an old base.
test("missing classic strictness stays unknown alongside readable reviews", async () => {
  const summary = json({ name: "main", protected: true, protection: { required_status_checks: { contexts: ["ci"] } } });
  const { host, repo } = createFactsHost({
    "/repos/acme/widget/rules/branches/main?per_page=100": json([]),
    [branch]: summary,
    [`${branch}/protection`]: json({
      required_pull_request_reviews: null,
      required_conversation_resolution: { enabled: false },
    }),
    [`${branch}/protection/required_status_checks`]: json({}),
  });
  assert.partialDeepStrictEqual(okValue(await host.mergeRule(repo, "main")), {
    requiresChecks: true,
    requiresUpToDate: null,
    requiredApprovals: 0,
    requiresCodeOwnerReview: false,
    requiresConversationResolution: false,
  });
});

// Why: a missing strictness flag cannot show that the base may be out of date.
test("a check rule with missing strictness still requires checks", async () => {
  const parameters = { required_status_checks: [{ context: "ci" }] };
  assert.partialDeepStrictEqual(await read(json([{ type: "required_status_checks", parameters }])), {
    requiresChecks: true,
    requiresUpToDate: null,
  });
});

// Why: a count outside the classic range is not evidence for a stricter policy.
test("an impossible classic count leaves approvals unknown", async () => {
  const protection = json({ required_pull_request_reviews: { required_approving_review_count: 7 } });
  assert.partialDeepStrictEqual(await read(json([]), protectedBranch, protection), { requiredApprovals: invalid });
});
