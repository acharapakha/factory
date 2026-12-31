// Where each declared contract names its project and its workflow. Only these places count: a field
// with the same name elsewhere can mean something else (an effect's `stepId` is not a human step).

import type { ActivityName, ChildName, SignalName, UpdateName } from "@acharapakha/factory-contracts/temporal";
import { parseWorkflowId, RouteMismatchError, type WorkflowKind } from "./routes.ts";

/** A dotted path into the payload; `[]` reads every entry of a list. A trailing `?` marks a value that may be absent. */
type Place = string;

export interface ContractPlaces {
  /**
   * The workflows that receive the signal, Update or start, or that call the activity. A promotion
   * workflow has no canonical ID yet, so a contract only it uses is always refused.
   */
  readonly workflows: readonly (WorkflowKind | "promotion")[];
  /** Empty: the contract names no project, so only the bound namespace separates projects. */
  readonly project: readonly Place[];
  readonly item?: readonly Place[];
  readonly run?: readonly Place[];
  readonly step?: readonly Place[];
  readonly workflowId?: Place;
}

const PROJECT = ["projectId"] as const;
const ITEM = ["itemId"] as const;
const RUN = ["runId"] as const;
const STEP = ["stepId"] as const;
const FENCE = ["fence.runId"] as const;
const RUN_AND_FENCE = ["runId", "fence.runId"] as const;
const TURN = ["logicalTurn.projectId"] as const;
/** A scope object always names the project and may name the item. */
const SCOPE = { project: ["scope.projectId"], item: ["scope.itemId?"] } as const;

const itemOnly = { workflows: ["work_item"] } as const;
const runOnly = { workflows: ["run"] } as const;
const stepOnly = { workflows: ["human_step"] } as const;
const promotionOnly: ContractPlaces = { workflows: ["promotion"], project: [] };

const ACTIVITIES: Readonly<Record<ActivityName, ContractPlaces>> = {
  "approval.readAnswer.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "approval.request.v1": { workflows: ["work_item", "promotion"], ...SCOPE },
  "checkIn.assess.v1": { workflows: ["run", "work_item"], project: PROJECT, item: ITEM, run: ["runId?"] },
  "checkIn.prepare.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "context.recordSummary.v1": { ...runOnly, project: PROJECT, run: ["runId", "outcome.runId"] },
  "effect.dispatch.v1": { workflows: ["work_item", "human_step", "promotion"], ...SCOPE },
  "effect.probe.v1": { workflows: ["work_item", "promotion", "reconciler"], ...SCOPE },
  "effect.propose.v1": { workflows: ["work_item", "human_step", "promotion"], ...SCOPE },
  "effect.reconcile.v1": { workflows: ["work_item", "human_step", "promotion", "reconciler"], ...SCOPE },
  "effect.settleRound.v1": { ...itemOnly, ...SCOPE },
  "gate.assess.v1": { workflows: ["work_item", "promotion"], ...SCOPE },
  "gate.joinBase.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.outsideReview.v1": { ...itemOnly, ...SCOPE },
  "gate.planPublication.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.planShip.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.recordAccepted.v1": { ...itemOnly, ...SCOPE },
  "gate.returnCi.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.returnReview.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.verifyMain.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "gate.verifyRepair.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "humanDesk.checkInQuestion.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "humanDesk.notifyStep.v1": { ...stepOnly, ...SCOPE, step: ["stepId", "observation.stepId?"] },
  "humanDesk.observeStep.v1": { ...stepOnly, ...SCOPE, step: STEP },
  "humanDesk.openStep.v1": { ...stepOnly, ...SCOPE, step: STEP },
  "humanDesk.progressStep.v1": { ...stepOnly, ...SCOPE, step: STEP, workflowId: "workflowId" },
  "humanDesk.recordReport.v1": { ...stepOnly, project: PROJECT, step: STEP },
  "humanDesk.recordStep.v1": {
    ...stepOnly,
    ...SCOPE,
    step: ["stepId", "outcome.stepId", "outcome.verificationEvidenceRef.stepId?"],
    workflowId: "workflowId",
  },
  "humanDesk.requestStep.v1": { ...itemOnly, ...SCOPE },
  "humanDesk.withdrawWaiter.v1": { ...stepOnly, project: PROJECT, step: STEP },
  "intake.admitLinked.v1": { ...itemOnly, project: PROJECT },
  "intake.dismissAdmission.v1": { ...itemOnly, project: PROJECT },
  "intake.prepareAdmission.v1": { ...itemOnly, project: PROJECT },
  "intake.refreshTicket.v1": { ...itemOnly, project: PROJECT, item: ITEM, workflowId: "workflowId" },
  "intake.startRepair.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "knowledge.recordAdr.v1": { ...itemOnly, project: [], item: ["itemId", "outcome.itemId"] },
  "lease.acquire.v1": { ...itemOnly, project: [] },
  "lease.release.v1": { ...itemOnly, project: [] },
  "messaging.bindBatch.v1": { ...runOnly, project: TURN, run: FENCE },
  "messaging.present.v1": { ...runOnly, project: TURN, run: FENCE },
  "messaging.publishOwner.v1": { ...itemOnly, project: PROJECT },
  "messaging.redirect.v1": { workflows: ["run", "work_item"], project: PROJECT, run: ["deadRunId"] },
  "messaging.resolveWait.v1": { workflows: ["run", "work_item"], project: PROJECT, item: ITEM },
  // A union: one variant names the project in its turn, the others at the top.
  "messaging.scanMailbox.v1": {
    workflows: ["run", "reconciler"],
    project: ["projectId?", "logicalTurn.projectId?"],
    run: ["runId?", "fence.runId?"],
  },
  "pipeline.advanceDelegation.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.assessStage.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.endWait.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.readOperationDecision.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.readRound.v1": { ...itemOnly, project: PROJECT, item: ["itemId?"], run: ["runId?"] },
  "pipeline.recordTransition.v1": {
    ...itemOnly,
    project: ["projectId", "stageEvidence.projectId?"],
    item: ["itemId", "stageEvidence.itemId?"],
    workflowId: "workflowId",
  },
  "pipeline.startWait.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.takeTurn.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "projects.create.v1": promotionOnly,
  "publication.plan.v1": { ...itemOnly, project: [] },
  "publication.readBack.v1": { ...itemOnly, project: [] },
  "recovery.checkDivergence.v1": { workflows: ["reconciler", "work_item"], project: PROJECT, item: ["itemId?"] },
  "recovery.ingestJournal.v1": { workflows: ["reconciler", "run"], project: PROJECT, run: ["runId?"] },
  "releases.applyMigration.v1": { ...itemOnly, project: PROJECT, item: ITEM, workflowId: "workflowId" },
  "releases.assessImpact.v1": promotionOnly,
  "releases.checkMigration.v1": { ...itemOnly, project: PROJECT, item: ITEM, workflowId: "workflowId" },
  "releases.checkRetirement.v1": promotionOnly,
  "releases.commitSelection.v1": promotionOnly,
  "releases.freeze.v1": promotionOnly,
  "releases.haltSelection.v1": promotionOnly,
  "releases.readExposureReport.v1": promotionOnly,
  "releases.recordIncident.v1": promotionOnly,
  "releases.reserveBuildSlots.v1": promotionOnly,
  "releases.resolveItemManifest.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "releases.resolveRuntime.v1": {
    workflows: ["work_item", "run"],
    project: PROJECT,
    item: ITEM,
    workflowId: "workflowId",
  },
  "releases.runEvaluations.v1": promotionOnly,
  "releases.setCanarySelection.v1": promotionOnly,
  "releases.validateProjectOverrides.v1": promotionOnly,
  "releases.verifyComponents.v1": promotionOnly,
  "releases.verifyDeployment.v1": promotionOnly,
  "remediation.quarantine.v1": { ...itemOnly, project: PROJECT },
  "remediation.rebuildDerived.v1": { ...itemOnly, project: PROJECT },
  "remediation.tombstone.v1": { ...itemOnly, project: PROJECT },
  "remediation.verifyRotation.v1": { ...itemOnly, project: PROJECT },
  "scheduling.admit.v1": { ...runOnly, project: PROJECT, run: RUN_AND_FENCE },
  "scheduling.chooseProfile.v1": { ...runOnly, project: ["projectId", "workerStatus.projectId?"], run: FENCE },
  "scheduling.release.v1": { ...runOnly, project: PROJECT, run: RUN_AND_FENCE },
  "session.abandonTurn.v1": { ...runOnly, project: TURN, run: FENCE },
  "session.bindRunToken.v1": { ...runOnly, project: PROJECT, run: FENCE },
  "session.commitTurn.v1": {
    ...runOnly,
    project: ["logicalTurn.projectId", "stagedRequestIds[].logicalTurn.projectId?"],
    run: FENCE,
  },
  "session.fenceAttempt.v1": { ...runOnly, project: PROJECT, run: RUN },
  "session.meterTurn.v1": {
    ...runOnly,
    project: ["projectId", "logicalTurn.projectId", "snapshotRef.projectId"],
    run: FENCE,
  },
  "session.pollQuota.v1": { ...runOnly, project: PROJECT },
  "session.prepareCommit.v1": { ...runOnly, project: TURN, run: FENCE },
  "session.probe.v1": { ...runOnly, project: PROJECT },
  "session.provision.v1": { ...runOnly, project: PROJECT, run: RUN },
  "session.readJournal.v1": {
    workflows: ["run", "reconciler"],
    project: ["projectId", "logicalTurn.projectId"],
    run: RUN_AND_FENCE,
  },
  "session.readTurn.v1": { ...runOnly, project: TURN },
  "session.recordAssembly.v1": { ...runOnly, project: PROJECT, run: FENCE },
  "session.recordTransition.v1": { ...runOnly, project: PROJECT, run: RUN, workflowId: "workflowId" },
  "session.reproduce.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "session.reserveTurn.v1": {
    ...runOnly,
    project: ["projectId", "adoption.turn.projectId?"],
    run: ["fence.runId", "adoption.priorFence.runId?"],
  },
  "session.runTurn.v1": {
    ...runOnly,
    project: ["logicalTurn.projectId", "abandonedStagedRequests[].logicalTurn.projectId?"],
    run: FENCE,
  },
  "session.teardown.v1": { ...runOnly, project: PROJECT, run: RUN_AND_FENCE },
  "session.workerStatus.v1": { ...runOnly, project: PROJECT },
  "settings.recordItemExtension.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "settings.snapshot.v1": {
    workflows: ["work_item", "run"],
    ...SCOPE,
    project: ["scope.projectId", "packRef.projectId?", "expectedSnapshotRef.projectId?"],
    run: ["scope.runId?"],
  },
  "usage.observe.v1": { ...runOnly, project: [] },
  "usage.quotaState.v1": { ...runOnly, project: [] },
  "usage.recordQuotaTurn.v1": { ...runOnly, project: TURN, run: FENCE },
};

const SIGNALS: Readonly<Record<SignalName, ContractPlaces>> = {
  "humanDesk.reportReceived.v1": { ...stepOnly, project: PROJECT, step: STEP },
  "humanDesk.stepCancelled.v1": { ...stepOnly, project: PROJECT, step: STEP },
  "humanDesk.stepWithdrawn.v1": { ...stepOnly, project: PROJECT, step: STEP },
  "pipeline.approvalResolved.v1": { ...itemOnly, project: PROJECT },
  "pipeline.checkInAdviceAccepted.v1": { ...itemOnly, project: PROJECT },
  "pipeline.checkInAnswered.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.directionReceived.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.checkInDue.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.checkInTurnClosed.v1": { ...itemOnly, project: TURN },
  "pipeline.humanStepClosed.v1": { ...itemOnly, project: PROJECT },
  "pipeline.humanStepRequested.v1": { ...itemOnly, project: PROJECT },
  "pipeline.intakeReceived.v1": { ...itemOnly, project: PROJECT },
  "pipeline.leaseDenied.v1": { ...itemOnly, project: [], item: ["itemId?"] },
  "pipeline.leaseGranted.v1": { ...itemOnly, project: [] },
  "pipeline.linkedOutcome.v1": { ...itemOnly, project: PROJECT },
  "pipeline.migrationRequired.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.runWait.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "pipeline.runtimeRevoked.v1": { ...itemOnly, ...SCOPE },
  "pipeline.snapshotActivated.v1": { ...itemOnly, project: PROJECT },
  "pipeline.spawnRequested.v1": { ...itemOnly, project: ["requestIdentity.logicalTurn.projectId"] },
  "pipeline.successorRequested.v1": { ...itemOnly, project: PROJECT },
  "pipeline.validatorRequested.v1": { ...itemOnly, project: PROJECT, item: ITEM },
  "releases.approvalResolved.v1": promotionOnly,
  "releases.exposureChanged.v1": promotionOnly,
  "releases.healthChanged.v1": promotionOnly,
  "releases.revoked.v1": promotionOnly,
  "releases.rollbackRequested.v1": promotionOnly,
  "session.approvalResolved.v1": { ...runOnly, project: PROJECT, run: RUN },
  "session.checkInGate.v1": { ...runOnly, project: PROJECT },
  "session.mailboxReady.v1": { ...runOnly, project: PROJECT },
  "session.runCommand.v1": { ...runOnly, project: PROJECT },
  "session.runFenced.v1": { ...runOnly, project: PROJECT },
  "session.snapshotActivated.v1": { ...runOnly, project: PROJECT },
  "session.spawnResolved.v1": { ...runOnly, project: PROJECT },
  "session.successorStarted.v1": { ...runOnly, project: PROJECT, run: RUN },
};

const UPDATES: Readonly<Record<UpdateName, ContractPlaces>> = {
  "pipeline.ownerCommand.v1": { ...itemOnly, project: PROJECT, item: ITEM },
};

/** The item workflow is no child, so the contracts don't declare its start. */
export type StartName = ChildName | "WorkItemWorkflow";

const STARTS: Readonly<Record<StartName, ContractPlaces>> = {
  WorkItemWorkflow: { ...itemOnly, project: PROJECT, item: ITEM },
  "humanDesk.HumanStepWorkflow.v1": { ...stepOnly, ...SCOPE, step: STEP },
  "session.RunWorkflow.v1": { ...runOnly, project: ["projectId", "stageRuntime.projectId"], run: RUN },
};

const CONTRACTS = { activity: ACTIVITIES, signal: SIGNALS, update: UPDATES, start: STARTS } as const;
export type ContractKind = keyof typeof CONTRACTS;

/** The declared places of one contract. */
export function contractPlaces(kind: ContractKind, name: string): ContractPlaces {
  const table: Readonly<Record<string, ContractPlaces>> = CONTRACTS[kind];
  const places = Object.hasOwn(table, name) ? table[name] : undefined;
  if (places === undefined) throw new RouteMismatchError(`undeclared ${kind} "${name}"`);
  return places;
}

/** Every value at the path: one, or one for each entry of a list. */
function read(payload: unknown, path: string): unknown[] {
  let values = [payload];
  for (const part of path.split(".")) {
    const list = part.endsWith("[]");
    const key = list ? part.slice(0, -2) : part;
    values = values
      .map((value) =>
        typeof value === "object" && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined,
      )
      .flatMap((value: unknown) => (list && Array.isArray(value) ? value : [value]))
      .filter((value) => value !== undefined);
  }
  return values;
}

function compare(contract: string, payload: unknown, places: readonly Place[], expected: string): void {
  let found = false;
  for (const place of places) {
    const optional = place.endsWith("?");
    const path = optional ? place.slice(0, -1) : place;
    const values = read(payload, path);
    if (values.length === 0) {
      if (optional) continue;
      throw new RouteMismatchError(`${contract}: ${path} is missing`);
    }
    for (const value of values) {
      if (value !== expected) {
        throw new RouteMismatchError(`${contract}: ${path} "${String(value)}" does not match "${expected}"`);
      }
    }
    found = true;
  }
  // Several optional places are the variants of a union: one of them must name the value.
  if (!found && places.length > 1) {
    throw new RouteMismatchError(`${contract}: none of ${places.join(", ")} names "${expected}"`);
  }
}

/**
 * Refuses a payload whose declared places name another project, item, run or step than the workflow
 * it goes to or comes from, and a workflow that the contract doesn't declare.
 */
export function verifyContract(
  kind: ContractKind,
  name: string,
  projectId: string,
  workflowId: string,
  payload: unknown,
): void {
  const places = contractPlaces(kind, name);
  const target = parseWorkflowId(workflowId);
  if (!places.workflows.includes(target.kind)) {
    throw new RouteMismatchError(`${name} is not declared for workflow "${workflowId}"`);
  }
  if (target.kind === "reconciler") compare(name, { id: target.id }, ["id"], projectId);
  compare(name, payload, places.project, projectId);
  if (target.kind === "work_item") compare(name, payload, places.item ?? [], target.id);
  if (target.kind === "run") compare(name, payload, places.run ?? [], target.id);
  if (target.kind === "human_step") compare(name, payload, places.step ?? [], target.id);
  if (places.workflowId !== undefined) compare(name, payload, [places.workflowId], workflowId);
}
