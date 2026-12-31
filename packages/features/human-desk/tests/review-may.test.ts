import { describe, expect, it } from "bun:test";
import type { ApprovalAnswerRequest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import type { Reads } from "@acharapakha/factory-platform-db";
import { approvalActivities } from "../src/activities/index.ts";
import { programApprovalHolds, reviewApprovalHolds, reviewMay } from "../src/api/index.ts";

const writer = { runId: "writer", review: false, provider: "first" };
const reviewer = { runId: "reader", review: true, provider: "second" };
const headRevision = "a".repeat(40);
const diffDigest = digest("change");

function given({
  answer = "approve",
  phase = "completed",
  traversalId = "visit",
  head = headRevision,
  diff = diffDigest,
  stage = true,
  evidence = stage,
  attempts = [writer, reviewer],
  other,
  rules = [],
  marked = true,
  ownerInput = [],
  returns = [],
  ownerReturn = false,
  questions = [],
  sensitive = false,
  revoked = false,
  files = [],
  projectPaths = [],
  paths = [],
  action = "merge",
  available = ["first", "second"],
  distinct = false,
}: {
  answer?: string | null;
  phase?: string;
  traversalId?: string;
  head?: string;
  diff?: string;
  stage?: boolean;
  evidence?: boolean;
  marked?: boolean;
  rules?: string[];
  sensitive?: boolean;
  revoked?: boolean;
  files?: string[];
  projectPaths?: string[];
  paths?: string[];
  action?: string;
  available?: string[];
  distinct?: boolean;
  attempts?: { runId: string; review: boolean; provider: string }[];
  ownerInput?: object[];
  returns?: object[];
  ownerReturn?: Awaited<ReturnType<Reads["ownerReturn"]>>;
  other?: { runId: string; answer: object };
  questions?: string[];
} = {}) {
  const review = answer && { answer, headRevision: head, diffDigest: diff };
  const mark = { hits: rules.map((rule) => ({ rule, reason: "Look here.", subjects: ["a"], subjectCount: 1 })) };
  const read = {
    item: async () => ({
      route: [...(stage ? [{ stageId: "review", traversalId: "visit" }] : []), { stageId: "ship" }],
    }),
    review: async (_: string, evenRevoked = false) =>
      revoked && !evenRevoked ? null : { runId: reviewer.runId, phase, traversalId, answer: review, other },
    changeSummary: async () => ({ files: files.map((path) => ({ path })), truncated: false }),
    itemAttemptUsage: async () => attempts,
    stageRuntime: async (_: string, traversal: string) =>
      traversal === "visit" ? { runtimeManifestRef: "runtime", settingsSnapshotRef: "settings" } : null,
    runtimeRelease: async () => ({ manifest: { profiles: available.map((provider) => ({ provider })) } }),
    settingsSnapshotByRef: async () => ({
      values: {
        "project.bindings.{role}": { validator: { ...(distinct && { distinct_provider_from: "lead" }) } },
      },
    }),
    shipRecords: async () => (marked ? [{ mark, facts: { ownerInput: [], projectPaths } }] : []),
    ownerInput: async () => ownerInput,
    openQuestions: async () => questions,
    returns: async () => returns,
    ownerReturn: async () => ownerReturn,
  } as unknown as Reads;
  const stored = {
    waiter: { kind: "item", itemId: "item" },
    state: { scope: { kind: "gate", approvalId: "gate", steps: [{ action, artifactRevision: headRevision }] } },
    bundle: {
      labels: { sensitive },
      items: [
        { variant: "diff", digest: diffDigest, ref: { kind: "diff" } },
        { ref: { kind: "critical_mark" }, digest: digest(mark) },
        ...(evidence
          ? [
              {
                ref: { kind: "agent_review", id: reviewer.runId, provenanceRef: "visit" },
                digest: digest(JSON.parse(JSON.stringify(other ? [review, other] : review))),
              },
            ]
          : []),
      ],
    },
  } as unknown as Parameters<typeof reviewApprovalHolds>[1];
  return [read, stored, paths] as const;
}
type Case = Parameters<typeof given>[0];
function judge({ holds, ...change }: Case & { holds?: boolean } = {}) {
  const [read, stored, paths] = given(change);
  return holds ? reviewApprovalHolds(read, stored, paths) : reviewMay(paths)(read, stored);
}
const programHolds = (change: Case) => programApprovalHolds(...given(change));

describe("review may", () => {
  // Missing evidence can itself be a check. Acknowledging a check cannot supply the review.
  it("only a completed yes on this pass and this exact change can answer", async () => {
    for (const change of [
      { answer: "ask_owner", rules: ["review_objection"] },
      { answer: null },
      { phase: "failed" },
      { head: "b".repeat(40) },
      { diff: digest("old") },
      { traversalId: "earlier" },
      { stage: false },
      { evidence: false, rules: ["missing_review"] },
    ])
      expect(await judge(change), JSON.stringify(change)).toBe(null);
  });

  // Scheduling can allow the same provider. Every helper and earlier pass matters, even with no token counts.
  it("the reviewer has one known provider distinct from every writer's", async () => {
    for (const attempts of [
      [],
      [writer],
      [reviewer],
      [writer, { ...reviewer, provider: writer.provider }],
      [writer, reviewer, { ...reviewer, provider: "third" }],
      [writer, reviewer, { ...writer, runId: "helper", provider: reviewer.provider }],
      [writer, reviewer, { ...writer, runId: "earlier-writer", provider: reviewer.provider }],
      [writer, { ...reviewer, review: false }],
    ])
      expect(await judge({ attempts }), JSON.stringify(attempts)).toBe(null);
  });

  it("a fresh review by the sole provider can approve and still counts at dispatch", async () => {
    const attempts = [writer, { ...writer, runId: "helper" }, { ...reviewer, provider: writer.provider }];
    const available = [writer.provider, writer.provider];
    expect(await judge({ attempts, available })).toStrictEqual({
      reviewRunId: reviewer.runId,
      rules: [],
      sameProvider: true,
    });
    expect(await judge({ attempts, available, holds: true })).toBe(true);
    expect(await judge({ attempts, available, distinct: true })).toBe(null);
    expect(await judge({ attempts, available: [] })).toBe(null);
    expect(await judge({ attempts, available, answer: "ask_owner" })).toBe(null);
    expect(await judge({ attempts: [...attempts, { ...writer, runId: reviewer.runId }], available })).toBe(null);
  });

  it("polling a pending approval records the sole provider's review", async () => {
    const attempts = [writer, { ...reviewer, provider: writer.provider }];
    // The owner had sent it back, and the review was given their words.
    const back = { returns: [{ kind: "sent_back" }], ownerReturn: "read" } as const;
    const [read, stored] = given({ attempts, available: [writer.provider], ...back, returns: [...back.returns] });
    const input = { projectId: "project", itemId: "item", approvalId: "gate" } as ApprovalAnswerRequest;
    const scopeDigest = digest("scope");
    const scope = { ...stored.state.scope, scopeDigest };
    let current = { ...stored, state: { ...stored.state, tag: "pending", scope } } as typeof stored;
    const actor = { kind: "service", instanceId: "local", actorId: "worker" } as const;
    const [, activity] = approvalActivities({
      context: async () => ({ projectId: input.projectId }),
      actor,
      servingBuild: "test",
      clock: { now: () => 1 as Instant },
      reviewApproval: { criticalPaths: [] },
      store: {
        readTogether: async (_, use) => use({ ...read, approval: async () => current, sentBack: async () => [] }),
        recordApproval: async (_, request, __, write) => {
          expect(request.operation).toBe("approval.review");
          const result = await write({
            area: {
              approveByReview: async (_: unknown, mayApprove: ReturnType<typeof reviewMay>) => {
                const answer = await mayApprove(read, current);
                expect(answer?.sameProvider).toBe(true);
                return { answer, approver: { ...actor, via: "agent-review" }, stored: current };
              },
            },
            labelCursor: async () => 0,
          } as unknown as Parameters<typeof write>[0]);
          expect(JSON.stringify(result.entries)).toContain("The writer and reviewer used the same provider");
          current = { ...current, state: { ...current.state, tag: "approved" } } as typeof stored;
          return result.result;
        },
      },
    });
    expect(await activity.run(input)).toMatchObject({ variant: "resolved", resolved: { state: "approved" } });
  });

  // Two reviewers of a big change may come from the same provider, but neither from a writer's.
  it("each of two reviewers is independent of the writer", async () => {
    const other = { runId: "other", answer: { answer: "approve" } };
    const second = { ...reviewer, runId: other.runId };
    expect(await judge({ other, attempts: [writer, reviewer, second] })).toBeTruthy();
    for (const attempts of [
      [writer, reviewer],
      [writer, reviewer, { ...second, provider: writer.provider }],
    ])
      expect(await judge({ other, attempts }), JSON.stringify(attempts)).toBe(null);
  });

  // The mark can be older than a return, question or remark.
  it("unknown marks and the owner's decisions stay pending", async () => {
    for (const rule of ["private_text", "taken_back", "sent_back", "open_question", "unknown"])
      expect(await judge({ rules: ["mode_guard", rule] }), rule).toBe(null);
    for (const change of [
      { marked: false },
      { sensitive: true },
      { ownerInput: [{ kind: "remark" }] },
      { returns: [{ kind: "sent_back" }] },
      { questions: ["open"] },
    ])
      expect(await judge(change), JSON.stringify(change)).toBe(null);
  });

  // Why: a remark that was followed must not hold every later version. One that nobody checked, or a wish to look, must.
  it("a change sent back with a remark goes on by itself only after a review's yes to that remark", async () => {
    const returns = [{ kind: "sent_back" }];
    for (const holds of [false, true]) {
      expect(await judge({ returns, ownerReturn: "read", holds })).toBeTruthy();
      for (const change of [
        { ownerReturn: "unread" },
        { ownerReturn: "look" },
        { ownerReturn: "read", answer: "ask_owner", rules: ["review_objection"] },
        { ownerReturn: "read", evidence: false, rules: ["missing_review"] },
      ] as const)
        expect(!(await judge({ ...change, rules: [...(change.rules ?? [])], returns, holds }))).toBe(true);
    }
    expect(await programHolds({ returns, ownerReturn: "read" })).toBe(true);
    expect(await programHolds({ returns, ownerReturn: "look" })).toBe(false);
  });

  // The machine requires each distinct check once, including a change to the approval rules themselves.
  it("a matching independent review answers ordinary changes and check rules", async () => {
    for (const rules of [[], ["mode_guard", "stored_data"]])
      expect(await judge({ rules })).toStrictEqual({ reviewRunId: reviewer.runId, rules });
  });

  // After a failed check the same two providers often write and review again. The earlier review wrote nothing.
  it("a reviewer that read an earlier pass can approve the corrected change", async () => {
    const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
    const rules = ["changed_after_red_check"];
    const returns = [{ kind: "automatic_return" }];
    expect(await judge({ attempts, rules, returns })).toStrictEqual({ reviewRunId: reviewer.runId, rules });
  });

  // The owner can name a path while the card is open. The worker would refuse such an approval at the merge.
  it("a path that became critical after the mark was made waits for the owner", async () => {
    const change = { files: ["infra/main.tf"], paths: ["infra/**"] };
    const known = { ...change, projectPaths: ["infra/main.tf"], rules: ["project_path"] };
    for (const holds of [false, true]) {
      expect(!(await judge({ ...change, holds }))).toBeTruthy();
      expect(await judge({ ...known, holds })).toBeTruthy();
    }
  });

  // A withdrawn runtime says nothing about a change that its review approved before.
  it("a review counts at the merge although its runtime was withdrawn, but can't approve any more", async () => {
    expect(await judge({ revoked: true })).toBe(null);
    expect(await judge({ revoked: true, holds: true })).toBe(true);
    expect(await judge({ revoked: true, holds: true, answer: "return" })).toBe(false);
  });

  // The reviewer read the corrected change again, so its answer says whether the mistake is gone.
  it("only a fresh yes to the corrected change answers after a review sent it back", async () => {
    const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
    const returns = [{ kind: "review_return" }];
    expect(await judge({ attempts, returns })).toStrictEqual({ reviewRunId: reviewer.runId, rules: [] });
    expect(await judge({ attempts, returns, holds: true })).toBe(true);
    expect(await programHolds({ returns })).toBe(true);
    for (const change of [
      { answer: "ask_owner", rules: ["review_objection"] },
      { head: "b".repeat(40), rules: ["review_objection"] },
      { diff: digest("old"), rules: ["review_objection"] },
      { evidence: false, rules: ["missing_review"] },
      { stage: false },
    ]) {
      expect(await programHolds({ ...change, returns }), JSON.stringify(change)).toBe(false);
      expect(await judge({ ...change, attempts, returns }), JSON.stringify(change)).toBe(null);
    }
  });

  it("a review return hides neither the owner's return nor a failed check beside it", async () => {
    for (const other of ["sent_back", "automatic_return"])
      for (const returns of [
        [{ kind: other }, { kind: "review_return" }],
        [{ kind: "review_return" }, { kind: other }],
      ]) {
        expect(await judge({ returns }), JSON.stringify(returns)).toBe(null);
        expect(await programHolds({ returns }), JSON.stringify(returns)).toBe(false);
      }
  });

  it("a fresh yes answers a mixed history in any order, and nothing replaces it", async () => {
    const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
    const back = { kind: "review_return" };
    for (const { other, rules } of [
      { other: { kind: "sent_back", program: "helper" }, rules: [] },
      { other: { kind: "automatic_return" }, rules: ["changed_after_red_check"] },
    ])
      for (const returns of [
        [other, back],
        [back, other],
      ]) {
        const now = { attempts, returns, rules };
        expect(await judge(now), JSON.stringify(returns)).toStrictEqual({ reviewRunId: reviewer.runId, rules });
        expect(await programHolds(now)).toBe(true);
        for (const change of [
          { answer: "ask_owner", rules: [...rules, "review_objection"] },
          { evidence: false, rules: [...rules, "missing_review"] },
        ]) {
          expect(await judge({ ...now, ...change }), JSON.stringify(change)).toBe(null);
          expect(await programHolds({ ...now, ...change }), JSON.stringify(change)).toBe(false);
        }
      }
  });

  // Why: a change can be published before its merge is asked about. A yes to that must not count as one to the merge.
  it("neither a review nor a program answers for a plan that merges nothing", async () => {
    for (const action of ["git_push", "open_pr", "update_pr"]) {
      expect(await judge({ action }), action).toBe(null);
      expect(await judge({ action, holds: true }), action).toBe(false);
      expect(await programHolds({ action }), action).toBe(false);
    }
  });
});
