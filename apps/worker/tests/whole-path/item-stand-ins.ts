// The stand-ins for what WorkItemWorkflow calls. Each does the least its contract allows and checks every ID it is
// given against the world. None decides anything a real activity would refuse to decide.

import type { ActivityHandler, ApprovalScope, Digest } from "@acharapakha/factory-contracts";
import {
  approvalScopeDigest,
  digest,
  stepScopeDigest,
  verifyApprovalScopeDigest,
} from "@acharapakha/factory-contracts/digest";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import type { World } from "./world.ts";

export type StandIn<N extends ActivityName> = (world: World) => ActivityHandler<N>;

export const AT = "2026-12-22T12:00:00.000Z";
const OWNER = { instanceId: "inst-1", kind: "human", actorId: "owner-1" } as const;
const CLEAN = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

export const prepareAdmission: StandIn<"intake.prepareAdmission.v1"> =
  (world: World) =>
  async ({ intakeId }) => {
    world.known(world.intakes.get(intakeId), `intake ${intakeId}`);
    world.intakes.set(intakeId, "admitted");
    return { variant: "admit" };
  };

export const resolveItemManifest: StandIn<"releases.resolveItemManifest.v1"> =
  (world: World) =>
  async ({ projectId, itemId, admissionId }) => {
    world.must(world.intakes.get(admissionId) === "admitted", `intake ${admissionId} was not admitted`);
    const row = world.items.get(itemId) ?? {
      itemId,
      intakeId: admissionId,
      manifestId: world.id("manifest"),
      objectiveRef: world.id("objective"),
      state: "received",
      transitions: new Map(),
    };
    world.must(row.intakeId === admissionId, `item ${itemId} was admitted by ${row.intakeId}, not ${admissionId}`);
    world.items.set(itemId, row);
    const component = {
      version: "1.0.0",
      digest: digest("component"),
      sourceRevision: "rev-1",
      provenanceRef: "prov-1",
      contractRefs: ["c-1"],
    };
    return {
      manifestId: row.manifestId,
      projectId,
      itemId,
      admittedReleaseRef: "rel-1",
      workflowBuild: { ...component, kind: "workflow_build", family: "workflow" },
      pack: { ...component, kind: "work_type_pack", family: "pack" },
      effectiveWorkDefinitionRef: "def-1",
      contractMajors: { pipeline: 1 },
      cohort: { variant: "stable" },
      followPolicyRef: "pol-1",
      admittedAt: AT,
    };
  };

export const recordTransition: StandIn<"pipeline.recordTransition.v1"> = (world: World) => async (input) => {
  const row = world.item(input.itemId);
  if (input.toState === "delivered") {
    const { assessmentRef, acceptedRevisionRef } = input.stageEvidence ?? {};
    world.must(
      assessmentRef !== undefined &&
        assessmentRef === row.assessmentRef &&
        acceptedRevisionRef === row.accepted?.revisionRef,
      `item ${input.itemId} is delivered without its last assessment and accepted revision`,
    );
  }
  return { itemId: input.itemId, revision: world.record(row, input), recordedAt: AT };
};

export const assessStage: StandIn<"pipeline.assessStage.v1"> = (world: World) => async (input) => {
  const { requestId: _, ...stage } = input;
  const row = world.traversal(input);
  if (input.acceptedRevisionRef === undefined) {
    world.must(
      world.result(input.itemId, input.traversalId) !== undefined,
      `stage ${input.stageId} has no committed result`,
    );
  } else {
    world.must(
      row.accepted?.revisionRef === input.acceptedRevisionRef && row.accepted.traversalId === input.traversalId,
      `${input.acceptedRevisionRef} was not accepted in this traversal`,
    );
  }
  row.assessmentRef = world.id("assessment");
  return { variant: "passed", evidence: { ...stage, assessmentRef: row.assessmentRef, outputs: [], checkpoints: [] } };
};

export const releaseLeases: StandIn<"lease.release.v1"> =
  (world: World) =>
  async ({ runId }) => {
    world.known(world.runs.get(runId ?? ""), `run ${runId}`);
    return {
      releasedLeaseIds: [],
      alreadyReleasedLeaseIds: [],
      heldForVerificationLeaseIds: [],
      cancelledRequestIds: [],
      quarantinedResourceIds: [],
    };
  };

export const propose: StandIn<"effect.propose.v1"> = (world: World) => async (proposal) => {
  world.traversal(proposal.scope);
  const { operationKey, inputDigest } = proposal;
  const row = world.operations.get(operationKey) ?? {
    operationId: world.id("operation"),
    proposalId: world.id("proposal"),
    proposal,
  };
  if (row.proposal.inputDigest !== inputDigest) {
    world.refuse(`operation ${operationKey} has another input`, "IDEMPOTENCY_CONFLICT");
  }
  world.operations.set(operationKey, row);
  const { operationId, proposalId } = row;
  return { proposalId, operationId, disposition: "allowed", permittedNextSteps: [] };
};

/** The action on the code host behind each step of the ship operation. */
const ACTIONS = new Map([
  ["push", "vcs.branch.push"],
  ["pull_request", "vcs.pull_request.open"],
  ["merge", "vcs.pull_request.merge"],
]);

export const assessGate: StandIn<"gate.assess.v1"> =
  (world: World) =>
  async ({ scope, operationKey, previousApprovalId }) => {
    const row = world.traversal(scope);
    const operation = world.known(world.operations.get(operationKey), `operation ${operationKey}`);
    if (previousApprovalId !== undefined) {
      world.known(world.approvals.get(previousApprovalId), `approval ${previousApprovalId}`);
    }
    operation.assessmentRef = world.id("gate");
    const head = world.result(row.itemId)?.journal?.head;
    if (head === undefined) {
      return { variant: "failed", assessmentRef: operation.assessmentRef, reasonCode: "inputs_unbound" };
    }
    const base = world.codeHost.main;
    const evidenceDigest = digest({ base, head });
    const steps = operation.proposal.steps.map(({ stepId }) => {
      const entry = {
        operationKey,
        stepId,
        action: world.known(ACTIONS.get(stepId), `the action of step ${stepId}`),
        targetRef: { system: "vcs", object: "example-org/example-repo", revision: base },
        audience: digest("example-org/example-repo"),
        finalRepresentationDigest: digest({ stepId, head }),
        artifactRevision: head,
        evidenceDigest,
        conditions: [
          { variant: "base_precondition" as const, parameters: { base } },
          { variant: "ci_green" as const, parameters: { head } },
        ],
        maximumInvocations: 1 as const,
      };
      return { ...entry, stepScopeDigest: stepScopeDigest(entry) };
    });
    const unsigned: Omit<ApprovalScope, "scopeDigest"> = {
      approvalId: world.id("approval"),
      kind: "gate",
      actorRef: OWNER,
      approverEligibilityRef: "elig-1",
      policyRevision: "pol-1",
      riskTier: "T3",
      evidenceRefs: ["ev-1"],
      evidenceDigest,
      steps,
    };
    return {
      variant: "owner_required",
      assessmentRef: operation.assessmentRef,
      reasons: ["evidence_missing"],
      approvalScope: { ...unsigned, scopeDigest: approvalScopeDigest(unsigned) },
    };
  };

export const requestApproval: StandIn<"approval.request.v1"> = (world: World) => async (request) => {
  if (request.variant !== "open") return world.refuse("only a new approval is asked for on this path");
  const { approvalScope: scope, authorizationRef, proposalRef } = request;
  world.traversal(request.scope);
  const operation = world.known(world.operations.get(scope.steps[0]?.operationKey ?? ""), "the approval's operation");
  world.must(operation.proposalId === proposalRef, `proposal ${proposalRef} is not of this operation`);
  world.must(operation.assessmentRef === authorizationRef, `assessment ${authorizationRef} is not the gate's last`);
  world.must(verifyApprovalScopeDigest(scope), "the scope does not match its digest");
  const { approvalId, scopeDigest } = scope;
  const stored = world.approvals.get(approvalId);
  if (stored === undefined) {
    const { operationId } = operation;
    const row = { scope, operationId, state: "pending" as const, used: new Set<string>() };
    world.approvals.set(approvalId, row);
    world.approvalAsked.push(row);
  }
  return { approvalId, scopeDigest, state: "pending" };
};

export const dispatch: StandIn<"effect.dispatch.v1"> =
  (world: World) =>
  async ({ operationId, operationKey, stepId, scope, approval }) => {
    world.traversal(scope);
    const operation = world.operation(operationId);
    world.must(operation.proposal.operationKey === operationKey, `operation ${operationId} is not ${operationKey}`);
    const row = world.known(world.approvals.get(approval?.approvalId ?? ""), `approval ${approval?.approvalId}`);
    const step = world.known(
      row.scope.steps.find((s) => s.stepId === stepId && s.stepScopeDigest === approval?.stepScopeDigest),
      `the approved step ${stepId} with this digest`,
    );
    world.must(row.operationId === operationId && row.state === "approved", `step ${stepId} is not approved`);
    world.must(!row.used.has(stepId), `step ${stepId} was sent twice under one approval`);
    row.used.add(stepId);
    send(world, stepId, step.artifactRevision ?? "", step.targetRef.revision ?? "");
    return { operationId, stepId, receiptState: "observed", observationRefs: [] };
  };

/** What the code host does with a step. */
function send(world: World, stepId: string, head: string, base: string): void {
  const { codeHost } = world;
  switch (stepId) {
    case "push":
      codeHost.branch = head;
      return;
    case "pull_request":
      world.must(codeHost.branch === head, "the pull request has no pushed branch");
      codeHost.pullRequest = "open";
      return;
    case "merge":
      world.must(codeHost.pullRequest === "open" && codeHost.branch === head, "the merge is not of the approved head");
      world.must(codeHost.main === base, "main has moved since the approval");
      codeHost.main = mergeOf(head);
      codeHost.pullRequest = "merged";
      return;
    default:
      world.refuse(`the code host has no step ${stepId}`);
  }
}

/** The commit that merging `head` makes. */
export const mergeOf = (head: string): string =>
  digest({ merged: head }).slice("sha256:".length, "sha256:".length + 40);

export const probe: StandIn<"effect.probe.v1"> =
  (world: World) =>
  async ({ operationId, stepId, scope }) => {
    world.traversal(scope);
    const { proposal } = world.operation(operationId);
    const { targetRef } = world.known(
      proposal.steps.find((step) => step.stepId === stepId),
      `step ${stepId}`,
    );
    const { branch, pullRequest } = world.codeHost;
    const done = { push: branch !== null, pull_request: pullRequest !== "none", merge: pullRequest === "merged" };
    world.must(
      Object.entries(done).some(([id, there]) => id === stepId && there),
      `step ${stepId} left no trace`,
    );
    return { variant: "present_matching", targetRef, evidenceRef: world.id("probe") };
  };

export const recordAccepted: StandIn<"gate.recordAccepted.v1"> =
  (world: World) =>
  async ({ scope, operationKey, approvalId, mergeStepId }) => {
    const row = world.traversal(scope);
    const approval = world.known(world.approvals.get(approvalId), `approval ${approvalId}`);
    const { operationId } = world.known(world.operations.get(operationKey), `operation ${operationKey}`);
    world.must(
      approval.operationId === operationId && approval.used.has(mergeStepId) && world.codeHost.pullRequest === "merged",
      `${operationKey} was not merged under ${approvalId}`,
    );
    const revision = world.codeHost.main;
    const revisionDigest: Digest = digest({ revision });
    row.accepted = { revisionRef: world.id("revision"), traversalId: scope.traversalId ?? "" };
    return {
      revisionRef: row.accepted.revisionRef,
      target: { system: "vcs", object: "example-org/example-repo:main", revision },
      revisionDigest,
      integrityDecisionRef: approvalId,
      approver: OWNER,
      policyRevision: approval.scope.policyRevision,
      evidenceRefs: ["ev-1"],
      changeSetLabels: CLEAN,
      parents: [],
      // The history before this revision is not recorded, so its labels are unknown.
      snapshotLabels: { untrusted: true, sensitive: true, uSources: ["ev-1"], sSources: ["ev-1"] },
    };
  };
