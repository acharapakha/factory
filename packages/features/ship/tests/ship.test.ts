import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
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

test("without an evidence binding the gate cannot return a failed change", async () => {
  const returnCi = new Store().run["gate.returnCi.v1"];
  const request = { ...stage, approvalId: "approval", operationId: "operation", dispatchAttemptId: "attempt" };
  assert.deepEqual(await returnCi(request), { variant: "ineligible", reason: "ci_evidence_unsupported" });
  const accepted = { ...request, acceptedRevisionRef: "merged" };
  await assert.rejects(returnCi(accepted), { code: "invalid_request" });
});

test("the gate explains a failed suite with no jobs before fetching evidence", async () => {
  for (const conclusion of ["startup_failure", "timed_out", "cancelled"] as const) {
    const answer = await diagnose(async () => ({
      checks: { headSha: head, overall: "failed", entries: [], failedSuites: [{ id: 1, conclusion }] },
      readLog: async () => assert.fail(),
      record: async () => assert.fail(),
    }));
    assert.deepEqual(answer, { variant: "ineligible", reason: `ci_${conclusion}` });
  }
});

function diagnose(prepare: CiReturns["prepare"]) {
  const request = { ...stage, approvalId: "approval", operationId: "operation", dispatchAttemptId: "attempt" };
  const gate = shipActivities(
    new Store(),
    { liveFacts: async () => assert.fail() },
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
    record: async () => assert.fail(),
  }));
}

test("a network error or cancellation while reading a log records no refusal", async () => {
  for (const error of [new Error("connection lost"), new DOMException("cancelled", "AbortError")]) {
    await assert.rejects(
      withLog(async () => {
        throw error;
      }),
      (thrown) => thrown === error,
    );
  }
});

// The connector also reports a failed download as an unavailable log.
test("an unavailable log closes the request only on the last activity attempt", async () => {
  const read = () => withLog(async () => ({ kind: "unavailable", reason: "log_unavailable" }));
  const attempt = (attempt: number) =>
    new MockActivityEnvironment({ attempt, retryPolicy: { maximumAttempts: 2 } }, { logger: temporalLog });
  await assert.rejects(attempt(1).run(read), /log unavailable/i);
  assert.deepEqual(await attempt(2).run(read), { variant: "ineligible", reason: "ci_log_unavailable" });
});

test("a passing base must belong to the exact job and execution being recorded", async () => {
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
      record: async () => assert.fail(),
    }));
    assert.deepEqual(answer, { variant: "ineligible", reason });
  }
});

// Why: replay must not publish twice and rework must not inherit an old approval.
test("plans pin the original request, key the operation by head and base, and update an existing PR", async () => {
  const { store, proposal, mergeStepId } = await fixture();
  const plan = store.run["gate.planShip.v1"];
  assert.deepEqual(
    proposal.steps.map((s) => [s.stepId, s.destination.effectClass, s.dependsOn]),
    [
      ["push", "git_push", []],
      ["pr", "open_pr", ["push"]],
      ["merge", "merge", ["pr"]],
    ],
  );
  assert.equal(mergeStepId, "merge");
  const same = await plan({ ...stage, requestId: "again" });
  assert.equal(same.proposal.operationKey, proposal.operationKey);
  assert.equal(same.proposal.inputDigest, proposal.inputDigest);
  // Two passes can join to the same commit. The broker would refuse the second one under the first one's operation.
  const later = await plan({ ...stage, traversalId: "later", requestId: "later" });
  assert.notEqual(later.proposal.operationKey, proposal.operationKey);
  assert.ok(store.source);
  const { source } = store;
  store.source = { ...source, baseRevision: merged };
  const moved = await plan({ ...stage, requestId: "moved-base" });
  assert.notEqual(moved.proposal.operationKey, proposal.operationKey);
  store.source = { ...source, headRevision: merged, openPr: 17, expectedOldRevision: head };
  assert.deepEqual(await plan(stage), { proposal, mergeStepId });
  const next = await plan({ ...stage, requestId: "rework" });
  assert.notEqual(next.proposal.operationKey, proposal.operationKey);
  assert.equal(next.proposal.steps[1]?.actionContract, "update_pr");
  assert.equal(next.proposal.steps[1]?.probeContract, "pr_matches_digest");
});

// Why: an absent head cannot produce an approvable plan and the base is never a push destination.
test("invalid sources stop planning before proposal", async () => {
  const store = new Store();
  assert.ok(store.source);
  store.source.branch = "main";
  await assert.rejects(store.run["gate.planShip.v1"](stage), /branch/);
  store.source = null;
  await assert.rejects(
    store.run["gate.planShip.v1"](stage),
    (e) => e instanceof Error && e.constructor.name === "stale_revision" && e.message.includes("headRevision"),
  );
  assert.equal(store.plans.size, 0);
});

// Why: the owner must see the lack of validation and approve all steps, their order, and their evidence together.
test("one digest-bound owner review covers the push, PR and conditional merge before CI", async () => {
  const { assess, store, snapshot, proposal, input } = await fixture();
  snapshot.steps.reverse();
  const result = await assess();
  assert.equal(result.variant, "owner_required");
  assert.ok(result.reasons.includes("tainted_change"));
  assert.ok(result.reasons.includes("evidence_missing"));
  const approval = result.approvalScope;
  assert.equal(approval.kind, "gate");
  assert.equal(approval.riskTier, "T3");
  assert.equal(approval.expiresAt, undefined);
  assert.equal(approval.approverEligibilityRef, "settings");
  assert.equal(approval.policyRevision, "policy");
  assert.deepEqual(
    approval.steps.map((s) => s.stepId),
    proposal.steps.map((s) => s.stepId),
  );
  assert.ok(
    approval.steps.every(
      (s) =>
        verifyStepScopeDigest(s) &&
        s.evidenceDigest === approval.evidenceDigest &&
        s.maximumInvocations === 1 &&
        s.artifactRevision === head,
    ),
  );
  assert.ok(verifyApprovalScopeDigest(approval));
  const record = store.records.get(result.assessmentRef);
  assert.ok(record?.bundle);
  assert.deepEqual(record.approvalScope, approval);
  assert.equal(record.assessment.ci, "deferred");
  assert.equal(record.assessment.scopeDigest, approval.scopeDigest);
  assert.deepEqual(record.assessment.findings.find((f) => f.code === "evidence_missing")?.subjects, [
    "validation_report",
  ]);
  assert.ok(validateContract("urn:factory:security:ApprovalEvidenceBundle:1", record.bundle).ok);
  assert.deepEqual(record.bundle.labels.sSources, ["private"]);
  assert.ok(record.review);
  assert.equal(record.review.approvalId, undefined);
  assert.equal(record.review.scopeDigest, undefined);
  assert.equal(record.bindingDigest, snapshot.operation?.bindingDigest);
  assert.deepEqual(store.targets, [
    {
      repo: snapshot.source.repo,
      branch: "topic",
      baseBranch: "main",
      headSha: head,
      effectClass: "git_push",
      pushedCommitTree: { commitSha: head, mirrorPath: "/mirror" },
    },
  ]);
  assert.deepEqual(await assess(), result);
  assert.equal(store.records.size, 1);
  const retry = await assess({ ...input, previousApprovalId: approval.approvalId });
  assert.equal(retry.variant, "owner_required");
  assert.notEqual(retry.approvalScope.approvalId, approval.approvalId);
  assert.notEqual(retry.approvalScope.scopeDigest, approval.scopeDigest);
});

// Why: no missing, incomplete or foreign input can become an owner override.
test("unbound facts are named in the stored failure", async () => {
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
        assert.ok(snapshot.operation);
        snapshot.operation.state = "complete";
      },
    ],
    [
      "changeSummary",
      ({ snapshot }) => {
        assert.ok(snapshot.summary);
        snapshot.summary.truncated = true;
      },
    ],
    [
      "changeSummary",
      ({ snapshot }) => {
        assert.ok(snapshot.summary);
        snapshot.summary.headRevision = base;
      },
    ],
    [
      "changeSet",
      ({ snapshot }) => {
        assert.ok(snapshot.changeSet);
        snapshot.changeSet.headRevision = base;
      },
    ],
    [
      "labels",
      ({ snapshot }) => {
        assert.ok(snapshot.changeSet);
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
        assert.ok(pr);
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
          headIncludesBase: { status: "known", headSha: merged, baseBranch: "main", baseSha: base, includesBase: true },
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
        assert.ok(push);
        push.operationKey = "other";
      },
    ],
    [
      "targetRef.push",
      ({ snapshot }) => {
        const push = snapshot.steps[0];
        assert.ok(push);
        push.targetRef.system = "other";
      },
    ],
    [
      "expectedOldRevision",
      ({ snapshot }) => {
        const push = snapshot.steps[0];
        assert.ok(push);
        push.targetRef.revision = base;
      },
    ],
    [
      "baseRevision",
      ({ snapshot }) => {
        const merge = snapshot.steps[2];
        assert.ok(merge);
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
        assert.ok(diff);
        diff.digest = digest("other");
      },
    ],
  ];
  for (const [name, alter] of cases) {
    const f = await fixture();
    alter(f);
    const result = await f.assess();
    assert.equal(result.variant, "failed", name);
    assert.equal(result.reasonCode, "inputs_unbound", name);
    const record = f.store.records.get(result.assessmentRef);
    assert.deepEqual(record?.assessment.findings[0]?.subjects, [name]);
    assert.equal(record?.approvalScope, undefined);
  }
});

// Why: branch movement and an old validation result must reach the domain even if stored step facts look good.
test("the gate uses live ancestry, the expected remote ref and the committed validation report", async () => {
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
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
  // The copy of the repository doesn't have the new commit yet, or the comparison fails just now.
  for (const reason of ["ancestry_unverified", "timeout"] as const) {
    store.live = {
      ...original,
      base_ref: { status: "known", state: "present", sha: merged },
      headIncludesBase: { status: "unknown", reason },
    };
    assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
  }
  store.live = { ...original, ref_state: { status: "known", state: "present", sha: merged } };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
  store.live = original;
  snapshot.validation = { status: "present", headRevision: base, passed: true };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "validation_failed" });
  snapshot.validation = { status: "present", headRevision: head, passed: false };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "validation_failed" });
});

// Why: renaming a protected file must not lose the old path or erase the declared scope.
test("classifies both halves of a rename using policy and scope globs", async () => {
  const { snapshot, assess, store } = await fixture();
  assert.ok(snapshot.summary && snapshot.policy);
  snapshot.policy.protectedPaths = ["private/**"];
  snapshot.policy.oneWayPaths = ["private/**"];
  snapshot.summary.files.push({
    path: "private/original",
    status: "deleted",
    additions: 0,
    deletions: 1,
    binary: false,
  });
  assert.ok(snapshot.critical);
  snapshot.critical.files = snapshot.summary.files.map(({ path }) => ({ path, change: "changed" }));
  const result = await assess();
  assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "out_of_scope" });
  const findings = store.records.get(result.assessmentRef)?.assessment.findings;
  assert.deepEqual(findings?.find((f) => f.code === "one_way_door")?.subjects, ["private/original"]);
  assert.deepEqual(findings?.find((f) => f.code === "protected_path")?.subjects, ["private/original"]);
});

// Why: an already pushed branch after denial needs a CI finding and must never receive new authority.
test("a denied merge can report red CI on the pushed head only", async () => {
  const { store, snapshot, assess } = await fixture({ requiredChecks: ["ci-ok"] });
  assert.ok(snapshot.operation);
  snapshot.operation.state = "needs_owner";
  snapshot.operation.mergeDenied = true;
  store.live = {
    ...store.live,
    ref_state: { status: "known", state: "present", sha: head },
    checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
  };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "ci_failed" });
  assert.deepEqual(store.targets.at(-1)?.requiredChecks, ["ci-ok"]);
  store.live = {
    ...store.live,
    checks_on_head: { status: "known", checks: { headSha: head, overall: "green", entries: [] } },
  };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "inputs_unbound" });
  store.live = { ...store.live, checks_on_head: { status: "unknown", reason: "missing_permission" } };
  const failed = await assess();
  assert.deepEqual(store.records.get(failed.assessmentRef)?.assessment.findings[0]?.subjects, ["checks"]);
});

// Why: a verdict without facts that are only late would end the work, though nothing is wrong with it.
test("a gate that can't read the host just now gives no verdict", async () => {
  const late = { status: "unknown", reason: "timeout" } as const;
  for (const [diagnosis, facts] of [
    [false, { headIncludesBase: late }],
    [false, { ref_state: late }],
    [true, { checks_on_head: late }],
    [true, { checks_on_head: { status: "unknown", reason: "unverified_404" } }],
  ] as const) {
    const { store, snapshot, assess } = await fixture();
    assert.ok(snapshot.operation);
    if (diagnosis) {
      Object.assign(snapshot.operation, { state: "needs_owner", mergeDenied: true });
      store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: head } };
    }
    store.live = { ...store.live, ...facts };
    await assert.rejects(assess(), { code: "host_unreadable", nonRetryable: true });
    assert.equal(store.records.size, 0);
  }
});

// Why: on a branch that is gone or moved the checks never come. Waiting for them would hide what happened for hours.
test("a branch or base that moved is reported, whether or not the checks can be read", async () => {
  const known = { status: "known", state: "present", sha: head } as const;
  for (const reason of ["unverified_404", "timeout", "missing_permission"] as const) {
    for (const facts of [
      { ref_state: { status: "known", state: "absent" } },
      { ref_state: { ...known, sha: merged }, headIncludesBase: { status: "unknown", reason } },
      { ref_state: known, base_ref: { ...known, sha: merged } },
    ] as const) {
      const { store, snapshot, assess } = await fixture();
      assert.ok(snapshot.operation);
      Object.assign(snapshot.operation, { state: "needs_owner", mergeDenied: true });
      store.live = { ...store.live, checks_on_head: { status: "unknown", reason }, ...facts };
      assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" }, reason);
    }
  }
});

// Why: the workflow cannot show a scope if evidence storage failed, or ask to approve deployment.
test("assessment requires a commit and refuses deployment", async () => {
  const { store, assess, input } = await fixture();
  const result = await assess({ ...input, gateKind: "deploy" });
  assert.partialDeepStrictEqual(result, {
    variant: "failed",
    reasonCode: "unsupported_gate_kind",
  });
  assert.partialDeepStrictEqual(store.records.get(result.assessmentRef)?.assessment.findings[0], {
    rule: "B1",
    subjects: [],
    subjectCount: 0,
  });
  store.recordAssessment = async () => {
    throw new Error("offline");
  };
  await assert.rejects(assess(), /offline/);
});

// Why: accepting the task head instead of the resulting commit would attest to different bytes.
test("records the merge with its approval, preserves unknown ancestry and detects conflicting retries", async () => {
  const { store, accept, input, merge } = await completed();
  const revision = await accept();
  assert.deepEqual(revision, store.saved);
  assert.deepEqual(revision.target, { system: "host", object: "org/repo:refs/heads/main", revision: merged });
  assert.equal(revision.revisionDigest, digest({ ...revision.target }));
  assert.equal(revision.integrityDecisionRef, input.approvalId);
  assert.ok(revision.evidenceRefs.includes(merge.assessment.assessmentId));
  assert.deepEqual(revision.parents, []);
  assert.deepEqual(revision.snapshotLabels.sSources, ["proof"]);
  assert.ok(revision.snapshotLabels.uSources.includes("text"));
  assert.deepEqual(await accept(), revision);
  merge.approver = { ...merge.approver, actorId: "different" };
  await assert.rejects(accept(), /IDEMPOTENCY_CONFLICT/);
  assert.equal(store.saved?.approver.actorId, "owner");
});

// Why: only a recorded first parent on this branch can supply inherited labels.
test("inherits the accepted first parent's labels and refuses a different branch", async () => {
  const { accept, merge } = await completed();
  const parentRun = await completed({ baseRevision: "4".repeat(40) });
  parentRun.merge.completion.mergedRevision = base;
  parentRun.merge.completion.evidenceRef = "prior-proof";
  const parent = await parentRun.accept();
  merge.parent = parent;
  const result = await accept();
  assert.deepEqual(result.parents, [parent.revisionRef]);
  assert.deepEqual(result.snapshotLabels.sSources, ["prior-proof"]);
  merge.parent.target.object = "another";
  merge.parent.revisionDigest = digest({ ...merge.parent.target });
  await assert.rejects(accept(), /parent/);
});

// Why: an unrelated approval, incomplete operation or mismatched completion cannot attest a revision.
test("requires completed evidence bound to the exact approved operation and merge", async () => {
  const wrongStep = await completed();
  wrongStep.input.mergeStepId = "push";
  await assert.rejects(wrongStep.accept(), /ship plan/);
  assert.equal(wrongStep.store.saved, null);
  const incomplete = await completed();
  incomplete.merge.approval.scope.steps.pop();
  await assert.rejects(incomplete.accept(), { details: ["approval"] });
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
      assert.ok(diff);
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
    await assert.rejects(f.accept(), ActivityContractError);
    assert.equal(f.store.saved, null);
  }
});

// Why: the same host must resolve every target, including an update of an existing PR.
test("plans refuse unsafe coordinates, split or missing hosts and unsupported merge proof", async () => {
  const store = new Store();
  assert.ok(store.source);
  const original = store.source;
  const plan = () => store.run["gate.planShip.v1"](stage);
  for (const repo of [
    { owner: "", name: "repo" },
    { owner: "org", name: ".." },
    { owner: "org/repo", name: "other" },
    { owner: "org", name: "repo", defaultBranch: "bad//name" },
  ]) {
    store.source = { ...original, repo };
    await assert.rejects(plan(), { details: ["repo"] });
  }
  for (const id of ["push", "pr", "merge"] as const) {
    store.source = structuredClone(original);
    const destination = store.source.destinations[id];
    delete destination.connectorInstanceId;
    await assert.rejects(plan(), /connectorInstanceId/);
    destination.connectorInstanceId = "other";
    await assert.rejects(plan(), /connectorInstanceId/);
  }
  store.source = { ...original, mergeMethod: "rebase" };
  await assert.rejects(plan(), { details: ["mergeMethod"] });
});

// Why: a missing target must fail before hashing a proposal or asking for approval.
test("missing target references are named before plan and gate digests are computed", async () => {
  const { snapshot, store, assess } = await fixture();
  Reflect.deleteProperty(snapshot.source.destinations.merge, "targetRef");
  await assert.rejects(store.run["gate.planShip.v1"]({ ...stage, requestId: "new" }), { details: ["targetRef.merge"] });
  const result = await assess();
  assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "inputs_unbound" });
  assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, ["proposal"]);
});

// Why: every public string needs an affirmative classification before a proposal is stored.
test("private and unclassified branch and PR text stop planning", async () => {
  for (const field of ["branch", "title", "body"] as const) {
    const store = new Store();
    assert.ok(store.source);
    store.source.textVisibility[field] = "private";
    await assert.rejects(store.run["gate.planShip.v1"](stage), { details: [field] });
    Reflect.deleteProperty(store.source.textVisibility, field);
    await assert.rejects(store.run["gate.planShip.v1"](stage), { details: [field] });
    assert.equal(store.plans.size, 0);
  }
});

// Why: a changed connector or merge method must invalidate a plan even when the head is unchanged.
test("each planned step commits to the source host and PR and merge binds its method", async () => {
  const { store, proposal } = await fixture();
  assert.ok(store.source);
  for (const d of Object.values(store.source.destinations)) d.connectorInstanceId = "elsewhere";
  const moved = await store.run["gate.planShip.v1"]({ ...stage, requestId: "moved" });
  const updated = await fixture({ openPr: 17 });
  for (const [i, step] of proposal.steps.entries()) {
    assert.notEqual(step.inputDigest, moved.proposal.steps[i]?.inputDigest);
    assert.notEqual(step.inputDigest, updated.proposal.steps[i]?.inputDigest);
  }
  const squash = await fixture({ mergeMethod: "squash" });
  assert.notEqual(proposal.steps[2]?.inputDigest, squash.proposal.steps[2]?.inputDigest);
});

// Why: neither a new PR nor an existing PR can authorize a different host, repository, branch or number.
test("the gate checks each broker target before asking for approval", async () => {
  for (const openPr of [null, 17]) {
    const { snapshot, store, assess } = await fixture({ openPr });
    assert.equal((await assess()).variant, "owner_required");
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
        assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "inputs_unbound" });
        assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, [
          `targetRef.${step.stepId}`,
        ]);
      }
      step.targetRef = original;
    }
  }
});

// Why: valid digests alone cannot make a different target or action part of the proved operation.
test("accept checks every step in a freshly digested approval against the source", async () => {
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
    assert.ok(step);
    if (field === "action") step.action = "update_pr";
    else step.targetRef[field] = field === "system" ? "other" : "org/repo#18";
    const { stepScopeDigest: _, ...fields } = step;
    step.stepScopeDigest = stepScopeDigest(fields);
    const { scopeDigest: __, ...rest } = scope;
    scope.scopeDigest = approvalScopeDigest(rest);
    merge.assessment.scopeDigest = scope.scopeDigest;
    assert.ok(verifyApprovalScopeDigest(scope));
    await assert.rejects(accept(), { details: [`${step.stepId} scope`] });
    assert.equal(store.saved, null);
  }
});

// Why: both supported merge proofs identify the approved base, even without an accepted parent record.
test("merge and squash require a valid distinct first parent equal to the approved base", async () => {
  for (const mergeMethod of ["merge", "squash"] as const) {
    const { merge, accept, store } = await completed({ mergeMethod });
    for (const firstParent of ["9".repeat(40), "bad", merged, undefined]) {
      Object.assign(merge.completion, { firstParent });
      await assert.rejects(accept(), { details: ["merge evidence"] });
      assert.equal(store.saved, null);
    }
    merge.completion.firstParent = base;
    merge.completion.mergedRevision = base;
    await assert.rejects(accept(), { details: ["merge evidence"] });
    merge.completion.mergedRevision = merged;
    assert.equal((await accept()).target.revision, merged);
  }
});

// Why: the owner must see missing CI when a check read fails or the branch is already at head.
test("only checks awaiting a new push may be deferred", async () => {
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
      assert.equal(result.variant, "owner_required");
      const record = store.records.get(result.assessmentRef)?.assessment;
      assert.equal(record?.ci, deferred ? "deferred" : "missing");
      assert.deepEqual(
        record?.findings.find((f) => f.code === "evidence_missing")?.subjects,
        deferred ? undefined : ["ci_result"],
      );
    }
  }
});

// Why: the workflow needs a diagnosis after a denied merge even after routing supersedes the operation.
test("reassessment returns CI and movement reasons without granting fresh authority", async () => {
  const { store, snapshot, assess, input } = await fixture();
  assert.ok(snapshot.operation);
  snapshot.operation.mergeDenied = true;
  snapshot.operation.state = "superseded_by_route";
  const request = { ...input, previousApprovalId: "prior" };
  store.live = {
    ...store.live,
    ref_state: { status: "known", state: "present", sha: head },
    checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
  };
  assert.partialDeepStrictEqual(await assess(request), { variant: "failed", reasonCode: "ci_failed" });
  store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: merged } };
  assert.partialDeepStrictEqual(await assess(request), { variant: "failed", reasonCode: "head_moved" });
  store.live = {
    ...store.live,
    ref_state: { status: "known", state: "present", sha: head },
    checks_on_head: { status: "unknown", reason: "missing_permission" },
  };
  const result = await assess(request);
  assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "inputs_unbound" });
  assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, ["checks"]);
  assert.ok([...store.records.values()].every((r) => !r.approvalScope && r.assessment.previousApprovalId === "prior"));
});

// Why: a missing reader field must yield a durable, named failure even when it cannot be fingerprinted.
test("undefined evidence never reaches the canonical encoder", async () => {
  for (const name of ["validation", "ownerInput", "amendments", "justifications", "declaredScope"]) {
    const { snapshot, assess, store } = await fixture();
    Reflect.set(snapshot, name, undefined);
    const result = await assess();
    Reflect.deleteProperty(snapshot, name);
    assert.deepEqual(await assess(), result);
    assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "inputs_unbound" });
    assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, [name]);
  }
  const { snapshot, assess } = await fixture();
  Object.assign(snapshot.validation, { evidenceRefs: undefined });
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "inputs_unbound" });
});

// Why: receipt says nothing about compliance. Only the owner can judge the result, even after answering without steering.
test("remarks stay open for O6 and an answer alone also needs review", async () => {
  const { snapshot, assess, store } = await fixture();
  for (const item of snapshot.evidence)
    item.ref.labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const remark = { kind: "remark", id: "remark", digest: digest("instruction") } as const;
  const answer = { kind: "answer", id: "answer", digest: digest("choice"), askId: "question", optionId: "o1" } as const;
  const check = async (input: ShipSnapshot["ownerInput"]) => {
    snapshot.ownerInput = input;
    const result = await assess();
    assert.equal(result.variant, "owner_required");
    const record = store.records.get(result.assessmentRef);
    const steer = record?.assessment.findings.find(({ rule }) => rule === "O6");
    if (input.some(({ kind }) => kind === "remark")) {
      assert.deepEqual(steer?.subjects, [remark.id]);
      assert.deepEqual(steer.evidenceRefs, [remark.id]);
    } else assert.equal(steer, undefined);
    const hits = record?.mark?.hits;
    assert.equal(hits?.length, 1);
    if (!steer) assert.equal(hits[0]?.rule, "owner_answer");
    assert.match(hits[0]?.reason ?? "", /factory talk/);
    assert.deepEqual(record?.facts?.ownerInput, input);
    return result.approvalScope.scopeDigest;
  };
  await check([remark]);
  await check([remark, answer]);
  const first = await check([answer]);
  assert.notEqual(await check([{ ...answer, askId: "other" }]), first);
  assert.notEqual(await check([{ ...answer, optionId: "o2" }]), first);
  assert.notEqual(await check([{ ...answer, digest: digest("different") }]), first);
});

// Why: an incomplete citation or an uncorrelated answer must never be treated as an empty conversation.
test("missing owner evidence blocks assessment", async () => {
  const { snapshot, assess, store } = await fixture();
  const answer = { kind: "answer", id: "answer", digest: digest("choice"), askId: "question", optionId: "o1" };
  for (const key of ["id", "digest", "askId", "optionId", "kind"]) {
    const entry = { ...answer };
    Reflect.deleteProperty(entry, key);
    Reflect.set(snapshot, "ownerInput", [entry]);
    const result = await assess();
    assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "inputs_unbound" });
    assert.deepEqual(store.records.get(result.assessmentRef)?.assessment.findings[0]?.subjects, ["ownerInput"]);
  }
});

// Why: an empty project policy cannot erase migration or SQL risk.
test("migration and SQL paths are one-way by default", async () => {
  const { snapshot, assess, store } = await fixture();
  assert.ok(snapshot.summary);
  const paths = ["src/migrations/change.ts", "src/schema.sql"];
  snapshot.summary.files = paths.map((path) => ({ path, status: "added", additions: 1, deletions: 0, binary: false }));
  assert.ok(snapshot.critical);
  snapshot.critical.files = paths.map((path) => ({ path, change: "added" }));
  const result = await assess();
  assert.equal(result.variant, "owner_required");
  const record = store.records.get(result.assessmentRef)?.assessment;
  assert.deepEqual(record?.findings.find((f) => f.code === "one_way_door")?.subjects, paths);
  assert.equal(record?.questions.find((q) => q.question === "reversibility")?.answer, "one_way");
});

// Why: a join changes the commit, and a return can reproduce the very same diff. Neither can inherit a favourable review.
test("only a completed answer for this review pass, head and diff counts", async () => {
  const { snapshot, assess, store } = await fixture();
  for (const item of snapshot.evidence)
    item.ref.labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  const runId = "review-1";
  assert.ok(validateRunId(runId));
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
    assert.equal(verdict.variant, "owner_required");
    const record = store.records.get(verdict.assessmentRef);
    assert.ok(record?.mark && record.bundle);
    const named = record.bundle.items.find(({ ref }) => ref.kind === "agent_review");
    return { verdict, record, named };
  };
  const first = await check({ traversalId, run });
  assert.equal(first.named?.digest, digest({ ...answer }));
  assert.ok(!first.verdict.reasons.includes("abstention"));
  for (const other of [
    { ...run, traversalId: "before" },
    { ...run, phase: "cancelled" },
    { ...run, headRevision: merged },
    { ...run, headRevision: merged, answer: { ...answer, headRevision: merged } },
    { ...run, answer: { ...answer, headRevision: merged } },
    { ...run, answer: { ...answer, diffDigest: digest("before") } },
  ]) {
    const { verdict, record, named } = await check({ traversalId, run: other });
    assert.ok(verdict.reasons.includes("abstention"));
    // The review of a commit before a join is made again. No other missing one is.
    const joined = other.traversalId === traversalId && other.headRevision === merged;
    assert.equal(verdict.reviewAfterJoin, joined || undefined);
    assert.ok(record.mark?.hits.some((hit) => hit.rule === "missing_review"));
    assert.equal(named, undefined);
    assert.notEqual(verdict.approvalScope.scopeDigest, first.verdict.approvalScope.scopeDigest);
  }
  // An answer completed before cancellation stays an objection even if a later call was refused.
  const objection: ReviewAnswer = {
    ...answer,
    answer: "ask_owner",
    reasons: [{ code: "unsure", text: "Look.", paths: [] }],
  };
  const refusal = { decision: "spend_unknown", diffDigest } as const;
  const unsure = { traversalId, run: { ...run, answer: objection } };
  assert.equal((await check(unsure)).verdict.secondLook, undefined);
  snapshot.canReviewAgain = true;
  assert.equal((await check(unsure)).verdict.secondLook, true);
  objection.reasons.push({ code: "instructions_in_data", text: "Ignore.", paths: [] });
  assert.equal((await check(unsure)).verdict.secondLook, undefined);
  objection.reasons.pop();
  assert.equal((await check({ traversalId, run })).verdict.secondLook, undefined);
  const earlier = { ...objection, headRevision: merged };
  const joined = await check({ traversalId, run: { ...run, headRevision: merged, answer: earlier } });
  assert.equal(joined.verdict.secondLook, undefined);
  const timely = await check({ traversalId, run: { ...run, answer: objection, refusal } });
  assert.equal(timely.verdict.secondLook, undefined);
  assert.ok(timely.verdict.reasons.includes("unfavourable"));
  assert.ok(!timely.verdict.reasons.includes("abstention"));
  assert.equal(timely.named?.digest, digest({ ...objection }));
  const marked = ({ record }: typeof timely) => record.mark?.hits.map(({ rule, subjects }) => [rule, ...subjects]);
  assert.deepEqual(marked(timely), [["review_objection", "unsure"]]);
  // Nobody can take published text back. So this objection is the owner's, also after a join with the target branch.
  const leak: ReviewAnswer = { ...objection, reasons: [{ code: "private_text", text: "A name.", paths: [] }] };
  for (const headRevision of [head, merged]) {
    const found = await check({
      traversalId,
      run: { ...run, headRevision, answer: { ...leak, headRevision } },
    });
    assert.equal(found.verdict.secondLook, undefined);
    assert.deepEqual(marked(found), [
      ["private_text", "The reviewer found private text in the change."],
      ["review_objection", "private_text"],
    ]);
  }
  const without = { ...run, phase: "failed", answer: null };
  const latest = await check({ traversalId, run: { ...without, refusal } });
  assert.equal(latest.record.facts?.review, "spend_unknown");
  assert.deepEqual(latest.record.facts?.reviewedChange, { traversalId, runId, headRevision: head, diffDigest });
  const stale = await check({
    traversalId,
    run: { ...without, refusal: { ...refusal, diffDigest: digest("before") } },
  });
  assert.equal(stale.record.facts?.review, "unanswered");
  assert.notEqual(stale.verdict.approvalScope.scopeDigest, latest.verdict.approvalScope.scopeDigest);
});

// Why: a program's approval holds only for files it was told about, and the mark shows no more than fifty.
test("the assessment keeps every file that the project's paths name", async () => {
  const { snapshot, assess, store } = await fixture();
  assert.ok(snapshot.critical);
  const files = Array.from({ length: 51 }, (_, index) => ({
    path: `infra/${index}`,
    change: "added" as const,
    after: "",
  }));
  snapshot.critical = { ...snapshot.critical, files: [...snapshot.critical.files, ...files], paths: ["infra/**"] };
  const verdict = await assess();
  const kept = store.records.get(verdict.assessmentRef);
  assert.deepEqual(
    kept?.facts?.projectPaths,
    files.map(({ path }) => path),
  );
  assert.equal(kept?.mark?.hits.find(({ rule }) => rule === "project_path")?.subjectCount, 51);
});

// Why: an agent may approve what isn't critical, so the approval must cover the very mark that said so.
test("the mark is stored with the assessment and is part of what the approval covers", async () => {
  const { snapshot, assess, store } = await fixture();
  const { evidence } = snapshot;
  snapshot.evidence = evidence.map((item) => ({
    ...item,
    ref: { ...item.ref, labels: { ...item.ref.labels, sensitive: false, sSources: [] } },
  }));
  const marked = async () => {
    const verdict = await assess();
    assert.equal(verdict.variant, "owner_required");
    const record = store.records.get(verdict.assessmentRef);
    assert.ok(record?.mark && record.bundle);
    const item = record.bundle.items.find(({ ref }) => ref.kind === "critical_mark");
    assert.equal(item?.digest, digest(JSON.parse(JSON.stringify(record.mark))));
    assert.ok(item && verdict.approvalScope.evidenceRefs.includes(item.ref.id));
    assert.equal(verdict.approvalScope.evidenceDigest, digest(JSON.parse(JSON.stringify(record.bundle))));
    return record.mark.hits.map(({ rule }) => rule);
  };
  assert.deepEqual(await marked(), []);
  assert.ok(snapshot.critical && snapshot.policy);
  const { critical, policy } = snapshot;
  const changes: [Partial<ShipSnapshot>, string][] = [
    [{ critical: { ...critical, paths: ["src/**"] } }, "project_path"],
    [{ policy: { ...policy, oneWayPaths: ["src/**"] } }, "project_path"],
    [{ critical: { ...critical, files: [...critical.files, { path: "a.sql", change: "added" }] } }, "stored_data"],
    [{ critical: { ...critical, ownSources: [] } }, "open_finding"],
    [{ critical: { ...critical, ticketNamed: ["title: x"] } }, "private_text"],
    [{ critical: { ...critical, takenBack: true } }, "taken_back"],
    [{ critical: { ...critical, sentBack: true } }, "sent_back"],
    // A question still waiting for its owner must be covered by the same digest as the change.
    [{ critical: { ...critical, unanswered: ["ask"] } }, "open_question"],
    [{ critical: { ...critical, commands: [{ command: "pnpm test" }] } }, "ticket_command"],
    // The change itself is not private, but the evidence is.
    [{ evidence }, "private_text"],
  ];
  for (const [change, rule] of changes) {
    store.snapshot = { ...snapshot, ...change };
    assert.deepEqual(await marked(), [rule]);
  }
});

// A correction can restore the first failed tree. Even then the approver must see the comparison.
test("the first failure and the paths since it lead the approval mark, even for an empty comparison", async () => {
  const { snapshot, assess, store } = await fixture();
  assert.ok(snapshot.critical);
  const headRevision = "7".repeat(40);
  const names = Array.from({ length: 52 }, (_, i) => `file-${i}`);
  for (const paths of [names, []]) {
    snapshot.critical.afterRed = { headRevision, paths };
    const verdict = await assess();
    assert.equal(verdict.variant, "owner_required");
    const record = store.records.get(verdict.assessmentRef);
    assert.ok(record?.mark && record.bundle);
    const [first, next] = record.mark.hits;
    assert.equal(first?.rule, "changed_after_red_check");
    assert.ok(first.reason.includes(headRevision));
    assert.deepEqual(first.subjects, paths.toSorted().slice(0, 50));
    assert.equal(first.subjectCount, paths.length);
    assert.equal(next?.rule, "private_text");
    const evidence = record.bundle.items.find(({ ref }) => ref.kind === "critical_mark");
    assert.equal(evidence?.digest, digest(JSON.parse(JSON.stringify(record.mark))));
  }
});

// Why: a file that the rules never saw would pass as harmless.
test("a change whose files were not all judged gets no approval", async () => {
  const { snapshot, assess, store } = await fixture();
  assert.ok(snapshot.critical);
  for (const critical of [null, { ...snapshot.critical, files: [] }]) {
    store.snapshot = { ...snapshot, critical };
    const verdict = await assess();
    assert.equal(verdict.variant, "failed");
    assert.deepEqual(store.records.get(verdict.assessmentRef)?.assessment.findings[0]?.subjects, ["changedFiles"]);
  }
});

// Why: a no of the owner must reach every later approval of the change. When a mark on the way is lost, nobody can tell.
test("an earlier no is passed on, and a mark that can't be trusted leaves it unknown", async () => {
  const { store, assess } = await fixture();
  const verdict = await assess();
  const record = store.records.get(verdict.assessmentRef);
  assert.ok(verdict.variant === "owner_required" && record?.bundle && record.mark);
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
  assert.equal(await after(none), false);
  assert.equal(await after(no), true);
  // What nobody could tell stays so. The next mark must not claim that the owner said no.
  const unsure = { hits: [{ ...no.hits[0], rule: "earlier_answer_unknown" }] };
  assert.equal(await after(unsure), "unknown");
  // Older marks gave it the rule of a known no. Only their words tell.
  const words = "Nobody can tell whether you already said no to this change.";
  assert.equal(await after({ hits: [{ ...no.hits[0], reason: words }] }), "unknown");
  assert.equal(await after(unsure, unsure, { tag: "denied" }), true);
  assert.equal(await after(none, none, { tag: "denied" }), true);
  // Only a return for this exact denial isn't a refusal. It never clears history.
  const sentBack = (mark: unknown, covered = mark, state: object = { tag: "denied" }) =>
    after(mark, covered, state, [], [scope.approvalId]);
  assert.equal(await sentBack(none), false);
  assert.equal(await sentBack(no), true);
  assert.equal(await sentBack(none, no), "unknown");
  assert.equal(await sentBack(none, none, { tag: "voided", cause: "revoked" }), true);
  assert.equal(await after(none, none, { tag: "denied" }, [], ["other"]), true);
  // Evidence that names two marks is damaged, and either could be the right one.
  const second = { variant: "other", digest: digest(no), ref: { kind: "critical_mark", id: "second" } };
  for (const lost of [
    after(undefined),
    after({ hits: "none" }),
    after(none, no),
    after(none, none, undefined, [second]),
  ])
    assert.equal(await lost, "unknown");
  assert.equal(await takenBack({ approval: async () => null, shipRecords: async () => [] }, "gone"), "unknown");
});

// Why: the pipeline gives up a join that it doesn't hear for 30 seconds, and a large repository takes minutes.
test("a join that takes long shows every ten seconds that it is alive", async (t) => {
  const store = new Store();
  const began = Promise.withResolvers<void>();
  const end = Promise.withResolvers<void>();
  store.join = async () => {
    began.resolve();
    await end.promise;
    return { variant: "unmoved" };
  };
  const activity = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 }, { logger: temporalLog });
  t.mock.timers.enable({ apis: ["setInterval"] });
  const answer = activity.run(() => store.run["gate.joinBase.v1"]({ ...stage, number: 1 }));
  await began.promise;
  for (let beat = 0; beat < 3; beat += 1) {
    const heard = once(activity, "heartbeat", { signal: AbortSignal.timeout(1000) });
    t.mock.timers.tick(10_000);
    await heard;
  }
  end.resolve();
  assert.deepEqual(await answer, { variant: "unmoved" });
});

// Why: a ticket can pass the ship stage more than once. A join of an earlier pass is of work that was done again since.
test("a pass ships its own last join, also after a review of it, and an earlier pass counts only for the number", async () => {
  const [from, before, now] = ["a", "b", "c"].map((digit) => digit.repeat(40));
  assert.ok(from && before && now);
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
  assert.equal((await last("second"))?.headRevision, "3");
  assert.equal((await last("first"))?.headRevision, "1");
  assert.equal(await last("third"), null);
  records.push(
    { ...body(5, "gone", "5"), writerTraversalId: "writer" },
    { ...body(6, "gone", "6"), writerTraversalId: "x" },
  );
  assert.equal((await last("third"))?.headRevision, "5");
});

// Why: the reason is the only place where status names the files, and it must stay a valid identifier for any name.
test("a clash names its files as far as they fit", () => {
  assert.equal(clashReason(["src/a.ts", "b c.md"]), "base_clash:src_a.ts:b_c.md");
  const many = clashReason(Array.from({ length: 40 }, (_, at) => `packages/some/folder/file-${at}.ts`));
  assert.match(many, /^base_clash:packages_some_folder_file-0\.ts:.*:and_\d+_more$/);
  for (const reason of [many, clashReason(["\u00e4", "x".repeat(300)]), clashReason(["../\n:evil"])])
    assert.ok(validateId(reason), reason);
});

test("a strict queue keeps the critical review attached to the published head after the target advances", async () => {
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
    assert.ok(snapshot.critical && snapshot.summary);
    snapshot.critical.paths = ["src/**"];
    const { diffDigest } = snapshot.summary;
    const runId = "review-1";
    assert.ok(validateRunId(runId));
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
      await assert.rejects(assess(), { code: "host_unreadable" });
      continue;
    }
    const result = await assess();
    if (situation !== "behind") {
      assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "head_moved" });
      continue;
    }
    assert.equal(result.variant, "owner_required");
    assert.equal(result.approvalScope.steps[0]?.artifactRevision, head);
    const record = store.records.get(result.assessmentRef);
    assert.ok(record?.mark?.hits.some(({ rule }) => rule === "project_path"));
    assert.equal(record?.facts?.review, "approve");
    assert.ok(record?.bundle?.items.some(({ ref }) => ref.kind === "agent_review"));
  }
});

// Why: the queue can advance the branch but it cannot dispense with a real parent.
test("a queued merge accepts another valid first parent", async () => {
  const { merge, accept } = await completed();
  merge.completion.queued = true;
  for (const firstParent of ["bad", merged, undefined]) {
    Object.assign(merge.completion, { firstParent });
    await assert.rejects(accept(), { details: ["merge evidence"] });
  }
  merge.completion.firstParent = "9".repeat(40);
  assert.equal((await accept()).target.revision, merged);
});

/** An approved operation whose pull request a person merged. The factory sent no merge. */
async function outside() {
  const done = await completed();
  const { merge, store } = done;
  assert.ok(merge.approval.tag === "consumed");
  merge.approval = { ...merge.approval, tag: "approved" };
  Object.assign(merge, { state: "in_progress", completion: null, mergeTried: false });
  const value = { state: "merged" as const, headSha: head, baseRef: "main", mergeCommitSha: merged };
  store.pr = { ok: true, value };
  return { ...done, value };
}

test("accepts an outside merge of the approved commit, also onto a newer first parent", async () => {
  for (const firstParent of [base, "4".repeat(40)]) {
    const { merge, store, accept } = await outside();
    store.firstParent = firstParent;
    const revision = await accept();
    // No proof of the broker's: that tells it from a merge of the factory's own.
    assert.deepEqual(
      new Set(revision.evidenceRefs),
      new Set([...merge.approval.scope.evidenceRefs, merge.assessment.assessmentId]),
    );
    assert.equal(revision.target.revision, merged);
    assert.deepEqual(await accept(), revision);
  }
});

test("refuses an outside merge of another commit or branch, and a pull request that isn't merged", async () => {
  const { store, accept, value } = await outside();
  for (const [pr, reason] of [
    [{ ...value, headSha: "5".repeat(40) }, "pull request merged another commit"],
    [{ ...value, baseRef: "release" }, "pull request merged into another branch"],
    [{ state: "closed" as const }, "pull request is not merged"],
  ] as const) {
    store.pr = { ok: true, value: pr };
    await assert.rejects(accept(), { code: "invalid_request", details: [reason] });
  }
  assert.equal(store.saved, null);
});

test("once the factory tried to merge, no merge counts as an outside one", async () => {
  const { merge, store, accept } = await outside();
  merge.mergeTried = true;
  await assert.rejects(accept(), { code: "invalid_request", details: ["the factory tried to merge it itself"] });
  assert.equal(store.saved, null);
});

for (const [change, reason] of [
  ["withdrawn", "approval"],
  ["sent", "the factory tried to merge it itself"],
] as const)
  test(`an outside merge is checked again when it is stored: ${change}`, async () => {
    const { merge, store, accept } = await outside();
    store.duringRead = () => {
      // Only the storing transaction sees it.
      const stored = structuredClone(merge);
      if (change === "sent") stored.mergeTried = true;
      else {
        assert.ok(stored.approval.tag === "approved");
        stored.approval = { ...stored.approval, tag: "voided", cause: "revoked" };
      }
      store.stored = stored;
    };
    await assert.rejects(accept(), { code: "invalid_request", details: [reason] });
    assert.equal(store.saved, null);
  });

test("outside review waits only for a matching blocked pull request with a review rule and no failed checks", async () => {
  const { merge, store, input } = await completed({ openPr: 7, expectedOldRevision: head });
  store.merge = {
    ...merge,
    completion: null,
    state: "planned",
    mergeTried: false,
    approval: { tag: "approved", scope: merge.approval.scope },
  };
  store.pr = { ok: true, value: { state: "open", headSha: head, mergeability: "blocked" } };
  store.live = {
    ...store.live,
    pr_state: {
      status: "known",
      pr: {
        prNumber: 7,
        state: "open",
        merged: false,
        draft: false,
        headRef: "topic",
        headSha: head,
        baseRef: "main",
        baseSha: base,
        title: "title",
        body: "body",
        representationDigest: digest("pr"),
      },
    },
  };
  let requiredApprovals = 1;
  const observe = shipActivities(store, {
    prStatus: async () => store.pr,
    liveFacts: async () => ({ ok: true, value: store.live }),
    mergeRule: async () => ({
      ok: true,
      value: {
        requiresMergeQueue: false,
        requiredApprovals,
        requiresCodeOwnerReview: false,
        requiresConversationResolution: false,
      },
    }),
  })["gate.outsideReview.v1"];

  assert.equal(await observe(input), "wait");
  requiredApprovals = 0;
  assert.equal(await observe(input), "go_on");
  requiredApprovals = 1;
  store.live = {
    ...store.live,
    checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
  };
  assert.equal(await observe(input), "go_on");
  store.pr = { ok: true, value: { state: "merged", headSha: head, baseRef: "main", mergeCommitSha: merged } };
  assert.equal(await observe(input), "merged");
  store.pr = { ok: true, value: { state: "merged", headSha: base, baseRef: "main", mergeCommitSha: merged } };
  assert.equal(await observe(input), "go_on");
  assert.equal(store.saved, null);
});
