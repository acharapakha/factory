// Black-box tests of the ship gate and pipeline approval resolution cross-field rules through
// checkRules in the "." entry.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRules } from "@acharapakha/factory-contracts";

const DIGEST_A = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const DIGEST_B = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const DIGEST_C = "sha256:3333333333333333333333333333333333333333333333333333333333333333";
const DIGEST_D = "sha256:4444444444444444444444444444444444444444444444444444444444444444";

const CLEAN_LABELS = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

const GATE_STEP = {
  operationKey: "op-1",
  stepId: "merge",
  action: "vcs.pull_request.merge",
  targetRef: { system: "vcs", object: "example-org/example-repo#42" },
  audience: DIGEST_A,
  finalRepresentationDigest: DIGEST_B,
  evidenceDigest: DIGEST_C,
  conditions: [],
  maximumInvocations: 1,
  stepScopeDigest: DIGEST_D,
};

const GATE_APPROVAL_SCOPE = {
  approvalId: "appr-1",
  kind: "gate",
  actorRef: { instanceId: "inst-1", actorId: "ship-service", kind: "service" },
  approverEligibilityRef: "elig-1",
  policyRevision: "pol-1",
  riskTier: "T3",
  evidenceRefs: ["ev-1"],
  evidenceDigest: DIGEST_C,
  steps: [GATE_STEP],
  scopeDigest: DIGEST_D,
};

const ACTION_APPROVAL_SCOPE = {
  ...GATE_APPROVAL_SCOPE,
  kind: "action",
  actionKind: "ordinary",
  expiresAt: "2026-12-23T00:00:00.000Z",
};

function baseAssessment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assessmentId: "assess-1",
    gateKind: "ship",
    scope: { projectId: "proj-1", itemId: "item-1", traversalId: "trav-1" },
    operationKey: "op-1",
    baseRevision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    headRevision: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    policyVersion: "pol-1",
    inputDigest: DIGEST_A,
    questions: [
      { question: "reversibility", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "risk", answer: "high", basis: "fact", findingIds: ["f-2"] },
      { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
    ],
    findings: [
      {
        findingId: "f-1",
        rule: "O1",
        effect: "asks_owner",
        code: "policy_always_ask",
        subjects: [],
        subjectCount: 0,
        evidenceRefs: ["ev-1"],
      },
      {
        findingId: "f-2",
        rule: "O4",
        effect: "asks_owner",
        code: "protected_path",
        subjects: [".github/workflows/ci.yml"],
        subjectCount: 1,
        evidenceRefs: ["ev-1"],
      },
    ],
    ci: "green",
    verdict: "owner_required",
    approvalId: "appr-1",
    scopeDigest: DIGEST_D,
    labels: CLEAN_LABELS,
    ...overrides,
  };
}

// Why: a ship assessment must bind to one work item and traversal; without gate-scope, an unbound
// ship input or assessment would pass schema checks and lose its item context.
test("gate-scope requires itemId and traversalId for ship gates but not deploy gates", () => {
  const validShip = {
    gateKind: "ship",
    scope: { projectId: "proj-1", itemId: "item-1", traversalId: "trav-1" },
    operationKey: "op-1",
  };
  assert.deepEqual(checkRules(validShip), []);

  const missingTraversal = {
    gateKind: "ship",
    scope: { projectId: "proj-1", itemId: "item-1" },
    operationKey: "op-1",
  };
  assert.deepEqual(
    checkRules(missingTraversal).map((v) => v.rule),
    ["gate-scope"],
  );

  const validDeploy = {
    gateKind: "deploy",
    scope: { projectId: "proj-1" },
    operationKey: "op-1",
  };
  assert.deepEqual(checkRules(validDeploy), []);
});

// Why: a gate verdict that asks the owner must carry a non-expiring gate ApprovalScope; without
// gate-approval-bound, a valid action scope with a TTL could be attached to a gate verdict.
test("gate-approval-bound rejects an action approval scope on an owner_required verdict", () => {
  const validVerdict = {
    variant: "owner_required",
    assessmentRef: "assess-1",
    reasons: ["policy_always_ask"],
    approvalScope: GATE_APPROVAL_SCOPE,
  };
  assert.deepEqual(checkRules(validVerdict), []);

  const wrongKind = {
    variant: "owner_required",
    assessmentRef: "assess-1",
    reasons: ["policy_always_ask"],
    approvalScope: ACTION_APPROVAL_SCOPE,
  };
  assert.deepEqual(
    checkRules(wrongKind).map((v) => v.rule),
    ["gate-approval-bound"],
  );
});

// Why: each gate question has its own answer domain and not_judged may only pair with undetermined;
// without gate-question-answer, mismatched answers or unjudged safe claims would pass validation.
test("gate-question-answer rejects mismatched question answers and non-undetermined not_judged", () => {
  assert.deepEqual(checkRules(baseAssessment()), []);

  const wrongDomain = baseAssessment({
    questions: [
      { question: "reversibility", answer: "high", basis: "fact", findingIds: [] },
      { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
    ],
  });
  assert.deepEqual(
    checkRules(wrongDomain).map((v) => v.rule),
    ["gate-question-answer"],
  );

  const notJudgedSafe = baseAssessment({
    questions: [
      { question: "reversibility", answer: "two_way", basis: "not_judged", findingIds: [] },
      { question: "risk", answer: "undetermined", basis: "not_judged", findingIds: [] },
      { question: "toggle", answer: "undetermined", basis: "not_judged", findingIds: [] },
    ],
  });
  assert.deepEqual(
    checkRules(notJudgedSafe).map((v) => v.rule),
    ["gate-question-answer"],
  );
});

// Why: a gate assessment's verdict must match its findings so a failed gate cannot hide why it
// failed and an owner_required verdict cannot carry a blocking finding or omit owner reasons.
test("gate-verdict-findings enforces finding consistency for failed and owner_required assessments", () => {
  const failedUnbound = baseAssessment({
    baseRevision: undefined,
    headRevision: undefined,
    policyVersion: undefined,
    findings: [],
    verdict: "failed",
    approvalId: undefined,
    scopeDigest: undefined,
  });
  assert.deepEqual(checkRules(failedUnbound), []);

  const failedWithoutBlocker = baseAssessment({
    verdict: "failed",
    approvalId: undefined,
    scopeDigest: undefined,
  });
  assert.deepEqual(
    checkRules(failedWithoutBlocker).map((v) => v.rule),
    ["gate-verdict-findings"],
  );

  const ownerWithBlocker = baseAssessment({
    findings: [
      {
        findingId: "f-1",
        rule: "B3",
        effect: "blocks",
        code: "ci_failed",
        subjects: [],
        subjectCount: 0,
        evidenceRefs: ["ev-1"],
      },
      {
        findingId: "f-2",
        rule: "O1",
        effect: "asks_owner",
        code: "policy_always_ask",
        subjects: [],
        subjectCount: 0,
        evidenceRefs: ["ev-1"],
      },
    ],
    verdict: "owner_required",
  });
  assert.deepEqual(
    checkRules(ownerWithBlocker).map((v) => v.rule),
    ["gate-verdict-findings"],
  );
});

// Why: pipeline approval resolution carries voidCause if and only if state is voided, so workflows
// can distinguish owner withdrawals from other voids without guessing.
test("approval-void-cause requires voidCause on voided resolutions and forbids it otherwise", () => {
  assert.deepEqual(
    checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided", voidCause: "revoked" }),
    [],
  );
  assert.deepEqual(checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "approved" }), []);

  assert.deepEqual(
    checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "voided" }).map((v) => v.rule),
    ["approval-void-cause"],
  );
  assert.deepEqual(
    checkRules({ approvalId: "appr-1", scopeDigest: DIGEST_D, state: "approved", voidCause: "revoked" }).map(
      (v) => v.rule,
    ),
    ["approval-void-cause"],
  );
});
