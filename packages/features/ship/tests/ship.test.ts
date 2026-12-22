import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError, validateContract } from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest, verifyStepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { base, completed, fixture, head, merged, Store, stage } from "./fixture.ts";

// Why: replay must not publish twice and rework must not inherit an old approval.
test("plans pin the original request, key the operation by head and update an existing PR", async () => {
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
  assert.ok(store.source);
  store.source = { ...store.source, headRevision: merged, openPr: 17, expectedOldRevision: head };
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
        store.live = { ...store.live, ref_state: { status: "unknown", reason: "timeout" } };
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
  const { store, snapshot, assess } = await fixture();
  const original = store.live;
  store.live = {
    ...original,
    headIncludesBase: { status: "known", headSha: head, baseBranch: "main", baseSha: merged, includesBase: false },
  };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
  store.live = { ...original, ref_state: { status: "known", state: "present", sha: base } };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
  store.live = original;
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
  const result = await assess();
  assert.partialDeepStrictEqual(result, { variant: "failed", reasonCode: "out_of_scope" });
  const findings = store.records.get(result.assessmentRef)?.assessment.findings;
  assert.deepEqual(findings?.find((f) => f.code === "one_way_door")?.subjects, ["private/original"]);
  assert.deepEqual(findings?.find((f) => f.code === "protected_path")?.subjects, ["private/original"]);
});

// Why: an already pushed branch after denial needs a CI finding and must never receive new authority.
test("a denied merge can report red CI on the pushed head only", async () => {
  const { store, snapshot, assess } = await fixture();
  assert.ok(snapshot.operation);
  snapshot.operation.state = "needs_owner";
  snapshot.operation.mergeDenied = true;
  store.live = {
    ...store.live,
    ref_state: { status: "known", state: "present", sha: head },
    checks_on_head: { status: "known", checks: { headSha: head, overall: "failed", entries: [] } },
  };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "ci_failed" });
  store.live = {
    ...store.live,
    checks_on_head: { status: "known", checks: { headSha: head, overall: "green", entries: [] } },
  };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "inputs_unbound" });
});

// Why: the workflow cannot show a scope if evidence storage failed, or ask to approve deployment.
test("assessment requires a commit and refuses deployment", async () => {
  const { store, assess, input } = await fixture();
  assert.partialDeepStrictEqual(await assess({ ...input, gateKind: "deploy" }), {
    variant: "failed",
    reasonCode: "unsupported_gate_kind",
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
  const parentRun = await completed();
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
    ({ merge }) => {
      merge.approval.scope.steps.pop();
    },
  ];
  for (const change of changes) {
    const f = await completed();
    change(f);
    await assert.rejects(f.accept(), ActivityContractError);
    assert.equal(f.store.saved, null);
  }
});
