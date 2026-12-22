import type { ApprovalScope, ApprovalStepScope, Digest } from "@acharapakha/factory-contracts";
import type { InvocationRow, StepFacts } from "../src/index.ts";

const d = (c: string): Digest => `sha256:${c.repeat(64)}`;

/** The three steps of a ship gate, each with its own scope digest. Digests are fixed literals here. */
export const PUSH: StepFacts = {
  operationId: "op-1",
  operationKey: "op-head-1",
  stepId: "push",
  action: "push",
  targetRef: { system: "git", object: "refs/heads/task-1", revision: "rev-1" },
  finalRepresentationDigest: d("1"),
};
export const OPEN_PR: StepFacts = {
  operationId: "op-1",
  operationKey: "op-head-1",
  stepId: "open_pr",
  action: "open_pr",
  targetRef: { system: "git", object: "pulls" },
  finalRepresentationDigest: d("2"),
};
export const MERGE: StepFacts = {
  operationId: "op-1",
  operationKey: "op-head-1",
  stepId: "merge",
  action: "merge",
  targetRef: { system: "git", object: "refs/heads/main", revision: "rev-1" },
  finalRepresentationDigest: d("3"),
};

export const SCOPE_DIGEST = d("a");
export const OTHER_DIGEST = d("f");

export function entry(step: StepFacts, stepScopeDigest: Digest): ApprovalStepScope {
  return {
    operationKey: step.operationKey,
    stepId: step.stepId,
    action: step.action,
    targetRef: step.targetRef,
    audience: d("c"),
    finalRepresentationDigest: step.finalRepresentationDigest,
    evidenceDigest: d("e"),
    conditions: [],
    maximumInvocations: 1,
    stepScopeDigest,
  };
}

export const PUSH_ENTRY = entry(PUSH, d("4"));
export const OPEN_PR_ENTRY = entry(OPEN_PR, d("5"));
export const MERGE_ENTRY = entry(MERGE, d("6"));

export function approvalScope(overrides: Partial<ApprovalScope> = {}): ApprovalScope {
  return {
    approvalId: "apr-1",
    kind: "gate",
    actorRef: { instanceId: "inst-1", actorId: "run-1", kind: "run" },
    approverEligibilityRef: "owner",
    policyRevision: "policy-1",
    riskTier: "T2",
    evidenceRefs: ["ev-1"],
    evidenceDigest: d("e"),
    steps: [PUSH_ENTRY, OPEN_PR_ENTRY, MERGE_ENTRY],
    scopeDigest: SCOPE_DIGEST,
    ...overrides,
  };
}

export const row = (approvalId: string, e: ApprovalStepScope, state: InvocationRow["state"]): InvocationRow => ({
  approvalId,
  stepScopeDigest: e.stepScopeDigest,
  state,
});
