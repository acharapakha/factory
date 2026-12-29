// The stand-ins for what WorkItemWorkflow calls. Each does the least its contract allows and checks every ID it is
// given against the world. None decides anything a real activity would refuse to decide.

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ActivityHandler,
  type ApprovalScope,
  type Digest,
  type EffectProposal,
  type StepDisposition,
  validateCommandId,
  validateItemState,
} from "@acharapakha/factory-contracts";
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
  const revision = world.record(row, input);
  if (input.enteredStage && input.reasonRef) world.roundStarted.push(input.reasonRef);
  return { itemId: input.itemId, revision, recordedAt: AT };
};

export const readRound: StandIn<"pipeline.readRound.v1"> =
  (world) =>
  async ({ itemId }) => {
    const { state, transitions, itemId: id } = world.item(itemId);
    if (!validateItemState(state)) return world.refuse("invalid stored item");
    const headRevision = world.head(id);
    return {
      status: state,
      revision: transitions.size,
      implemented: !!world.lastTraversal(id),
      denied: [...world.approvals.values()].at(-1)?.state === "denied",
      ...(headRevision && { headRevision }),
    };
  };

export const takeTurn: StandIn<"pipeline.takeTurn.v1"> = (world: World) => async (input) => {
  world.traversal(input);
  world.must(world.lastTraversal(input.itemId) === input.traversalId, `traversal ${input.traversalId} is over`);
  return "granted";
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

/** The ship operation for the run's commit on the present base, which its key and digest are of. */
export const planShip: StandIn<"gate.planShip.v1"> =
  (world: World) =>
  async ({ projectId, itemId, traversalId }) => {
    world.traversal({ itemId, traversalId });
    const head = world.head(itemId) ?? world.refuse("there is no commit to ship", "stale_revision");
    const base = world.codeHost.main;
    const operationKey = `ship-${digest({ itemId, base, head }).slice("sha256:".length)}`;
    const step = (stepId: string, effectClass: string, dependsOn: string[]): EffectProposal["steps"][number] => ({
      stepId,
      dependsOn,
      targetRef: `target-${stepId}`,
      expectedTargetState: `${stepId}-done`,
      inputDigest: digest({ stepId, base, head }),
      destination: {
        effectClass,
        connectorInstanceId: "vcs-1",
        targetRef: `target-${stepId}`,
        audience: "repository",
        reach: "outside",
        shipping: true,
        triggersExecutor: "unknown",
        factsRevision: "facts-1",
        checkedAt: AT,
      },
      probeContract: "probe-1",
      actionContract: "action-1",
      completionContract: "completion-1",
    });
    const commandId: string = randomUUID();
    if (!validateCommandId(commandId)) return world.refuse("the command ID is not valid");
    const proposal: EffectProposal = {
      commandId,
      scope: { projectId, itemId, traversalId },
      operationKey,
      effectClass: "merge",
      inputDigest: digest({ base, head }),
      onPartial: "complete_forward",
      steps: [step("push", "git_push", []), step("pr", "open_pr", ["push"]), step("merge", "merge", ["pr"])],
    };
    world.plans.set(operationKey, proposal);
    return { proposal, mergeStepId: "merge" };
  };

export const propose: StandIn<"effect.propose.v1"> = (world: World) => async (proposal) => {
  world.traversal(proposal.scope);
  world.must(
    isDeepStrictEqual(world.plans.get(proposal.operationKey), proposal),
    "the proposal is not the gate's plan",
  );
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
  ["pr", "vcs.pull_request.open"],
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
    const head = world.head(row.itemId);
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

/** What storage says of an approval, as a delivery asks before it goes on with its turn. */
export const readAnswer: StandIn<"approval.readAnswer.v1"> = (world: World) => async (input) => {
  const { scope, state } = world.known(world.approvals.get(input.approvalId), `approval ${input.approvalId}`);
  if (state === "pending") return { variant: "none" };
  const { approvalId, scopeDigest } = scope;
  return { variant: "resolved", resolved: { projectId: world.projectId, approvalId, scopeDigest, state } };
};

export const dispatch: StandIn<"effect.dispatch.v1"> = (world: World) => async (input) => {
  const { operationId, operationKey, stepId, scope, approval, dispatchAttemptId } = input;
  const request = JSON.stringify(input);
  const stored = world.attempts.get(dispatchAttemptId);
  if (stored) {
    world.must(stored.request === request, `attempt ${dispatchAttemptId} was another request`);
    return stored.answer;
  }
  const answered = (receiptState: StepDisposition["receiptState"]) => {
    const answer: StepDisposition = { operationId, stepId, receiptState, observationRefs: [] };
    world.attempts.set(dispatchAttemptId, { request, answer });
    return answer;
  };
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
  if (stepId === "merge" && world.ciPending > 0) {
    world.must(world.codeHost.pullRequest === "open", "the merge is asked for before its pull request is open");
    world.ciPending -= 1;
    return answered("proposed");
  }
  row.used.add(stepId);
  send(world, stepId, step.artifactRevision ?? "", step.targetRef.revision ?? "");
  return answered("observed");
};

/** What the code host does with a step. */
function send(world: World, stepId: string, head: string, base: string): void {
  const { codeHost } = world;
  switch (stepId) {
    case "push":
      codeHost.branch = head;
      return;
    case "pr":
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

export const probe: StandIn<"effect.settleRound.v1"> =
  (world: World) =>
  async ({ operationId, stepId, scope }) => {
    world.traversal(scope);
    const { proposal } = world.operation(operationId);
    const { targetRef } = world.known(
      proposal.steps.find((step) => step.stepId === stepId),
      `step ${stepId}`,
    );
    const { branch, pullRequest } = world.codeHost;
    const done = { push: branch !== null, pr: pullRequest !== "none", merge: pullRequest === "merged" };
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

export const verifyMain: StandIn<"gate.verifyMain.v1"> = (world: World) => async (input) => {
  const { accepted } = world.traversal(input);
  world.must(
    accepted?.revisionRef === input.revisionRef && accepted.traversalId === input.traversalId,
    `${input.revisionRef} was not accepted in this traversal`,
  );
  return { variant: "passed" };
};
