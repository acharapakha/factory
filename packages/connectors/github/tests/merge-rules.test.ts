import { describe, expect, it } from "bun:test";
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

describe("merge rules", () => {
  // Why: a queue can be the only restriction on the merge.
  it("a queue does not imply reviews or checks", async () => {
    expect(await read(json([queue]))).toStrictEqual({
      requiresChecks: false,
      requiresUpToDate: false,
      requiresMergeQueue: true,
      requiredApprovals: 0,
      requiresCodeOwnerReview: false,
      requiresConversationResolution: false,
    });
  });

  // Why: even a single rule can require more than one person and a code owner.
  it("a pull request rule gives the count and both review conditions", async () => {
    expect(await read(json([reviews(2, true, true)]))).toMatchObject({
      requiresMergeQueue: false,
      requiredApprovals: 2,
      requiresCodeOwnerReview: true,
      requiresConversationResolution: true,
    });
  });

  // Why: each condition can come from a different rule, regardless of their order.
  it("the stricter requirement wins for each field", async () => {
    const rules = [reviews(3, false, true), reviews(1, true, false)];
    for (const order of [rules, rules.toReversed()]) {
      expect(await read(json(order))).toMatchObject({
        requiredApprovals: 3,
        requiresCodeOwnerReview: true,
        requiresConversationResolution: true,
      });
    }
  });

  // Why: the ordinary branch reply leaves out classic review requirements.
  it("classic protection can raise the count and require resolution", async () => {
    const protection = json({
      required_pull_request_reviews: { required_approving_review_count: 3, require_code_owner_reviews: false },
      required_conversation_resolution: { enabled: true },
    });
    expect(await read(json([reviews(1, true, false)]), protectedBranch, protection)).toMatchObject({
      requiredApprovals: 3,
      requiresCodeOwnerReview: true,
      requiresConversationResolution: true,
    });
  });

  // Why: GitHub calls a branch protected when only a ruleset covers it, and then has no classic details to show.
  it("a ruleset alone leaves nothing unknown", async () => {
    const summary = json({
      name: "main",
      protected: true,
      protection: { enabled: false, required_status_checks: { enforcement_level: "off", contexts: [], checks: [] } },
    });
    expect(await read(json([reviews(1, false, true)]), summary)).toStrictEqual({
      requiresChecks: false,
      requiresUpToDate: false,
      requiresMergeQueue: false,
      requiredApprovals: 1,
      requiresCodeOwnerReview: false,
      requiresConversationResolution: true,
    });
  });

  // Why: GitHub leaves out of a classic protection what it doesn't ask for.
  it("a classic protection without reviews asks for none", async () => {
    expect(await read(json([]), protectedBranch, json({ enforce_admins: { enabled: true } }))).toMatchObject({
      requiredApprovals: 0,
      requiresCodeOwnerReview: false,
      requiresConversationResolution: false,
    });
  });

  // Why: hidden reviews might raise the count but cannot undo a known requirement.
  it("a protected branch with hidden details keeps only conclusive requirements", async () => {
    const rules = json([queue, reviews(2, true, false)]);
    expect(await read(rules, protectedBranch, json({}, 403))).toMatchObject({
      requiresMergeQueue: true,
      requiredApprovals: denied,
      requiresCodeOwnerReview: true,
      requiresConversationResolution: denied,
    });
  });

  // Why: classic protection cannot ask for more than six approvals.
  it("a hidden classic protection cannot raise the maximum count", async () => {
    expect(await read(json([reviews(6, false, true)]), protectedBranch)).toMatchObject({
      requiredApprovals: 6,
      requiresCodeOwnerReview: { status: "unknown", reason: "unverified_404" },
      requiresConversationResolution: true,
    });
  });

  // Why: the branch alone cannot rule out a queue or stricter review rules.
  it("unreadable rules leave each unproven requirement unknown", async () => {
    expect(await read(json({}, 403))).toMatchObject({
      requiresMergeQueue: denied,
      requiredApprovals: denied,
      requiresCodeOwnerReview: denied,
      requiresConversationResolution: denied,
    });
  });

  // Why: a rule that asks for a queue counts, whatever a classic protection says.
  it("a queue remains known when the branch cannot be read", async () => {
    expect(await read(json([queue]), json({}, 502))).toMatchObject({
      requiresMergeQueue: true,
      requiredApprovals: invalid,
      requiresCodeOwnerReview: invalid,
      requiresConversationResolution: invalid,
    });
  });

  // Why: a classic protection can require a queue too, and no REST answer shows it.
  it("a queue of a classic protection is found, and never guessed away", async () => {
    const live = (mergeQueue: unknown, more = {}) => json({ data: { repository: { mergeQueue } }, ...more });
    for (const [answer, requiresMergeQueue] of [
      [live({ id: "queue" }), true],
      [live(null), false],
      [live(null, { errors: [{ type: "FORBIDDEN" }] }), invalid],
      [live(undefined), invalid],
      [json({ data: { repository: null } }), invalid],
      [json({}, 403), denied],
    ] as const)
      expect(await read(json([]), protectedBranch, json({}), answer)).toMatchObject({ requiresMergeQueue });
  });

  // Why: malformed fields prove neither zero approvals nor permission to leave threads open.
  it("bad review fields leave the other fields intact", async () => {
    const rule = {
      type: "pull_request",
      parameters: { required_approving_review_count: -1, require_code_owner_review: false },
    };
    expect(await read(json([rule]))).toMatchObject({
      requiresMergeQueue: false,
      requiredApprovals: invalid,
      requiresCodeOwnerReview: false,
      requiresConversationResolution: invalid,
    });
  });

  // Why: a named team can be the only required reviewer. A count of zero then hides that somebody still has to approve.
  it("the required review of a team is never reported as no review", async () => {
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
      expect(await read(json([rule(teams)]))).toMatchObject({ requiredApprovals });
    const both = [rule([{ ...team, minimum_approvals: 1 }]), reviews(2, false, false)];
    expect(await read(json(both))).toMatchObject({ requiredApprovals: 2 });
  });

  // Why: a rule without a type could be a queue or another review rule.
  it("an unidentified rule cannot prove the absence of a requirement", async () => {
    expect(await read(json([{}, reviews(1, false, true)]))).toMatchObject({
      requiresMergeQueue: denied,
      requiredApprovals: invalid,
      requiresCodeOwnerReview: invalid,
      requiresConversationResolution: true,
    });
  });

  // Why: a missing protection flag gives no evidence that classic reviews are off.
  it("an incomplete branch summary cannot rule out classic requirements", async () => {
    expect(await read(json([]), json({ name: "main" }))).toMatchObject({
      requiresMergeQueue: denied,
      requiredApprovals: invalid,
      requiresCodeOwnerReview: invalid,
      requiresConversationResolution: invalid,
    });
  });

  // Why: even when rules are hidden a classic code owner requirement still binds.
  it("classic protection proves code owner review independently of the count", async () => {
    const protection = json({
      required_pull_request_reviews: { required_approving_review_count: 2, require_code_owner_reviews: true },
      required_conversation_resolution: { enabled: false },
    });
    expect(await read(json({}, 403), protectedBranch, protection)).toMatchObject({
      requiresMergeQueue: denied,
      requiredApprovals: denied,
      requiresCodeOwnerReview: true,
      requiresConversationResolution: denied,
    });
  });

  // Why: an incomplete protection answer cannot establish that checks may run on an old base.
  it("missing classic strictness stays unknown alongside readable reviews", async () => {
    const summary = json({
      name: "main",
      protected: true,
      protection: { required_status_checks: { contexts: ["ci"] } },
    });
    const { host, repo } = createFactsHost({
      "/repos/acme/widget/rules/branches/main?per_page=100": json([]),
      [branch]: summary,
      [`${branch}/protection`]: json({
        required_pull_request_reviews: null,
        required_conversation_resolution: { enabled: false },
      }),
      [`${branch}/protection/required_status_checks`]: json({}),
    });
    expect(okValue(await host.mergeRule(repo, "main"))).toMatchObject({
      requiresChecks: true,
      requiresUpToDate: null,
      requiredApprovals: 0,
      requiresCodeOwnerReview: false,
      requiresConversationResolution: false,
    });
  });

  // Why: a missing strictness flag cannot show that the base may be out of date.
  it("a check rule with missing strictness still requires checks", async () => {
    const parameters = { required_status_checks: [{ context: "ci" }] };
    expect(await read(json([{ type: "required_status_checks", parameters }]))).toMatchObject({
      requiresChecks: true,
      requiresUpToDate: null,
    });
  });

  // Why: a count outside the classic range is not evidence for a stricter policy.
  it("an impossible classic count leaves approvals unknown", async () => {
    const protection = json({ required_pull_request_reviews: { required_approving_review_count: 7 } });
    expect(await read(json([]), protectedBranch, protection)).toMatchObject({ requiredApprovals: invalid });
  });
});
