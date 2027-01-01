import { afterEach, describe, expect, it, jest } from "bun:test";
import { once } from "node:events";
import {
  ActivityContractError,
  type ReviewAnswer,
  validateContract,
  validateId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import {
  approvalScopeDigest,
  digest,
  stepScopeDigest,
  verifyApprovalScopeDigest,
  verifyStepScopeDigest,
} from "@acharapakha/factory-contracts/digest";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import {
  type CiReturns,
  clashReason,
  lastJoin,
  type ShipSnapshot,
  shipActivities,
  takenBack,
} from "../src/activities/index.ts";
import { base, completed, fixture, head, merged, Store, stage } from "./fixture.ts";

function diagnose(prepare: CiReturns["prepare"]) {
  const request = { ...stage, approvalId: "approval", operationId: "operation", dispatchAttemptId: "attempt" };
  const gate = shipActivities(
    new Store(),
    { liveFacts: async () => expect.unreachable() },
    {
      prior: async () => null,
      prepare,
      decline: async (_, reason) => ({ variant: "ineligible", reason }),
    },
  );
  return gate["gate.returnCi.v1"](request);
}

function withLog(readLog: () => Promise<{ kind: "unavailable"; reason: "log_unavailable" }>) {
  const entry = {
    kind: "check_run",
    name: "test",
    status: "completed",
    conclusion: "failure",
    appId: 1,
    checkRunId: 2,
    suiteId: 3,
  } as const;
  return diagnose(async () => ({
    checks: { headSha: head, overall: "failed", entries: [entry] },
    readLog,
    record: async () => expect.unreachable(),
  }));
}

/** An approved operation whose pull request a person merged. The factory sent no merge. */
async function outside() {
  const done = await completed();
  const { merge, store } = done;
  if (!(merge.approval.tag === "consumed")) expect.unreachable();
  merge.approval = { ...merge.approval, tag: "approved" };
  Object.assign(merge, { state: "in_progress", completion: null, mergeTried: false });
  const value = { state: "merged" as const, headSha: head, baseRef: "main", mergeCommitSha: merged };
  store.pr = { ok: true, value };
  return { ...done, value };
}

describe("ship", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("without an evidence binding the gate cannot return a failed change", async () => {
    const returnCi = new Store().run["gate.returnCi.v1"];
    const request = { ...stage, approvalId: "approval", operationId: "operation", dispatchAttemptId: "attempt" };
    expect(await returnCi(request)).toStrictEqual({ variant: "ineligible", reason: "ci_evidence_unsupported" });
    const accepted = { ...request, acceptedRevisionRef: "merged" };
    await expect(returnCi(accepted)).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("the gate explains a failed suite with no jobs before fetching evidence", async () => {
    for (const conclusion of ["startup_failure", "timed_out", "cancelled"] as const) {
      const answer = await diagnose(async () => ({
        checks: { headSha: head, overall: "failed", entries: [], failedSuites: [{ id: 1, conclusion }] },
        readLog: async () => expect.unreachable(),
        record: async () => expect.unreachable(),
      }));
      expect(answer).toStrictEqual({ variant: "ineligible", reason: `ci_${conclusion}` });
    }
  });

  it("a network error or cancellation while reading a log records no refusal", async () => {
    for (const error of [new Error("connection lost"), new DOMException("cancelled", "AbortError")]) {
      await expect(
        withLog(async () => {
          throw error;
        }),
      ).rejects.toThrow(expect.toSatisfy((thrown) => thrown === error));
    }
  });

  // The connector also reports a failed download as an unavailable log.
  it("an unavailable log closes the request only on the last activity attempt", async () => {
    const read = () => withLog(async () => ({ kind: "unavailable", reason: "log_unavailable" }));
    const attempt = (attempt: number) =>
      new MockActivityEnvironment({ attempt, retryPolicy: { maximumAttempts: 2 } }, { logger: temporalLog });
    await expect(attempt(1).run(read)).rejects.toThrow(/log unavailable/i);
    expect(await attempt(2).run(read)).toStrictEqual({ variant: "ineligible", reason: "ci_log_unavailable" });
  });

  it("a passing base must belong to the exact job and execution being recorded", async () => {
    const failed = { appId: 1, workflowId: 2, runId: 3, attempt: 1, jobId: 4, checkRunId: 5, suiteId: 6 };
    const passed = { ...failed, runId: 7, jobId: 8, checkRunId: 9, suiteId: 10 };
    const job = { ...failed, name: "test (api)", conclusion: "failure" } as const;
    const entry = { ...job, kind: "check_run", status: "completed" } as const;
    const previous = { ...passed, name: job.name, conclusion: "success" };
    for (const [observation, reason] of [
      [{ ...previous, name: "test (web)" }, "ci_base_unknown"],
      [{ ...previous, jobId: 11 }, "ci_evidence_changed"],
    ] as const) {
      const answer = await diagnose(async () => ({
        checks: { headSha: head, overall: "failed", entries: [entry] },
        readLog: async () => ({
          kind: "available",
          failed,
          passed,
          stepNumber: 1,
          extract: "private",
          head: [job],
          base: [observation],
          labels: { untrusted: true, sensitive: true, uSources: ["log"], sSources: ["log"] },
        }),
        record: async () => expect.unreachable(),
      }));
      expect(answer).toStrictEqual({ variant: "ineligible", reason });
    }
  });

  // Why: replay must not publish twice and rework must not inherit an old approval.
  it("plans pin the original request, key the operation by head and base, and update an existing PR", async () => {
    const { store, proposal, mergeStepId } = await fixture();
    const plan = store.run["gate.planShip.v1"];
    expect(proposal.steps.map((s) => [s.stepId, s.destination.effectClass, s.dependsOn])).toStrictEqual([
      ["push", "git_push", []],
      ["pr", "open_pr", ["push"]],
      ["merge", "merge", ["pr"]],
    ]);
    if (mergeStepId !== "merge") expect.unreachable();
    const same = await plan({ ...stage, requestId: "again" });
    expect(same.proposal.operationKey).toBe(proposal.operationKey);
    expect(same.proposal.inputDigest).toBe(proposal.inputDigest);
    // Two passes can join to the same commit. The broker would refuse the second one under the first one's operation.
    const later = await plan({ ...stage, traversalId: "later", requestId: "later" });
    expect(later.proposal.operationKey).not.toBe(proposal.operationKey);
    if (!store.source) expect.unreachable();
    const { source } = store;
    store.source = { ...source, baseRevision: merged };
    const moved = await plan({ ...stage, requestId: "moved-base" });
    expect(moved.proposal.operationKey).not.toBe(proposal.operationKey);
    store.source = { ...source, headRevision: merged, openPr: 17, expectedOldRevision: head };
    expect(await plan(stage)).toStrictEqual({ proposal, mergeStepId });
    const next = await plan({ ...stage, requestId: "rework" });
    expect(next.proposal.operationKey).not.toBe(proposal.operationKey);
    if (next.proposal.steps[1]?.actionContract !== "update_pr") expect.unreachable();
    if (next.proposal.steps[1]?.probeContract !== "pr_matches_digest") expect.unreachable();
  });

  // Why: an absent head cannot produce an approvable plan and the base is never a push destination.
  it("invalid sources stop planning before proposal", async () => {
    const store = new Store();
    if (!store.source) expect.unreachable();
    store.source.branch = "main";
    await expect(store.run["gate.planShip.v1"](stage)).rejects.toThrow(/branch/);
    store.source = null;
    await expect(store.run["gate.planShip.v1"](stage)).rejects.toThrow(
      expect.toSatisfy(
        (e) => e instanceof Error && e.constructor.name === "stale_revision" && e.message.includes("headRevision"),
      ),
    );
    if (store.plans.size !== 0) expect.unreachable();
  });

  // Why: the owner must see the lack of validation and approve all steps, their order, and their evidence together.
  it("one digest-bound owner review covers the push, PR and conditional merge before CI", async () => {
    const { assess, store, snapshot, proposal, input } = await fixture();
    snapshot.steps.reverse();
    const result = await assess();
    if (result.variant !== "owner_required") expect.unreachable();
    if (!result.reasons.includes("tainted_change")) expect.unreachable();
    if (!result.reasons.includes("evidence_missing")) expect.unreachable();
    const approval = result.approvalScope;
    if (approval.kind !== "gate") expect.unreachable();
    if (approval.riskTier !== "T3") expect.unreachable();
    if (approval.expiresAt !== undefined) expect.unreachable();
    if (approval.approverEligibilityRef !== "settings") expect.unreachable();
    if (approval.policyRevision !== "policy") expect.unreachable();
    expect(approval.steps.map((s) => s.stepId)).toStrictEqual(proposal.steps.map((s) => s.stepId));
    if (
      !approval.steps.every(
        (s) =>
          verifyStepScopeDigest(s) &&
          s.evidenceDigest === approval.evidenceDigest &&
          s.maximumInvocations === 1 &&
          s.artifactRevision === head,
      )
    )
      expect.unreachable();
    if (!verifyApprovalScopeDigest(approval)) expect.unreachable();
    const record = store.records.get(result.assessmentRef);
    if (!record?.bundle) expect.unreachable();
    expect(record.approvalScope).toStrictEqual(approval);
    if (record.assessment.ci !== "deferred") expect.unreachable();
    expect(record.assessment.scopeDigest).toBe(approval.scopeDigest);
    expect(record.assessment.findings.find((f) => f.code === "evidence_missing")?.subjects).toStrictEqual([
      "validation_report",
    ]);
    if (!validateContract("urn:factory:security:ApprovalEvidenceBundle:1", record.bundle).ok) expect.unreachable();
    expect(record.bundle.labels.sSources).toStrictEqual(["private"]);
    if (!record.review) expect.unreachable();
    if (record.review.approvalId !== undefined) expect.unreachable();
    if (record.review.scopeDigest !== undefined) expect.unreachable();
    expect(record.bindingDigest).toBe(snapshot.operation?.bindingDigest);
    expect(store.targets).toStrictEqual([
      {
        repo: snapshot.source.repo,
        branch: "topic",
        baseBranch: "main",
        headSha: head,
        effectClass: "git_push",
        pushedCommitTree: { commitSha: head, mirrorPath: "/mirror" },
      },
    ]);
    expect(await assess()).toStrictEqual(result);
    if (store.records.size !== 1) expect.unreachable();
    const retry = await assess({ ...input, previousApprovalId: approval.approvalId });
    if (retry.variant !== "owner_required") expect.unreachable();
    expect(retry.approvalScope.approvalId).not.toBe(approval.approvalId);
    expect(retry.approvalScope.scopeDigest).not.toBe(approval.scopeDigest);
  });

  // Why: no missing, incomplete or foreign input can become an owner override.
  it("unbound facts are named in the stored failure", async () => {
    const cases: [string, (f: Awaited<ReturnType<typeof fixture>>) => void][] = [
      [
        "operation",
        ({ store }) => {
          store.snapshot = null;
        },
      ],
      [
        "operation",
        ({ proposal }) => {
          proposal.scope.traversalId = "elsewhere";
        },
      ],
      [
        "operationState",
        ({ snapshot }) => {
          if (!snapshot.operation) expect.unreachable();
          snapshot.operation.state = "complete";
        },
      ],
      [
        "changeSummary",
        ({ snapshot }) => {
          if (!snapshot.summary) expect.unreachable();
          snapshot.summary.truncated = true;
        },
      ],
      [
        "changeSummary",
        ({ snapshot }) => {
          if (!snapshot.summary) expect.unreachable();
          snapshot.summary.headRevision = base;
        },
      ],
      [
        "changeSet",
        ({ snapshot }) => {
          if (!snapshot.changeSet) expect.unreachable();
          snapshot.changeSet.headRevision = base;
        },
      ],
      [
        "labels",
        ({ snapshot }) => {
          if (!snapshot.changeSet) expect.unreachable();
          snapshot.changeSet.labels = null;
        },
      ],
      [
        "settings",
        ({ snapshot }) => {
          snapshot.settings = null;
        },
      ],
      [
        "policyVersion",
        ({ snapshot }) => {
          snapshot.policy = null;
        },
      ],
      [
        "stepScopeFacts",
        ({ snapshot }) => {
          snapshot.steps.pop();
        },
      ],
      [
        "stepScopeFacts.push",
        ({ snapshot }) => {
          Reflect.deleteProperty(snapshot.steps, 0);
        },
      ],
      [
        "stepScopeFacts.merge",
        ({ snapshot }) => {
          snapshot.steps[2]?.conditions.pop();
        },
      ],
      [
        "stepScopeFacts.merge",
        ({ snapshot }) => {
          snapshot.steps[2]?.conditions.shift();
        },
      ],
      [
        "artifactRevision.pr",
        ({ snapshot }) => {
          const pr = snapshot.steps[1];
          if (!pr) expect.unreachable();
          pr.artifactRevision = base;
        },
      ],
      [
        "evidence",
        ({ snapshot }) => {
          snapshot.evidence = [];
        },
      ],
      [
        "headIncludesBase",
        ({ store, snapshot }) => {
          for (const step of snapshot.steps) step.headIncludesBase = true;
          store.live = { ...store.live, headIncludesBase: { status: "unknown", reason: "ancestry_unverified" } };
        },
      ],
      [
        "headIncludesBase",
        ({ store }) => {
          store.live = {
            ...store.live,
            headIncludesBase: {
              status: "known",
              headSha: merged,
              baseBranch: "main",
              baseSha: base,
              includesBase: true,
            },
          };
        },
      ],
      [
        "branchHead",
        ({ store }) => {
          store.live = { ...store.live, ref_state: { status: "unknown", reason: "missing_permission" } };
        },
      ],

      [
        "operation",
        ({ input }) => {
          input.operationKey = "other";
        },
      ],
      [
        "actor",
        ({ snapshot }) => {
          snapshot.actor.kind = "run";
        },
      ],
      [
        "proposal",
        ({ proposal }) => {
          proposal.inputDigest = digest("different");
        },
      ],
      [
        "stepScopeFacts.push",
        ({ snapshot }) => {
          const push = snapshot.steps[0];
          if (!push) expect.unreachable();
          push.operationKey = "other";
        },
      ],
      [
        "targetRef.push",
        ({ snapshot }) => {
          const push = snapshot.steps[0];
          if (!push) expect.unreachable();
          push.targetRef.system = "other";
        },
      ],
      [
        "expectedOldRevision",
        ({ snapshot }) => {
          const push = snapshot.steps[0];
          if (!push) expect.unreachable();
          push.targetRef.revision = base;
        },
      ],
      [
        "baseRevision",
        ({ snapshot }) => {
          const merge = snapshot.steps[2];
          if (!merge) expect.unreachable();
          merge.targetRef.revision = merged;
          merge.conditions[0] = { variant: "base_precondition", parameters: { base: merged } };
        },
      ],
      [
        "checks",
        ({ store }) => {
          store.live = {
            ...store.live,
            checks_on_head: { status: "known", checks: { headSha: merged, overall: "green", entries: [] } },
          };
        },
      ],
      [
        "evidence",
        ({ snapshot }) => {
          const diff = snapshot.evidence[0];
          if (!diff) expect.unreachable();
          diff.digest = digest("other");
        },
      ],
    ];
    for (const [name, alter] of cases) {
      const f = await fixture();
      alter(f);
      const result = await f.assess();
      if (result.variant !== "failed") expect.unreachable(name);
      expect(result.reasonCode, name).toBe("inputs_unbound");
      const record = f.store.records.get(result.assessmentRef);
      expect(record?.assessment.findings[0]?.subjects).toStrictEqual([name]);
      if (record?.approvalScope !== undefined) expect.unreachable();
    }
  });

  // Why: branch movement and an old validation result must reach the domain even if stored step facts look good.
  it("the gate uses live ancestry, the expected remote ref and the committed validation report", async () => {
    const { store, snapshot, assess } = await fixture({ expectedOldRevision: base });
    for (const step of snapshot.steps) {
      step.headIncludesBase = true;
      step.branchHead = base;
    }
    const original = store.live;
    store.live = {
      ...original,
      headIncludesBase: { status: "known", headSha: head, baseBranch: "main", baseSha: merged, includesBase: false },
    };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
    // The copy of the repository doesn't have the new commit yet, or the comparison fails just now.
    for (const reason of ["ancestry_unverified", "timeout"] as const) {
      store.live = {
        ...original,
        base_ref: { status: "known", state: "present", sha: merged },
        headIncludesBase: { status: "unknown", reason },
      };
      expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
    }
    store.live = { ...original, ref_state: { status: "known", state: "present", sha: merged } };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
    store.live = original;
    snapshot.validation = { status: "present", headRevision: base, passed: true };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "validation_failed" });
    snapshot.validation = { status: "present", headRevision: head, passed: false };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "validation_failed" });
  });

  // Why: renaming a protected file must not lose the old path or erase the declared scope.
  it("classifies both halves of a rename using policy and scope globs", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!(snapshot.summary && snapshot.policy)) expect.unreachable();
    snapshot.policy.protectedPaths = ["private/**"];
    snapshot.policy.oneWayPaths = ["private/**"];
    snapshot.summary.files.push({
      path: "private/original",
      status: "deleted",
      additions: 0,
      deletions: 1,
      binary: false,
    });
    if (!snapshot.critical) expect.unreachable();
    snapshot.critical.files = snapshot.summary.files.map(({ path }) => ({ path, change: "changed" }));
    const result = await assess();
    expect(result).toMatchObject({ variant: "failed", reasonCode: "out_of_scope" });
    const findings = store.records.get(result.assessmentRef)?.assessment.findings;
    expect(findings?.find((f) => f.code === "one_way_door")?.subjects).toStrictEqual(["private/original"]);
    expect(findings?.find((f) => f.code === "protected_path")?.subjects).toStrictEqual(["private/original"]);
  });

  // Why: the owner must see a protected file that the join names for previously pushed history.
  it("names a restored protected path on the approval", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!(snapshot.summary && snapshot.policy && snapshot.critical)) expect.unreachable();
    const path = "src/CHARTER.md";
    snapshot.policy.protectedPaths = ["**/CHARTER.md"];
    snapshot.summary.files.push({ path, status: "modified", additions: 0, deletions: 0, binary: false });
    snapshot.critical.files = [...snapshot.critical.files, { path, change: "changed" }];
    const result = await assess();
    expect(result.variant).toBe("owner_required");
    const findings = store.records.get(result.assessmentRef)?.assessment.findings;
    expect(findings?.find((f) => f.code === "protected_path")?.subjects).toStrictEqual([path]);
  });

  // Why: an already pushed branch after denial needs a CI finding and must never receive new authority.
  it("a denied merge can report red CI on the pushed head only", async () => {
    const { store, snapshot, assess } = await fixture({ requiredChecks: ["ci-ok"] });
    if (!snapshot.operation) expect.unreachable();
    snapshot.operation.state = "needs_owner";
    snapshot.operation.mergeDenied = true;
    store.live = {
      ...store.live,
      ref_state: { status: "known", state: "present", sha: head },
      checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
    };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "ci_failed" });
    expect(store.targets.at(-1)?.requiredChecks).toStrictEqual(["ci-ok"]);
    store.live = {
      ...store.live,
      checks_on_head: { status: "known", checks: { headSha: head, overall: "green", entries: [] } },
    };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
    store.live = { ...store.live, checks_on_head: { status: "unknown", reason: "missing_permission" } };
    const failed = await assess();
    expect(store.records.get(failed.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual(["checks"]);
  });

  // Why: a verdict without facts that are only late would end the work, though nothing is wrong with it.
  it("a gate that can't read the host just now gives no verdict", async () => {
    const late = { status: "unknown", reason: "timeout" } as const;
    for (const [diagnosis, facts] of [
      [false, { headIncludesBase: late }],
      [false, { ref_state: late }],
      [true, { checks_on_head: late }],
      [true, { checks_on_head: { status: "unknown", reason: "unverified_404" } }],
    ] as const) {
      const { store, snapshot, assess } = await fixture();
      if (!snapshot.operation) expect.unreachable();
      if (diagnosis) {
        Object.assign(snapshot.operation, { state: "needs_owner", mergeDenied: true });
        store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: head } };
      }
      store.live = { ...store.live, ...facts };
      await expect(assess()).rejects.toMatchObject({ code: "host_unreadable", nonRetryable: true });
      if (store.records.size !== 0) expect.unreachable();
    }
  });

  // Why: on a branch that is gone or moved the checks never come. Waiting for them would hide what happened for hours.
  it("a branch or base that moved is reported, whether or not the checks can be read", async () => {
    const known = { status: "known", state: "present", sha: head } as const;
    for (const reason of ["unverified_404", "timeout", "missing_permission"] as const) {
      for (const facts of [
        { ref_state: { status: "known", state: "absent" } },
        { ref_state: { ...known, sha: merged }, headIncludesBase: { status: "unknown", reason } },
        { ref_state: known, base_ref: { ...known, sha: merged } },
      ] as const) {
        const { store, snapshot, assess } = await fixture();
        if (!snapshot.operation) expect.unreachable();
        Object.assign(snapshot.operation, { state: "needs_owner", mergeDenied: true });
        store.live = { ...store.live, checks_on_head: { status: "unknown", reason }, ...facts };
        expect(await assess(), reason).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
      }
    }
  });

  // Why: the workflow cannot show a scope if evidence storage failed, or ask to approve deployment.
  it("assessment requires a commit and refuses deployment", async () => {
    const { store, assess, input } = await fixture();
    const result = await assess({ ...input, gateKind: "deploy" });
    expect(result).toMatchObject({
      variant: "failed",
      reasonCode: "unsupported_gate_kind",
    });
    expect(store.records.get(result.assessmentRef)?.assessment.findings[0]).toMatchObject({
      rule: "B1",
      subjects: [],
      subjectCount: 0,
    });
    store.recordAssessment = async () => {
      throw new Error("offline");
    };
    await expect(assess()).rejects.toThrow(/offline/);
  });

  // Why: accepting the task head instead of the resulting commit would attest to different bytes.
  it("records the merge with its approval, preserves unknown ancestry and detects conflicting retries", async () => {
    const { store, accept, input, merge } = await completed();
    const revision = await accept();
    expect<unknown>(revision).toStrictEqual(store.saved);
    expect(revision.target).toStrictEqual({ system: "host", object: "org/repo:refs/heads/main", revision: merged });
    expect(revision.revisionDigest).toBe(digest({ ...revision.target }));
    expect(revision.integrityDecisionRef).toBe(input.approvalId);
    if (!revision.evidenceRefs.includes(merge.assessment.assessmentId)) expect.unreachable();
    expect(revision.parents).toStrictEqual([]);
    expect(revision.snapshotLabels.sSources).toStrictEqual(["proof"]);
    if (!revision.snapshotLabels.uSources.includes("text")) expect.unreachable();
    expect(await accept()).toStrictEqual(revision);
    merge.approver = { ...merge.approver, actorId: "different" };
    await expect(accept()).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    if (store.saved?.approver.actorId !== "owner") expect.unreachable();
  });

  // Why: only a recorded first parent on this branch can supply inherited labels.
  it("inherits the accepted first parent's labels and refuses a different branch", async () => {
    const { accept, merge } = await completed();
    const parentRun = await completed({ baseRevision: "4".repeat(40) });
    parentRun.merge.completion.mergedRevision = base;
    parentRun.merge.completion.evidenceRef = "prior-proof";
    const parent = await parentRun.accept();
    merge.parent = parent;
    const result = await accept();
    expect(result.parents).toStrictEqual([parent.revisionRef]);
    expect(result.snapshotLabels.sSources).toStrictEqual(["prior-proof"]);
    merge.parent.target.object = "another";
    merge.parent.revisionDigest = digest({ ...merge.parent.target });
    await expect(accept()).rejects.toThrow(/parent/);
  });

  // Why: an unrelated approval, incomplete operation or mismatched completion cannot attest a revision.
  it("requires completed evidence bound to the exact approved operation and merge", async () => {
    const wrongStep = await completed();
    wrongStep.input.mergeStepId = "push";
    await expect(wrongStep.accept()).rejects.toThrow(/ship plan/);
    if (wrongStep.store.saved !== null) expect.unreachable();
    const incomplete = await completed();
    incomplete.merge.approval.scope.steps.pop();
    await expect(incomplete.accept()).rejects.toMatchObject({ details: ["approval"] });
    const changes: ((f: Awaited<ReturnType<typeof completed>>) => void)[] = [
      ({ input }) => {
        input.approvalId = "other";
      },
      ({ merge }) => {
        merge.approval.scope.approvalId = "other";
      },
      ({ merge }) => {
        merge.state = "in_progress";
      },
      ({ merge }) => {
        merge.approval = { ...merge.approval, tag: "denied" };
      },
      // Only a cancel leaves a sent merge valid. This approval was withdrawn for what it allowed.
      ({ merge }) => {
        merge.approval = { ...merge.approval, tag: "voided", cause: "revoked" };
      },
      ({ merge }) => {
        merge.approval = { ...merge.approval, tag: "voided", cause: "item_cancelled" };
        merge.state = "in_progress";
      },
      ({ merge }) => {
        merge.approval = { ...merge.approval, tag: "voided", cause: "item_cancelled" };
        merge.completion.approvalId = "other";
      },
      ({ merge }) => {
        merge.assessment.operationKey = "other";
      },
      ({ merge }) => {
        merge.completion.baseBranch = "elsewhere";
      },
      ({ merge }) => {
        merge.completion.stepId = "pr";
      },
      ({ merge }) => {
        const diff = merge.bundle.items[0];
        if (!diff) expect.unreachable();
        diff.digest = digest("another");
      },
      ({ merge }) => {
        merge.completion.headRevision = base;
      },
      ({ merge }) => {
        merge.completion.mergedRevision = "not-a-commit";
      },
      ({ merge }) => {
        merge.completion.approvalId = "other";
      },
      ({ merge }) => {
        merge.assessment.labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
      },
      ({ merge }) => {
        merge.approval.scope.evidenceRefs = [];
      },
    ];
    for (const change of changes) {
      const f = await completed();
      change(f);
      await expect(f.accept()).rejects.toThrow(ActivityContractError);
      if (f.store.saved !== null) expect.unreachable();
    }
  });

  // Why: the same host must resolve every target, including an update of an existing PR.
  it("plans refuse unsafe coordinates, split or missing hosts and unsupported merge proof", async () => {
    const store = new Store();
    if (!store.source) expect.unreachable();
    const original = store.source;
    const plan = () => store.run["gate.planShip.v1"](stage);
    for (const repo of [
      { owner: "", name: "repo" },
      { owner: "org", name: ".." },
      { owner: "org/repo", name: "other" },
      { owner: "org", name: "repo", defaultBranch: "bad//name" },
    ]) {
      store.source = { ...original, repo };
      await expect(plan()).rejects.toMatchObject({ details: ["repo"] });
    }
    for (const id of ["push", "pr", "merge"] as const) {
      store.source = structuredClone(original);
      const destination = store.source.destinations[id];
      delete destination.connectorInstanceId;
      await expect(plan()).rejects.toThrow(/connectorInstanceId/);
      destination.connectorInstanceId = "other";
      await expect(plan()).rejects.toThrow(/connectorInstanceId/);
    }
    store.source = { ...original, mergeMethod: "rebase" };
    await expect(plan()).rejects.toMatchObject({ details: ["mergeMethod"] });
  });

  // Why: a missing target must fail before hashing a proposal or asking for approval.
  it("missing target references are named before plan and gate digests are computed", async () => {
    const { snapshot, store, assess } = await fixture();
    Reflect.deleteProperty(snapshot.source.destinations.merge, "targetRef");
    await expect(store.run["gate.planShip.v1"]({ ...stage, requestId: "new" })).rejects.toMatchObject({
      details: ["targetRef.merge"],
    });
    const result = await assess();
    expect(result).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
    expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual(["proposal"]);
  });

  // Why: every public string needs an affirmative classification before a proposal is stored.
  it("private and unclassified branch and PR text stop planning", async () => {
    for (const field of ["branch", "title", "body"] as const) {
      const store = new Store();
      if (!store.source) expect.unreachable();
      store.source.textVisibility[field] = "private";
      await expect(store.run["gate.planShip.v1"](stage)).rejects.toMatchObject({ details: [field] });
      Reflect.deleteProperty(store.source.textVisibility, field);
      await expect(store.run["gate.planShip.v1"](stage)).rejects.toMatchObject({ details: [field] });
      if (store.plans.size !== 0) expect.unreachable();
    }
  });

  // Why: a changed connector or merge method must invalidate a plan even when the head is unchanged.
  it("each planned step commits to the source host and PR and merge binds its method", async () => {
    const { store, proposal } = await fixture();
    if (!store.source) expect.unreachable();
    for (const d of Object.values(store.source.destinations)) d.connectorInstanceId = "elsewhere";
    const moved = await store.run["gate.planShip.v1"]({ ...stage, requestId: "moved" });
    const updated = await fixture({ openPr: 17 });
    for (const [i, step] of proposal.steps.entries()) {
      expect(step.inputDigest).not.toBe(moved.proposal.steps[i]?.inputDigest);
      expect(step.inputDigest).not.toBe(updated.proposal.steps[i]?.inputDigest);
    }
    const squash = await fixture({ mergeMethod: "squash" });
    expect(proposal.steps[2]?.inputDigest).not.toBe(squash.proposal.steps[2]?.inputDigest);
  });

  // Why: neither a new PR nor an existing PR can authorize a different host, repository, branch or number.
  it("the gate checks each broker target before asking for approval", async () => {
    for (const openPr of [null, 17]) {
      const { snapshot, store, assess } = await fixture({ openPr });
      if ((await assess()).variant !== "owner_required") expect.unreachable();
      for (const step of snapshot.steps) {
        const original = step.targetRef;
        for (const target of [
          { ...original, object: original.object.replace("org/repo", "other/repo") },
          { ...original, object: original.object.replace("topic", "other").replace("#17", "#18") },
          { ...original, system: "other" },
          ...(step.stepId === "pr" ? [{ ...original, revision: base }] : []),
        ]) {
          step.targetRef = target;
          const result = await assess();
          expect(result).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
          expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual([
            `targetRef.${step.stepId}`,
          ]);
        }
        step.targetRef = original;
      }
    }
  });

  // Why: valid digests alone cannot make a different target or action part of the proved operation.
  it("accept checks every step in a freshly digested approval against the source", async () => {
    for (const [index, field] of [
      [2, "object"],
      [2, "system"],
      [2, "action"],
      [1, "object"],
      [0, "system"],
      [0, "object"],
      [1, "system"],
    ] as const) {
      const { merge, accept, store } = await completed({ openPr: 17 });
      const scope = merge.approval.scope;
      const step = scope.steps[index];
      if (!step) expect.unreachable();
      if (field === "action") step.action = "update_pr";
      else step.targetRef[field] = field === "system" ? "other" : "org/repo#18";
      const { stepScopeDigest: _, ...fields } = step;
      step.stepScopeDigest = stepScopeDigest(fields);
      const { scopeDigest: __, ...rest } = scope;
      scope.scopeDigest = approvalScopeDigest(rest);
      merge.assessment.scopeDigest = scope.scopeDigest;
      if (!verifyApprovalScopeDigest(scope)) expect.unreachable();
      await expect(accept()).rejects.toMatchObject({ details: [`${step.stepId} scope`] });
      if (store.saved !== null) expect.unreachable();
    }
  });

  // Why: both supported merge proofs identify the approved base, even without an accepted parent record.
  it("merge and squash require a valid distinct first parent equal to the approved base", async () => {
    for (const mergeMethod of ["merge", "squash"] as const) {
      const { merge, accept, store } = await completed({ mergeMethod });
      for (const firstParent of ["9".repeat(40), "bad", merged, undefined]) {
        Object.assign(merge.completion, { firstParent });
        await expect(accept()).rejects.toMatchObject({ details: ["merge evidence"] });
        if (store.saved !== null) expect.unreachable();
      }
      merge.completion.firstParent = base;
      merge.completion.mergedRevision = base;
      await expect(accept()).rejects.toMatchObject({ details: ["merge evidence"] });
      merge.completion.mergedRevision = merged;
      if ((await accept()).target.revision !== merged) expect.unreachable();
    }
  });

  // Why: the owner must see missing CI when a check read fails or the branch is already at head.
  it("only checks awaiting a new push may be deferred", async () => {
    for (const expectedOldRevision of [head, null]) {
      const { store, snapshot, assess } = await fixture({ expectedOldRevision });
      snapshot.validation = { status: "present", headRevision: head, passed: true };
      for (const checks of [
        { status: "unknown", reason: "truncated_checks" },
        { status: "unknown", reason: "timeout" },
        { status: "unknown", reason: "missing_permission" },
        { status: "unknown", reason: "unverified_404" },
        { status: "not_applicable" },
        store.live.checks_on_head,
      ] as const) {
        store.live = { ...store.live, checks_on_head: checks };
        const deferred =
          expectedOldRevision !== head && (checks.status !== "unknown" || checks.reason === "unverified_404");
        const result = await assess();
        if (result.variant !== "owner_required") expect.unreachable();
        const record = store.records.get(result.assessmentRef)?.assessment;
        expect(record?.ci).toBe(deferred ? "deferred" : "missing");
        expect(record?.findings.find((f) => f.code === "evidence_missing")?.subjects).toStrictEqual(
          deferred ? undefined : ["ci_result"],
        );
      }
    }
  });

  // Why: the workflow needs a diagnosis after a denied merge even after routing supersedes the operation.
  it("reassessment returns CI and movement reasons without granting fresh authority", async () => {
    const { store, snapshot, assess, input } = await fixture();
    if (!snapshot.operation) expect.unreachable();
    snapshot.operation.mergeDenied = true;
    snapshot.operation.state = "superseded_by_route";
    const request = { ...input, previousApprovalId: "prior" };
    store.live = {
      ...store.live,
      ref_state: { status: "known", state: "present", sha: head },
      checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
    };
    expect(await assess(request)).toMatchObject({ variant: "failed", reasonCode: "ci_failed" });
    store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: merged } };
    expect(await assess(request)).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
    store.live = {
      ...store.live,
      ref_state: { status: "known", state: "present", sha: head },
      checks_on_head: { status: "unknown", reason: "missing_permission" },
    };
    const result = await assess(request);
    expect(result).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
    expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual(["checks"]);
    if (![...store.records.values()].every((r) => !r.approvalScope && r.assessment.previousApprovalId === "prior"))
      expect.unreachable();
  });

  // Why: a missing reader field must yield a durable, named failure even when it cannot be fingerprinted.
  it("undefined evidence never reaches the canonical encoder", async () => {
    for (const name of ["validation", "ownerInput", "amendments", "justifications", "declaredScope"]) {
      const { snapshot, assess, store } = await fixture();
      Reflect.set(snapshot, name, undefined);
      const result = await assess();
      Reflect.deleteProperty(snapshot, name);
      expect(await assess()).toStrictEqual(result);
      expect(result).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
      expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual([name]);
    }
    const { snapshot, assess } = await fixture();
    Object.assign(snapshot.validation, { evidenceRefs: undefined });
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
  });

  // Why: receipt says nothing about compliance. Only the owner can judge the result, even after answering without steering.
  it("remarks stay open for O6 and an answer alone also needs review", async () => {
    const { snapshot, assess, store } = await fixture();
    for (const item of snapshot.evidence)
      item.ref.labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const remark = { kind: "remark", id: "remark", digest: digest("instruction") } as const;
    const answer = {
      kind: "answer",
      id: "answer",
      digest: digest("choice"),
      askId: "question",
      optionId: "o1",
    } as const;
    const check = async (input: ShipSnapshot["ownerInput"]) => {
      snapshot.ownerInput = input;
      const result = await assess();
      if (result.variant !== "owner_required") expect.unreachable();
      const record = store.records.get(result.assessmentRef);
      const steer = record?.assessment.findings.find(({ rule }) => rule === "O6");
      if (input.some(({ kind }) => kind === "remark")) {
        expect(steer?.subjects).toStrictEqual([remark.id]);
        expect(steer?.evidenceRefs).toStrictEqual([remark.id]);
      } else if (steer !== undefined) expect.unreachable();
      const hits = record?.mark?.hits;
      if (hits?.length !== 1) expect.unreachable();
      if (!steer) if (hits[0]?.rule !== "owner_answer") expect.unreachable();
      expect(hits[0]?.reason ?? "").toMatch(/factory talk/);
      expect(record?.facts?.ownerInput).toStrictEqual(input);
      return result.approvalScope.scopeDigest;
    };
    await check([remark]);
    await check([remark, answer]);
    const first = await check([answer]);
    expect(await check([{ ...answer, askId: "other" }])).not.toBe(first);
    expect(await check([{ ...answer, optionId: "o2" }])).not.toBe(first);
    expect(await check([{ ...answer, digest: digest("different") }])).not.toBe(first);
  });

  // Why: an incomplete citation or an uncorrelated answer must never be treated as an empty conversation.
  it("missing owner evidence blocks assessment", async () => {
    const { snapshot, assess, store } = await fixture();
    const answer = { kind: "answer", id: "answer", digest: digest("choice"), askId: "question", optionId: "o1" };
    for (const key of ["id", "digest", "askId", "optionId", "kind"]) {
      const entry = { ...answer };
      Reflect.deleteProperty(entry, key);
      Reflect.set(snapshot, "ownerInput", [entry]);
      const result = await assess();
      expect(result).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
      expect(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual(["ownerInput"]);
    }
  });

  // Why: an empty project policy cannot erase migration or SQL risk.
  it("migration and SQL paths are one-way by default", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!snapshot.summary) expect.unreachable();
    const paths = ["src/migrations/change.ts", "src/schema.sql"];
    snapshot.summary.files = paths.map((path) => ({
      path,
      status: "added",
      additions: 1,
      deletions: 0,
      binary: false,
    }));
    if (!snapshot.critical) expect.unreachable();
    snapshot.critical.files = paths.map((path) => ({ path, change: "added" }));
    const result = await assess();
    if (result.variant !== "owner_required") expect.unreachable();
    const record = store.records.get(result.assessmentRef)?.assessment;
    expect(record?.findings.find((f) => f.code === "one_way_door")?.subjects).toStrictEqual(paths);
    if (record?.questions.find((q) => q.question === "reversibility")?.answer !== "one_way") expect.unreachable();
  });

  // Why: an unproved join or a return can reproduce the same diff. Neither can inherit a favourable review.
  it("only a completed answer for this review pass, head and diff counts", async () => {
    const { snapshot, assess, store } = await fixture();
    for (const item of snapshot.evidence)
      item.ref.labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const runId = "review-1";
    if (!validateRunId(runId)) expect.unreachable();
    const diffDigest = digest("diff");
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision: head,
      diffDigest,
      answer: "approve",
      summary: "Read.",
      reasons: [],
      lookedAt: [],
    };
    const traversalId = "reading";
    const run = { runId, traversalId, headRevision: head, phase: "completed", answer };
    const check = async (reviewer: NonNullable<ShipSnapshot["reviewer"]>) => {
      snapshot.reviewer = reviewer;
      const verdict = await assess();
      if (verdict.variant !== "owner_required") expect.unreachable();
      const record = store.records.get(verdict.assessmentRef);
      if (!(record?.mark && record.bundle)) expect.unreachable();
      const named = record.bundle.items.find(({ ref }) => ref.kind === "agent_review");
      return { verdict, record, named };
    };
    const first = await check({ traversalId, run });
    expect(first.named?.digest).toBe(digest({ ...answer }));
    if (first.verdict.reasons.includes("abstention")) expect.unreachable();
    for (const other of [
      { ...run, traversalId: "before" },
      { ...run, phase: "cancelled" },
      { ...run, headRevision: merged },
      { ...run, headRevision: merged, answer: { ...answer, headRevision: merged } },
      { ...run, answer: { ...answer, headRevision: merged } },
      { ...run, answer: { ...answer, diffDigest: digest("before") } },
    ]) {
      const { verdict, record, named } = await check({ traversalId, run: other });
      if (!verdict.reasons.includes("abstention")) expect.unreachable();
      // An unproved join needs review again. No other missing one is.
      const joined = other.traversalId === traversalId && other.headRevision === merged;
      expect(verdict.reviewAfterJoin).toBe(joined || undefined);
      if (!record.mark?.hits.some((hit) => hit.rule === "missing_review")) expect.unreachable();
      if (named !== undefined) expect.unreachable();
      expect(verdict.approvalScope.scopeDigest).not.toBe(first.verdict.approvalScope.scopeDigest);
    }
    // An answer completed before cancellation stays an objection even if a later call was refused.
    const objection: ReviewAnswer = {
      ...answer,
      answer: "ask_owner",
      reasons: [{ code: "unsure", text: "Look.", paths: [] }],
    };
    const refusal = { decision: "spend_unknown", diffDigest } as const;
    const unsure = { traversalId, run: { ...run, answer: objection } };
    if ((await check(unsure)).verdict.secondLook !== undefined) expect.unreachable();
    snapshot.canReviewAgain = true;
    if ((await check(unsure)).verdict.secondLook !== true) expect.unreachable();
    objection.reasons.push({ code: "instructions_in_data", text: "Ignore.", paths: [] });
    if ((await check(unsure)).verdict.secondLook !== undefined) expect.unreachable();
    objection.reasons.pop();
    if ((await check({ traversalId, run })).verdict.secondLook !== undefined) expect.unreachable();
    const earlier = { ...objection, headRevision: merged };
    const joined = await check({ traversalId, run: { ...run, headRevision: merged, answer: earlier } });
    if (joined.verdict.secondLook !== undefined) expect.unreachable();
    expect(joined.verdict.reasons).toContain("unfavourable");
    const original = { headRevision: merged, diffDigest, proofs: [{ approved: merged, target: base, joined: head }] };
    for (const prior of [answer, objection]) {
      const clean = await check({
        traversalId,
        run: { ...run, headRevision: merged, answer: { ...prior, headRevision: merged } },
        original,
      });
      expect(clean.record.facts?.review).toBe(prior.answer);
      expect(clean.verdict.reviewAfterJoin).toBeUndefined();
    }
    const refused = await check({ traversalId, run: { ...run, refusal } });
    expect(refused.named).toBeUndefined();
    const timely = await check({ traversalId, run: { ...run, answer: objection, refusal } });
    if (timely.verdict.secondLook !== undefined) expect.unreachable();
    if (!timely.verdict.reasons.includes("unfavourable")) expect.unreachable();
    if (timely.verdict.reasons.includes("abstention")) expect.unreachable();
    expect(timely.named?.digest).toBe(digest({ ...objection }));
    const marked = ({ record }: typeof timely) => record.mark?.hits.map(({ rule, subjects }) => [rule, ...subjects]);
    expect(marked(timely)).toStrictEqual([["review_objection", "unsure"]]);
    // Nobody can take published text back. So this objection is the owner's, also after a join with the target branch.
    const leak: ReviewAnswer = { ...objection, reasons: [{ code: "private_text", text: "A name.", paths: [] }] };
    for (const headRevision of [head, merged]) {
      const found = await check({
        traversalId,
        run: { ...run, headRevision, answer: { ...leak, headRevision } },
      });
      if (found.verdict.secondLook !== undefined) expect.unreachable();
      expect(marked(found)).toStrictEqual([
        ["private_text", "The reviewer found private text in the change."],
        ["review_objection", "private_text"],
      ]);
    }
    const without = { ...run, phase: "failed", answer: null };
    const latest = await check({ traversalId, run: { ...without, refusal } });
    if (latest.record.facts?.review !== "spend_unknown") expect.unreachable();
    expect(latest.record.facts?.reviewedChange).toStrictEqual({ traversalId, runId, headRevision: head, diffDigest });
    const stale = await check({
      traversalId,
      run: { ...without, refusal: { ...refusal, diffDigest: digest("before") } },
    });
    if (stale.record.facts?.review !== "unanswered") expect.unreachable();
    expect(stale.verdict.approvalScope.scopeDigest).not.toBe(latest.verdict.approvalScope.scopeDigest);
    const silent = await check({ traversalId, run: { ...run, answer: null, unanswered: ["design"] } });
    expect(silent.named).toBeUndefined();
    expect(silent.record.mark?.hits.map(({ reason }) => reason)).toStrictEqual([
      "The security and design review is missing because the reviewer gave no valid answer for this change.",
    ]);
    const half = await check({ traversalId, run: { ...run, answer: objection, unanswered: ["design"] } });
    expect(marked(half)).toStrictEqual([
      ["review_objection", "unsure"],
      ["missing_review", "unanswered", "design"],
    ]);
    // A join after the review, or a refusal of the other reviewer, must not hide which review is missing.
    const lost = { ...run, answer: null, unanswered: ["design"] };
    const before = { ...lost, headRevision: merged };
    for (const [other, ...expected] of [
      [before, ["missing_review", "joined"], ["missing_review", "unanswered", "design"]],
      [{ ...lost, refusal }, ["missing_review", "spend_unknown"], ["missing_review", "unanswered", "design"]],
      [{ ...before, answer: earlier }, ["review_objection", "unsure"], ["missing_review", "unanswered", "design"]],
      [
        { ...run, headRevision: merged, answer: null },
        ["missing_review", "joined"],
        ["missing_review", "unanswered", "change"],
      ],
    ] as const) {
      const found = await check({ traversalId, run: other });
      expect(marked(found)).toStrictEqual(expected.map((hit) => [...hit]));
      expect(found.verdict.reviewAfterJoin).toBe(expected[0][1] === "joined" || undefined);
    }
  });

  // Why: a program's approval holds only for files it was told about, and the mark shows no more than fifty.
  it("the assessment keeps every file that the project's paths name", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!snapshot.critical) expect.unreachable();
    const files = Array.from({ length: 51 }, (_, index) => ({
      path: `infra/${index}`,
      change: "added" as const,
      after: "",
    }));
    snapshot.critical = { ...snapshot.critical, files: [...snapshot.critical.files, ...files], paths: ["infra/**"] };
    const verdict = await assess();
    const kept = store.records.get(verdict.assessmentRef);
    expect(kept?.facts?.projectPaths).toStrictEqual(files.map(({ path }) => path));
    if (kept?.mark?.hits.find(({ rule }) => rule === "project_path")?.subjectCount !== 51) expect.unreachable();
  });

  // Why: an agent may approve what isn't critical, so the approval must cover the very mark that said so.
  it("the mark is stored with the assessment and is part of what the approval covers", async () => {
    const { snapshot, assess, store } = await fixture();
    const { evidence } = snapshot;
    snapshot.evidence = evidence.map((item) => ({
      ...item,
      ref: { ...item.ref, labels: { ...item.ref.labels, sensitive: false, sSources: [] } },
    }));
    const marked = async () => {
      const verdict = await assess();
      if (verdict.variant !== "owner_required") expect.unreachable();
      const record = store.records.get(verdict.assessmentRef);
      if (!(record?.mark && record.bundle)) expect.unreachable();
      const item = record.bundle.items.find(({ ref }) => ref.kind === "critical_mark");
      expect(item?.digest).toBe(digest(JSON.parse(JSON.stringify(record.mark))));
      if (!(item && verdict.approvalScope.evidenceRefs.includes(item.ref.id))) expect.unreachable();
      expect(verdict.approvalScope.evidenceDigest).toBe(digest(JSON.parse(JSON.stringify(record.bundle))));
      return record.mark.hits.map(({ rule }) => rule);
    };
    expect(await marked()).toStrictEqual([]);
    if (!(snapshot.critical && snapshot.policy)) expect.unreachable();
    const { critical, policy } = snapshot;
    const changes: [Partial<ShipSnapshot>, string][] = [
      [{ critical: { ...critical, paths: ["src/**"] } }, "project_path"],
      [{ policy: { ...policy, oneWayPaths: ["src/**"] } }, "project_path"],
      [{ critical: { ...critical, files: [...critical.files, { path: "a.sql", change: "added" }] } }, "stored_data"],
      [{ critical: { ...critical, ownSources: [] } }, "open_finding"],
      [{ critical: { ...critical, ticketNamed: ["title: x"] } }, "private_text"],
      [{ critical: { ...critical, takenBack: true } }, "taken_back"],
      [{ critical: { ...critical, sentBack: "unread" } }, "sent_back"],
      [{ critical: { ...critical, sentBack: "look" } }, "look_again"],
      // A question still waiting for its owner must be covered by the same digest as the change.
      [{ critical: { ...critical, unanswered: ["ask"] } }, "open_question"],
      [{ critical: { ...critical, commands: [{ command: "pnpm test" }] } }, "ticket_command"],
      // The change itself is not private, but the evidence is.
      [{ evidence }, "private_text"],
    ];
    for (const [change, rule] of changes) {
      store.snapshot = { ...snapshot, ...change };
      expect(await marked()).toStrictEqual([rule]);
      expect(await assess()).toMatchObject({ variant: "owner_required" });
      expect("ownerLook" in (await assess())).toBe(rule === "look_again");
    }
  });

  // A correction can restore the first failed tree. Even then the approver must see the comparison.
  it("the first failure and the paths since it lead the approval mark, even for an empty comparison", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!snapshot.critical) expect.unreachable();
    const headRevision = "7".repeat(40);
    const names = Array.from({ length: 52 }, (_, i) => `file-${i}`);
    for (const paths of [names, []]) {
      snapshot.critical.afterRed = { headRevision, paths };
      const verdict = await assess();
      if (verdict.variant !== "owner_required") expect.unreachable();
      const record = store.records.get(verdict.assessmentRef);
      if (!(record?.mark && record.bundle)) expect.unreachable();
      const [first, next] = record.mark.hits;
      if (first?.rule !== "changed_after_red_check") expect.unreachable();
      if (!first.reason.includes(headRevision)) expect.unreachable();
      expect(first.subjects).toStrictEqual(paths.toSorted().slice(0, 50));
      expect(first.subjectCount).toBe(paths.length);
      if (next?.rule !== "private_text") expect.unreachable();
      const evidence = record.bundle.items.find(({ ref }) => ref.kind === "critical_mark");
      expect(evidence?.digest).toBe(digest(JSON.parse(JSON.stringify(record.mark))));
    }
  });

  // Why: a file that the rules never saw would pass as harmless.
  it("a change whose files were not all judged gets no approval", async () => {
    const { snapshot, assess, store } = await fixture();
    if (!snapshot.critical) expect.unreachable();
    for (const critical of [null, { ...snapshot.critical, files: [] }]) {
      store.snapshot = { ...snapshot, critical };
      const verdict = await assess();
      if (verdict.variant !== "failed") expect.unreachable();
      expect(store.records.get(verdict.assessmentRef)?.assessment.findings[0]?.subjects).toStrictEqual([
        "changedFiles",
      ]);
    }
  });

  // Why: a no of the owner must reach every later approval of the change. When a mark on the way is lost, nobody can tell.
  it("an earlier no is passed on, and a mark that can't be trusted leaves it unknown", async () => {
    const { store, assess } = await fixture();
    const verdict = await assess();
    const record = store.records.get(verdict.assessmentRef);
    if (!(verdict.variant === "owner_required" && record?.bundle && record.mark)) expect.unreachable();
    const { approvalScope: scope } = verdict;
    const { bundle } = record;
    const after = (
      mark: unknown,
      covered: unknown = mark,
      state: object = { tag: "voided", cause: "digest_changed" },
      more: readonly object[] = [],
      returned: readonly string[] = [],
    ) => {
      const items = bundle.items.map((item) =>
        item.ref.kind === "critical_mark"
          ? { ...item, digest: digest(JSON.parse(JSON.stringify(covered ?? null))) }
          : item,
      );
      const approval = Object.assign(Object.create(null), {
        state: { ...state, scope },
        bundle: { ...bundle, items: [...items, ...more] },
      });
      return takenBack(
        { approval: async () => approval, shipRecords: async () => [{ mark }] },
        scope.approvalId,
        returned,
      );
    };
    const none = { hits: [] };
    const no = { hits: [{ rule: "taken_back", reason: "No.", subjects: ["An earlier answer"], subjectCount: 1 }] };
    expect(await after(none)).toBe(false);
    expect(await after(no)).toBe(true);
    // What nobody could tell stays so. The next mark must not claim that the owner said no.
    const unsure = { hits: [{ ...no.hits[0], rule: "earlier_answer_unknown" }] };
    expect(await after(unsure)).toBe("unknown");
    // Older marks gave it the rule of a known no. Only their words tell.
    const words = "Nobody can tell whether you already said no to this change.";
    expect(await after({ hits: [{ ...no.hits[0], reason: words }] })).toBe("unknown");
    expect(await after(unsure, unsure, { tag: "denied" })).toBe(true);
    expect(await after(none, none, { tag: "denied" })).toBe(true);
    // Only a return for this exact denial isn't a refusal. It never clears history.
    const sentBack = (mark: unknown, covered = mark, state: object = { tag: "denied" }) =>
      after(mark, covered, state, [], [scope.approvalId]);
    expect(await sentBack(none)).toBe(false);
    expect(await sentBack(no)).toBe(true);
    expect(await sentBack(none, no)).toBe("unknown");
    expect(await sentBack(none, none, { tag: "voided", cause: "revoked" })).toBe(true);
    expect(await after(none, none, { tag: "denied" }, [], ["other"])).toBe(true);
    // Evidence that names two marks is damaged, and either could be the right one.
    const second = { variant: "other", digest: digest(no), ref: { kind: "critical_mark", id: "second" } };
    for (const lost of [
      after(undefined),
      after({ hits: "none" }),
      after(none, no),
      after(none, none, undefined, [second]),
    ])
      expect(await lost).toBe("unknown");
    expect(await takenBack({ approval: async () => null, shipRecords: async () => [] }, "gone")).toBe("unknown");
  });

  // Why: the pipeline gives up a join that it doesn't hear for 30 seconds, and a large repository takes minutes.
  it("a join that takes long shows every ten seconds that it is alive", async () => {
    const store = new Store();
    const began = Promise.withResolvers<void>();
    const end = Promise.withResolvers<void>();
    store.join = async () => {
      began.resolve();
      await end.promise;
      return { variant: "unmoved" };
    };
    const activity = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 }, { logger: temporalLog });
    jest.useFakeTimers();
    const answer = activity.run(() => store.run["gate.joinBase.v1"]({ ...stage, number: 1 }));
    await began.promise;
    for (let beat = 0; beat < 3; beat += 1) {
      const heard = once(activity, "heartbeat");
      jest.advanceTimersByTime(10_000);
      await heard;
    }
    end.resolve();
    expect(await answer).toStrictEqual({ variant: "unmoved" });
  });

  // Why: a ticket can pass the ship stage more than once. A join of an earlier pass is of work that was done again since.
  it("a pass ships its own last join, also after a review of it, and an earlier pass counts only for the number", async () => {
    const [from, before, now] = ["a", "b", "c"].map((digit) => digit.repeat(40));
    if (!(from && before && now)) expect.unreachable();
    const body = (number: number, traversalId: string, headRevision: string) => ({
      request: { traversalId, number },
      result: { variant: "joined" },
      joined: { from, previousBase: before, baseRevision: now, headRevision, mirror: `item.${number}` },
    });
    const unmoved = { request: { traversalId: "second", number: 4 }, result: { variant: "unmoved" } };
    const records: object[] = [body(3, "second", "3"), body(2, "second", "2"), unmoved, body(1, "first", "1")];
    const route = [
      { stageId: "implement", traversalId: "writer" },
      { stageId: "review", traversalId: "again" },
    ];
    const last = (traversalId: string) =>
      lastJoin(
        { item: async () => ({ route }), shipRecords: async (_kind, itemId) => (itemId === "item" ? records : []) },
        {
          itemId: "item",
          traversalId,
        },
      );
    if ((await last("second"))?.headRevision !== "3") expect.unreachable();
    if ((await last("first"))?.headRevision !== "1") expect.unreachable();
    expect(await last("third")).toBe(null);
    records.push(
      { ...body(5, "gone", "5"), writerTraversalId: "writer" },
      { ...body(6, "gone", "6"), writerTraversalId: "x" },
    );
    if ((await last("third"))?.headRevision !== "5") expect.unreachable();
  });

  // Why: the reason is the only place where status names the files, and it must stay a valid identifier for any name.
  it("a clash names its files as far as they fit", () => {
    expect(clashReason(["src/a.ts", "b c.md"])).toBe("base_clash:src_a.ts:b_c.md");
    const many = clashReason(Array.from({ length: 40 }, (_, at) => `packages/some/folder/file-${at}.ts`));
    expect(many).toMatch(/^base_clash:packages_some_folder_file-0\.ts:.*:and_\d+_more$/);
    for (const reason of [many, clashReason(["\u00e4", "x".repeat(300)]), clashReason(["../\n:evil"])])
      if (!validateId(reason)) expect.unreachable(reason);
  });

  it("watches only confirmed conflicts of the published head, without an approval or a new assessment", async () => {
    const { store, input, mergeStepId } = await fixture({ openPr: 17, expectedOldRevision: head });
    const check = () =>
      store.run["gate.outsideReview.v1"]({
        scope: input.scope,
        operationKey: input.operationKey,
        approvalId: "pending",
        mergeStepId,
      });
    for (const [headSha, mergeability, expected] of [
      [head, "calculating", "go_on"],
      [head, "behind", "go_on"],
      [base, "conflict", "go_on"],
      [head, "conflict", "conflict"],
    ] as const) {
      store.pr = { ok: true, value: { state: "open", headSha, mergeability } };
      expect(await check()).toBe(expected);
    }
    expect(store.records.size).toBe(0);
    expect(store.targets).toStrictEqual([]);
  });

  it("a strict queue keeps the critical review attached to the published head after the target advances", async () => {
    for (const situation of [
      "behind",
      "direct",
      "unreadable",
      "conflict",
      "rewrite",
      "timeout",
      "ancestry_timeout",
    ] as const) {
      const { snapshot, assess, store } = await fixture({ openPr: 17, expectedOldRevision: head });
      if (!(snapshot.critical && snapshot.summary)) expect.unreachable();
      snapshot.critical.paths = ["src/**"];
      const { diffDigest } = snapshot.summary;
      const runId = "review-1";
      if (!validateRunId(runId)) expect.unreachable();
      snapshot.reviewer = {
        traversalId: "reading",
        run: {
          runId,
          traversalId: "reading",
          headRevision: head,
          phase: "completed",
          answer: {
            schemaVersion: 1,
            headRevision: head,
            diffDigest,
            answer: "approve",
            summary: "Read.",
            reasons: [],
            lookedAt: [],
          },
        },
      };
      store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: head } };
      store.moveBase();
      store.pr = {
        ok: true,
        value: { state: "open", headSha: head, mergeability: situation === "conflict" ? "conflict" : "behind" },
      };
      store.queueRule = {
        ok: true,
        value: {
          requiresUpToDate: true,
          requiresMergeQueue:
            situation === "unreadable"
              ? { status: "unknown", reason: "missing_permission" }
              : situation === "timeout"
                ? { status: "unknown", reason: "timeout" }
                : situation !== "direct",
        },
      };
      store.includesBase = situation === "ancestry_timeout" ? null : situation !== "rewrite";
      if (situation === "timeout" || situation === "ancestry_timeout") {
        await expect(assess()).rejects.toMatchObject({ code: "host_unreadable" });
        continue;
      }
      const result = await assess();
      if (situation !== "behind") {
        expect(result).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
        continue;
      }
      if (result.variant !== "owner_required") expect.unreachable();
      if (result.approvalScope.steps[0]?.artifactRevision !== head) expect.unreachable();
      const record = store.records.get(result.assessmentRef);
      if (!record?.mark?.hits.some(({ rule }) => rule === "project_path")) expect.unreachable();
      if (record?.facts?.review !== "approve") expect.unreachable();
      if (!record?.bundle?.items.some(({ ref }) => ref.kind === "agent_review")) expect.unreachable();
    }
  });

  // Why: the queue can advance the branch but it cannot dispense with a real parent.
  it("a queued merge accepts another valid first parent", async () => {
    const { merge, accept } = await completed();
    merge.completion.queued = true;
    for (const firstParent of ["bad", merged, undefined]) {
      Object.assign(merge.completion, { firstParent });
      await expect(accept()).rejects.toMatchObject({ details: ["merge evidence"] });
    }
    merge.completion.firstParent = "9".repeat(40);
    if ((await accept()).target.revision !== merged) expect.unreachable();
  });

  it("accepts an outside merge of the approved commit, also onto a newer first parent", async () => {
    for (const firstParent of [base, "4".repeat(40)]) {
      const { merge, store, accept } = await outside();
      store.firstParent = firstParent;
      const revision = await accept();
      // No proof of the broker's: that tells it from a merge of the factory's own.
      expect(new Set(revision.evidenceRefs)).toStrictEqual(
        new Set([...merge.approval.scope.evidenceRefs, merge.assessment.assessmentId]),
      );
      if (revision.target.revision !== merged) expect.unreachable();
      expect(await accept()).toStrictEqual(revision);
    }
  });

  it("refuses an outside merge of another commit or branch, and a pull request that isn't merged", async () => {
    const { store, accept, value } = await outside();
    for (const [pr, reason] of [
      [{ ...value, headSha: "5".repeat(40) }, "pull request merged another commit"],
      [{ ...value, baseRef: "release" }, "pull request merged into another branch"],
      [{ state: "closed" as const }, "pull request is not merged"],
    ] as const) {
      store.pr = { ok: true, value: pr };
      await expect(accept()).rejects.toMatchObject({ code: "invalid_request", details: [reason] });
    }
    if (store.saved !== null) expect.unreachable();
  });

  it("once the factory tried to merge, no merge counts as an outside one", async () => {
    const { merge, store, accept } = await outside();
    merge.mergeTried = true;
    await expect(accept()).rejects.toMatchObject({
      code: "invalid_request",
      details: ["the factory tried to merge it itself"],
    });
    if (store.saved !== null) expect.unreachable();
  });

  for (const [change, reason] of [
    ["withdrawn", "approval"],
    ["sent", "the factory tried to merge it itself"],
  ] as const)
    it(`an outside merge is checked again when it is stored: ${change}`, async () => {
      const { merge, store, accept } = await outside();
      store.duringRead = () => {
        // Only the storing transaction sees it.
        const stored = structuredClone(merge);
        if (change === "sent") stored.mergeTried = true;
        else {
          if (!(stored.approval.tag === "approved")) expect.unreachable();
          stored.approval = { ...stored.approval, tag: "voided", cause: "revoked" };
        }
        store.stored = stored;
      };
      await expect(accept()).rejects.toMatchObject({ code: "invalid_request", details: [reason] });
      if (store.saved !== null) expect.unreachable();
    });

  it("a pending outside review request resumes dispatch without a host read", async () => {
    const { store, input } = await completed({ openPr: 7, expectedOldRevision: head });
    const observe = shipActivities(store, { liveFacts: async () => expect.unreachable() })["gate.outsideReview.v1"];
    expect(await observe(input)).toBe("go_on");
  });
});
