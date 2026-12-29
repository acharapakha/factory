// Temporal declarations, `./temporal`, `implementActivity` and `catalogue.json`:
// - the `temporal` check on modified catalogues;
// - `./temporal` imports types only (workflow-safe);
// - `catalogue.json` lists every declaration with its published schema digests;
// - `implementActivity` and `registerActivities` reject invalid inputs and invalid results.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseJs } from "acorn";
import { bundle, expand, lintedSchemas } from "../scripts/generate.ts";
import { parseId } from "../scripts/schemas.ts";
import { buildTemporal, temporalCheck } from "../scripts/temporal.ts";
import { digest } from "../src/digest.ts";
import {
  ActivityContractError,
  checkSignal,
  HTTP_STATUS,
  implementActivity,
  registerActivities,
  SignalContractError,
  validateAttemptRequest,
  validateFence,
  validateLogicalTurn,
  validateResolutionScope,
  validateStepProbeRequest,
} from "../src/index.ts";
import {
  activities,
  activityNames,
  childNames,
  children,
  signalNames,
  signals,
  updateNames,
  updates,
} from "../src/temporal.ts";
import { copyInputs, documentFindings, inputs } from "./document-fixture.ts";
import { itemId, projectId } from "./values.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const CATALOGUE = join(PACKAGE, "documents", "catalogue.json");
const TEMPORAL_DOC = join(PACKAGE, "documents", "temporal.ts");
const TEMPORAL_ENTRY = join(PACKAGE, "src", "temporal.ts");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Collects the rule and source path of each Temporal finding. */
function findings(root: string): { readonly code: number | null; readonly found: readonly string[] } {
  const findings = temporalCheck(root, inputs);
  return { code: findings.length ? 1 : 0, found: findings.map((f) => `${f.rule} ${f.file}`) };
}

/** Runs `check --only temporal` on a copy after editing one declaration file. */
function withDeclEdit(relPath: string, edit: (text: string) => string): ReturnType<typeof findings> {
  const dir = copyInputs("temporal");
  try {
    const file = join(dir, relPath);
    writeFileSync(file, edit(readFileSync(file, "utf8")));
    return findings(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface CatalogueSchema {
  readonly family: string;
  readonly name: string;
  readonly major: number;
  readonly digest: string;
}

interface CatalogueDeclaration {
  readonly id: string;
  readonly kind: "activity" | "child" | "signal" | "update";
  readonly execution?: "control" | "host" | "workflow";
  readonly callers: readonly string[];
  readonly input: string;
  readonly inputDigest: string;
  readonly output: readonly string[];
  readonly failures: readonly string[];
  readonly outputDigests: Readonly<Record<string, string>>;
  readonly identity: string;
  readonly authority: string;
}

interface Catalogue {
  readonly pending: readonly string[];
  readonly version: number;
  readonly schemas: Readonly<Record<string, CatalogueSchema>>;
  readonly declarations: readonly CatalogueDeclaration[];
  readonly rules: readonly string[];
}

interface ExpectedDeclaration {
  readonly id: string;
  readonly kind: "activity" | "child" | "signal" | "update";
  readonly execution?: "control" | "host" | "workflow";
  readonly callers: readonly string[];
  readonly identity: string;
  readonly authority?: string;
}

/** Independent inventory of every declared Temporal contract (caller, execution and retry identity). */
const EXPECTED_DECLARATIONS: readonly ExpectedDeclaration[] = [
  {
    id: "approval.readAnswer.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "approval.request.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "checkIn.assess.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow", "pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "checkIn.prepare.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "context.recordSummary.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "effect.dispatch.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "humanDesk.HumanStepWorkflow", "promotion.PromotionWorkflow"],
    identity: "stepKey",
  },
  {
    id: "effect.probe.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "promotion.PromotionWorkflow", "recovery.ReconcileWorkflow"],
    identity: "stepKey",
  },
  {
    id: "effect.propose.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "humanDesk.HumanStepWorkflow", "promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "effect.reconcile.v1",
    kind: "activity",
    execution: "control",
    callers: [
      "pipeline.WorkItemWorkflow",
      "humanDesk.HumanStepWorkflow",
      "promotion.PromotionWorkflow",
      "recovery.ReconcileWorkflow",
    ],
    identity: "stepKey",
  },
  {
    id: "effect.settleRound.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "stepKey",
  },
  {
    id: "gate.assess.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "gate.joinBase.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.outsideReview.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "gate.planPublication.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.planShip.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.recordAccepted.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "operationKey",
  },
  {
    id: "gate.returnCi.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.returnReview.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.verifyMain.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "gate.verifyRepair.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "humanDesk.HumanStepWorkflow.v1",
    kind: "child",
    execution: "workflow",
    callers: ["pipeline.WorkItemWorkflow", "promotion.PromotionWorkflow"],
    identity: "stepKey",
  },
  {
    id: "humanDesk.checkInQuestion.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "humanDesk.notifyStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "stepNoticeSeq",
  },
  {
    id: "humanDesk.observeStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "stepObservationSeq",
  },
  {
    id: "humanDesk.openStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "stepKey",
  },
  {
    id: "humanDesk.progressStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "humanDesk.recordReport.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "reportId",
  },
  {
    id: "humanDesk.recordStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "humanDesk.reportReceived.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "reportId",
  },
  {
    id: "humanDesk.requestStep.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "humanDesk.stepCancelled.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "stepKey",
  },
  {
    id: "humanDesk.stepWithdrawn.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "stepAssignmentId",
  },
  {
    id: "humanDesk.withdrawWaiter.v1",
    kind: "activity",
    execution: "control",
    callers: ["humanDesk.HumanStepWorkflow"],
    identity: "stepAssignmentId",
  },
  {
    id: "intake.admitLinked.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "intake.dismissAdmission.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "intake.prepareAdmission.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "intake.startRepair.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "knowledge.recordAdr.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "lease.acquire.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "lease.release.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "messaging.bindBatch.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "logicalTurnAndFence",
  },
  {
    id: "messaging.present.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "fenceAndBatchId",
  },
  {
    id: "messaging.publishOwner.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandKey",
  },
  {
    id: "messaging.redirect.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow", "pipeline.WorkItemWorkflow"],
    authority: "workflowControl",
    identity: "deliveryId",
  },
  {
    id: "messaging.resolveWait.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow", "pipeline.WorkItemWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "messaging.scanMailbox.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow", "recovery.ReconcileWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "pipeline.advanceDelegation.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.approvalResolved.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "operationKey",
  },
  {
    id: "pipeline.assessStage.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.checkInAdviceAccepted.v1",
    kind: "signal",
    callers: ["session.RunWorkflow"],
    identity: "none",
  },
  {
    id: "pipeline.checkInAnswered.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "none",
  },
  {
    id: "pipeline.checkInDue.v1",
    kind: "signal",
    callers: ["session.RunWorkflow", "messaging.dispatcher"],
    identity: "none",
  },
  {
    id: "pipeline.checkInTurnClosed.v1",
    kind: "signal",
    callers: ["session.RunWorkflow"],
    identity: "logicalTurn",
  },
  {
    id: "pipeline.directionReceived.v1",
    kind: "signal",
    callers: ["pipeline.dispatcher"],
    identity: "none",
  },
  {
    id: "pipeline.endWait.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.humanStepClosed.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "stepAssignmentId",
  },
  {
    id: "pipeline.humanStepRequested.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "stepAssignmentId",
  },
  {
    id: "pipeline.intakeReceived.v1",
    kind: "signal",
    callers: ["intake.dispatcher"],
    identity: "commandId",
  },
  {
    id: "pipeline.leaseDenied.v1",
    kind: "signal",
    callers: ["resources.dispatcher"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.leaseGranted.v1",
    kind: "signal",
    callers: ["resources.dispatcher"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.linkedOutcome.v1",
    kind: "signal",
    callers: ["pipeline.dispatcher"],
    identity: "none",
  },
  {
    id: "pipeline.migrationRequired.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "commandKeyOrTriggerRef",
  },
  {
    id: "pipeline.ownerCommand.v1",
    kind: "update",
    callers: ["pipeline.dispatcher"],
    identity: "commandKey",
  },
  {
    id: "pipeline.readOperationDecision.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandKey",
  },
  {
    id: "pipeline.readRound.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "pipeline.recordTransition.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "pipeline.runWait.v1",
    kind: "signal",
    callers: ["session.RunWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.runtimeRevoked.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "commandId",
  },
  {
    id: "pipeline.snapshotActivated.v1",
    kind: "signal",
    callers: ["settings.dispatcher"],
    identity: "none",
  },
  {
    id: "pipeline.spawnRequested.v1",
    kind: "signal",
    callers: ["session.RunWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.startWait.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.successorRequested.v1",
    kind: "signal",
    callers: ["session.RunWorkflow"],
    identity: "commandKey",
  },
  {
    id: "pipeline.takeTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "pipeline.validatorRequested.v1",
    kind: "signal",
    callers: ["checkIn.dispatcher"],
    identity: "none",
  },
  {
    id: "projects.create.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "requestIdentity",
  },
  {
    id: "publication.plan.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "operationKey",
  },
  {
    id: "publication.readBack.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "operationKey",
  },
  {
    id: "recovery.checkDivergence.v1",
    kind: "activity",
    execution: "control",
    callers: ["recovery.ReconcileWorkflow", "pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "recovery.ingestJournal.v1",
    kind: "activity",
    execution: "control",
    callers: ["recovery.ReconcileWorkflow", "session.RunWorkflow"],
    identity: "none",
  },
  {
    id: "releases.applyMigration.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "releases.approvalResolved.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "operationKey",
  },
  {
    id: "releases.assessImpact.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "none",
  },
  {
    id: "releases.checkMigration.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "releases.checkRetirement.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "none",
  },
  {
    id: "releases.commitSelection.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "commandId",
  },
  {
    id: "releases.exposureChanged.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "none",
  },
  {
    id: "releases.freeze.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "commandId",
  },
  {
    id: "releases.haltSelection.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "commandId",
  },
  {
    id: "releases.healthChanged.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "none",
  },
  {
    id: "releases.readExposureReport.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "none",
  },
  {
    id: "releases.recordIncident.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "commandId",
  },
  {
    id: "releases.reserveBuildSlots.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "releases.resolveItemManifest.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "releases.resolveRuntime.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "session.RunWorkflow"],
    identity: "workflowEffectSeq",
  },
  {
    id: "releases.revoked.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "commandId",
  },
  {
    id: "releases.rollbackRequested.v1",
    kind: "signal",
    callers: ["promotion.dispatcher"],
    identity: "commandId",
  },
  {
    id: "releases.runEvaluations.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "releases.setCanarySelection.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "commandId",
  },
  {
    id: "releases.validateProjectOverrides.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "none",
  },
  {
    id: "releases.verifyComponents.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "none",
  },
  {
    id: "releases.verifyDeployment.v1",
    kind: "activity",
    execution: "control",
    callers: ["promotion.PromotionWorkflow"],
    identity: "operationKey",
  },
  {
    id: "remediation.quarantine.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "remediation.rebuildDerived.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "remediation.tombstone.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandId",
  },
  {
    id: "remediation.verifyRotation.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "scheduling.admit.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "requestIdentity",
  },
  {
    id: "scheduling.chooseProfile.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "none",
  },
  {
    id: "scheduling.release.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "requestIdentity",
  },
  {
    id: "session.RunWorkflow.v1",
    kind: "child",
    execution: "workflow",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.abandonTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "logicalTurn",
  },
  {
    id: "session.approvalResolved.v1",
    kind: "signal",
    callers: ["humanDesk.dispatcher"],
    identity: "operationKey",
  },
  {
    id: "session.bindRunToken.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "fence",
  },
  {
    id: "session.checkInGate.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.commitTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "logicalTurn",
  },
  {
    id: "session.fenceAttempt.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "requestIdentity",
  },
  {
    id: "session.mailboxReady.v1",
    kind: "signal",
    callers: ["messaging.dispatcher"],
    identity: "none",
  },
  {
    id: "session.meterTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "logicalTurnAndFence",
  },
  {
    id: "session.pollQuota.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "session.prepareCommit.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "logicalTurnAndFence",
  },
  {
    id: "session.probe.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    identity: "requestIdentity",
    authority: "workflowControl",
  },
  {
    id: "session.provision.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "fence",
  },
  {
    id: "session.readJournal.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow", "recovery.ReconcileWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "session.readTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "session.recordAssembly.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "fence",
  },
  {
    id: "session.recordTransition.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "workflowEffectSeq",
  },
  {
    id: "session.reproduce.v1",
    kind: "activity",
    execution: "host",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.reserveTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "requestIdentity",
  },
  {
    id: "session.runCommand.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandKeyOrCauseRef",
  },
  {
    id: "session.runFenced.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.runTurn.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    authority: "activeAttempt",
    identity: "logicalTurnAndFence",
  },
  {
    id: "session.snapshotActivated.v1",
    kind: "signal",
    callers: ["settings.dispatcher"],
    identity: "none",
  },
  {
    id: "session.spawnResolved.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.successorStarted.v1",
    kind: "signal",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "none",
  },
  {
    id: "session.teardown.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "session.workerStatus.v1",
    kind: "activity",
    execution: "host",
    callers: ["session.RunWorkflow"],
    authority: "workflowControl",
    identity: "none",
  },
  {
    id: "settings.recordItemExtension.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow"],
    identity: "commandKey",
  },
  {
    id: "settings.snapshot.v1",
    kind: "activity",
    execution: "control",
    callers: ["pipeline.WorkItemWorkflow", "session.RunWorkflow"],
    identity: "none",
  },
  {
    id: "usage.observe.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    identity: "none",
    authority: "workflowControl",
  },
  {
    id: "usage.quotaState.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    identity: "none",
    authority: "workflowControl",
  },
  {
    id: "usage.recordQuotaTurn.v1",
    kind: "activity",
    execution: "control",
    callers: ["session.RunWorkflow"],
    identity: "logicalTurnAndFence",
    authority: "workflowControl",
  },
];

/**
 * Declarations with `identity: "requestIdentity"` carry a required `requestId` (`urn:factory:common:Id:1`)
 * on their input schema unless the operation admits a caller-identified entity whose own ID is the retry key,
 * stated here with its reason and verified against the input schema.
 */
const STATED_REQUEST_IDENTITY_FIELDS: Readonly<
  Record<string, { readonly field: string; readonly ref?: string; readonly reason: string }>
> = {
  "context.recordSummary.v1": {
    field: "runId",
    ref: "urn:factory:common:RunId:1",
    reason: "RecordSummaryRequest uses runId so repeated summary calls for the same run return the stored summary",
  },
  "gate.verifyRepair.v1": {
    field: "revisionRef",
    reason: "Retries for the same accepted revision recover its repair and proof",
  },
  "intake.startRepair.v1": {
    field: "revisionRef",
    reason: "Retries for the same accepted revision recover its repair and proof",
  },
  "gate.verifyMain.v1": {
    field: "revisionRef",
    reason: "Retries for the same accepted revision recover its first green result",
  },
  "intake.admitLinked.v1": {
    field: "intakeId",
    reason: "LinkedIntakeRequest carries the caller-allocated intakeId that keeps a repeated admission one admission",
  },
  "pipeline.advanceDelegation.v1": {
    field: "writerRunId",
    ref: "urn:factory:common:RunId:1",
    reason: "A writer publishes once. Its run identifies the request, with the part index for each subsequent end",
  },
  "pipeline.endWait.v1": {
    field: "traversalId",
    reason: "Repeating the request for this traversal keeps its place in line or recovers its grant",
  },
  "pipeline.spawnRequested.v1": {
    field: "requestIdentity",
    ref: "urn:factory:common:RequestIdentity:1",
    reason: "A spawn retries the same publication slot of the same logical turn at its ladder step",
  },
  "pipeline.startWait.v1": {
    field: "traversalId",
    reason: "A repeat for this traversal keeps the original wait time",
  },
  "pipeline.takeTurn.v1": {
    field: "claimId",
    reason: "The workflow reuses its claimId to recover a grant whose answer was lost",
  },
};

function stripTs(sourceText: string) {
  return new Bun.Transpiler({ loader: "ts" }).transformSync(sourceText);
}
function checkWorkflowSafeAst(sourceText: string, allowedReExports: ReadonlySet<string>): readonly string[] {
  const js = stripTs(sourceText);
  const ast: unknown = parseJs(js, { ecmaVersion: "latest", sourceType: "module" });
  const violations: string[] = [];
  const sourceValue = (node: Readonly<Record<string, unknown>>): string => {
    const src = node.source;
    return isRecord(src) && typeof src.value === "string" ? src.value : "<unknown>";
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;
    if (value.type === "ImportDeclaration") {
      violations.push(`runtime import from ${sourceValue(value)}`);
    } else if (value.type === "ExportAllDeclaration") {
      const spec = sourceValue(value);
      if (!allowedReExports.has(spec)) violations.push(`runtime re-export from ${spec}`);
    } else if (value.type === "ExportNamedDeclaration" && value.source !== null && value.source !== undefined) {
      const spec = sourceValue(value);
      if (!allowedReExports.has(spec)) violations.push(`runtime re-export from ${spec}`);
    } else if (value.type === "ImportExpression") {
      violations.push("dynamic import() call");
    } else if (
      value.type === "CallExpression" &&
      isRecord(value.callee) &&
      value.callee.type === "Identifier" &&
      value.callee.name === "require"
    ) {
      violations.push("require() call");
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(ast);
  return violations;
}

describe("temporal", () => {
  // A pending validator retries the same assessment. Reusing an identity with changed input conflicts.
  it("the catalogue distinguishes a pending assessment from conflicting messaging retries", () => {
    const { declarations } = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    const failures = (id: string) => declarations.find((d) => d.id === id)?.failures;
    if (!failures("checkIn.assess.v1")?.includes("validator_pending")) expect.unreachable();
    if (HTTP_STATUS.validator_pending !== 503) expect.unreachable();
    if (!failures("messaging.resolveWait.v1")?.includes("IDEMPOTENCY_CONFLICT")) expect.unreachable();
  });

  // Why: Workers need a shared retry policy for a lost turn.
  it("runTurn declares turn_lost as a shared service failure", () => {
    const { declarations } = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    const runTurn = declarations.find((d) => d.id === "session.runTurn.v1");
    if (!runTurn?.failures.includes("turn_lost")) expect.unreachable();
    if (HTTP_STATUS.turn_lost !== 503) expect.unreachable();
  });

  // Why: Retry keys and callers determine who can repeat a workflow operation.
  it("RunWorkflow activities declare retry identities, authority and conflicting writes", () => {
    const { declarations } = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    const actual = declarations.filter(
      (d) =>
        d.kind === "activity" &&
        d.callers.includes("session.RunWorkflow") &&
        /^(session|messaging|scheduling|usage)\./.test(d.id),
    );
    const expected = EXPECTED_DECLARATIONS.filter((d) => d.authority !== undefined);
    expect<unknown>(actual.map(({ id, identity, authority }) => ({ id, identity, authority }))).toStrictEqual(
      expected.map(({ id, identity, authority }) => ({ id, identity, authority })),
    );
    for (const { id, identity, authority, failures } of actual) {
      if (identity !== "none") if (!failures.includes("IDEMPOTENCY_CONFLICT")) expect.unreachable(id);
      if (authority === "activeAttempt") if (!failures.includes("attempt_superseded")) expect.unreachable(id);
    }
    expect(declarations.find((d) => d.id === "session.recordAssembly.v1")?.output).toStrictEqual([
      "urn:factory:session:AssemblyReceipt:1",
      "urn:factory:session:AssemblyRefusal:1",
    ]);
  });

  // Why: the pending list is the remaining work, so it must exclude obsolete declarations.
  it("the catalogue lists pending Temporal names separately from declarations", () => {
    const catalogue = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    expect(catalogue.pending).toStrictEqual([
      "lease.granted",
      "recovery.rebuildProjection",
      "releases.selfTest",
      "usage.recordSpend",
    ]);
  });

  // Only cancel can originate without an owner command, for example when a task becomes stale.
  it("checkSignal accepts only the closed run command payload", () => {
    const command = signals["session.runCommand.v1"];
    const commandKey = "00000000-0000-4000-8000-000000000001";
    const stop = { kind: "stop", commandKey, reason: "reason-1" };
    const cancel = { kind: "cancel", commandKey };
    const resume = { kind: "resume", commandKey };
    const causeRef = "task-1";
    for (const payload of [stop, cancel, resume, { kind: "cancel", causeRef }]) {
      expect<unknown>(checkSignal(command, { projectId: "proj-1", ...payload })).toStrictEqual({
        projectId: "proj-1",
        ...payload,
      });
    }
    for (const payload of [
      { ...stop, kind: "pause" },
      { kind: "stop" },
      { kind: "stop", commandId: "cmd-1" },
      { kind: "stop", causeRef },
      { kind: "resume", causeRef },
      { kind: "cancel" },
      { ...cancel, causeRef },
      { ...stop, commandKey: "cmd-1" },
      { ...stop, reason: "inline reason text" },
      { ...stop, runId: "run-1" },
    ]) {
      expect(() => checkSignal(command, { projectId: "proj-1", ...payload })).toThrow(SignalContractError);
    }
  });

  // Retirement can park an item before a migration plan exists. Either source can prompt the check.
  it("migration requires one scoped command or trigger, independently of the plan", () => {
    const signal = signals["pipeline.migrationRequired.v1"];
    const item = { projectId: "proj-1", itemId: "item-1" };
    const plan = { targetManifestRef: "manifest-2", planRef: "plan-1" };
    const commandKey = "00000000-0000-4000-8000-000000000001";
    const triggerRef = "retirement-1";
    for (const identity of [{ commandKey }, { triggerRef }]) {
      for (const payload of [
        { ...item, ...identity },
        { ...item, ...identity, ...plan },
      ]) {
        expect<unknown>(checkSignal(signal, payload)).toStrictEqual(payload);
      }
    }
    for (const payload of [
      item,
      { ...item, commandKey, triggerRef },
      { ...item, ...plan, commandId: "cmd-1" },
      { ...item, commandKey: "cmd-1" },
    ]) {
      expect(() => checkSignal(signal, payload)).toThrow(SignalContractError);
    }
  });

  describe("with dir", () => {
    const makeFixture = () => copyInputs("temporal");
    let dir: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      dir = makeFixture();
      closeFixture = () => rmSync(dir, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    // Why: An unfinished declaration must not become callable.
    it("declaring a pending Temporal name fails until it is removed from the list", () => {
      const rel = "temporal/activities/releases.selfTest.v1.yaml";
      const source = readFileSync(join(dir, "temporal/activities/session.fenceAttempt.v1.yaml"), "utf8");
      writeFileSync(join(dir, rel), source.replace("session.fenceAttempt.v1", "releases.selfTest.v1"));
      const run = findings(dir);
      if (run.code !== 1) expect.unreachable();
      expect(run.found).toStrictEqual([`pending-resolved ${rel}`]);
    });
  });

  // Why: C6 and preflight depend on catalogue.json carrying every Temporal declaration with its
  // RFC 8785 bundled schema digests, and every requestIdentity declaration must name an input schema
  // with a required Id field so retries can be recognized as repeats.
  it("catalogue.json matches the exact declaration inventory and bundled schema digests", () => {
    const catalogue = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    if (catalogue.version !== 1) expect.unreachable();
    if (!(catalogue.rules.length > 0)) expect.unreachable();

    // Exact independent declaration inventory: kind, execution, callers and retry identity.
    const actualInventory: ExpectedDeclaration[] = catalogue.declarations.map((d) => ({
      id: d.id,
      kind: d.kind,
      ...(d.execution !== undefined ? { execution: d.execution } : {}),
      callers: d.callers,
      identity: d.identity,
    }));
    expect(actualInventory).toStrictEqual(EXPECTED_DECLARATIONS.map(({ authority: _authority, ...entry }) => entry));

    // Exported name tuples match the independent inventory.
    expect<unknown>([...activityNames]).toStrictEqual(
      EXPECTED_DECLARATIONS.filter((d) => d.kind === "activity").map((d) => d.id),
    );
    expect<unknown>([...childNames]).toStrictEqual(
      EXPECTED_DECLARATIONS.filter((d) => d.kind === "child").map((d) => d.id),
    );
    expect<unknown>([...signalNames]).toStrictEqual(
      EXPECTED_DECLARATIONS.filter((d) => d.kind === "signal").map((d) => d.id),
    );
    expect<unknown>([...updateNames]).toStrictEqual(
      EXPECTED_DECLARATIONS.filter((d) => d.kind === "update").map((d) => d.id),
    );

    // Independently recompute every schema digest from its canonical bundled component.
    const { schemas } = lintedSchemas(PACKAGE);
    if (!(schemas !== undefined)) expect.unreachable("schemas must lint clean");
    const expanded = expand(schemas);
    const expandedById = new Map(expanded.map((s) => [String(s.schema.$id), s.schema]));
    const bundled = bundle(expanded);
    const bundledDigest = (schemaId: string): string => {
      const parsed = parseId(schemaId);
      if (!(parsed !== undefined)) expect.unreachable(`invalid schema ID ${schemaId}`);
      const component = bundled[`${parsed.name}_v${parsed.major}`];
      if (!(component !== undefined)) expect.unreachable(`missing bundled component for ${schemaId}`);
      return digest(component);
    };

    for (const [id, entry] of Object.entries(catalogue.schemas)) {
      expect(entry.digest, `catalogue.schemas[${id}].digest must hash the bundled component`).toBe(bundledDigest(id));
    }
    for (const decl of catalogue.declarations) {
      expect(decl.inputDigest, `inputDigest mismatch for ${decl.id}`).toBe(bundledDigest(decl.input));
      for (const outId of decl.output) {
        expect(decl.outputDigests[outId], `outputDigest mismatch for ${decl.id} -> ${outId}`).toBe(
          bundledDigest(outId),
        );
      }
    }

    // Every declaration with identity `requestIdentity` must carry a required `Id` field on its input schema.
    const declById = new Map(catalogue.declarations.map((d) => [d.id, d]));
    for (const [declId, stated] of Object.entries(STATED_REQUEST_IDENTITY_FIELDS)) {
      const decl = declById.get(declId);
      expect(decl?.identity, `${declId} must declare identity: requestIdentity`).toBe("requestIdentity");
      expect(stated.field, `${declId} already uses default requestId; omit from alternate map`).not.toBe("requestId");
      if (!(stated.reason.trim().length > 0))
        expect.unreachable(`${declId} alternate identity field must state a reason`);
    }
    const missingRequestIdentity: string[] = [];
    const fenceRef = "urn:factory:common:Fence:1";
    const idRef = "urn:factory:common:Id:1";
    const identityRefs: Readonly<Record<string, Readonly<Record<string, string>>>> = {
      fence: { fence: fenceRef },
      deliveryId: { deliveryId: idRef },
      logicalTurnAndFence: { logicalTurn: "urn:factory:common:LogicalTurn:1", fence: fenceRef },
      fenceAndBatchId: { fence: fenceRef, batchId: idRef },
    };
    for (const decl of catalogue.declarations) {
      // Provision takes an AssemblyReceipt with the fence fields at the top level.
      if (decl.id === "session.provision.v1") {
        const receipt = expandedById.get(decl.input);
        const fence = expandedById.get(fenceRef);
        if (!(receipt && Array.isArray(receipt.required) && isRecord(receipt.properties))) expect.unreachable();
        if (!(fence && Array.isArray(fence.required) && isRecord(fence.properties))) expect.unreachable();
        for (const field of fence.required) {
          if (!(typeof field === "string" && receipt.required.includes(field))) expect.unreachable();
          expect(receipt.properties[field]).toStrictEqual(fence.properties[field]);
        }
        continue;
      }
      const stated = STATED_REQUEST_IDENTITY_FIELDS[decl.id];
      const fields =
        decl.identity === "requestIdentity"
          ? { [stated?.field ?? "requestId"]: stated?.ref ?? idRef }
          : identityRefs[decl.identity];
      if (!fields) continue;
      const inputSchema = expandedById.get(decl.input);
      const branches = isRecord(inputSchema) && Array.isArray(inputSchema.oneOf) ? inputSchema.oneOf : [inputSchema];
      for (const branch of branches) {
        for (const [field, expectedRef] of Object.entries(fields)) {
          if (
            !isRecord(branch) ||
            branch.type !== "object" ||
            !Array.isArray(branch.required) ||
            !branch.required.includes(field) ||
            !isRecord(branch.properties) ||
            !isRecord(branch.properties[field]) ||
            branch.properties[field].$ref !== expectedRef
          ) {
            missingRequestIdentity.push(`${decl.id} (${decl.input}): missing required ${field} ($ref ${expectedRef})`);
          }
        }
      }
    }
    expect(missingRequestIdentity).toStrictEqual([]);

    // Pipeline approval resolution uses its own schema name so it stays distinct from releases.ApprovalResolved.
    if (declById.get("pipeline.approvalResolved.v1")?.input !== "urn:factory:pipeline:PipelineApprovalResolved:1")
      expect.unreachable();
    if (declById.get("releases.approvalResolved.v1")?.input !== "urn:factory:releases:ApprovalResolved:1")
      expect.unreachable();
    // Sequence numbers and workflow IDs are project-local, including in a shared Temporal namespace.
    const SEQUENCE_IDENTITY_FIELDS: Readonly<Record<string, readonly [string, string]>> = {
      stepNoticeSeq: ["stepId", "noticeSeq"],
      stepObservationSeq: ["stepId", "observationSeq"],
      workflowEffectSeq: ["workflowId", "effectSeq"],
    };
    const missingSequenceIdentity: string[] = [];
    for (const decl of catalogue.declarations) {
      const pair = SEQUENCE_IDENTITY_FIELDS[decl.identity];
      if (pair === undefined) continue;
      const inputSchema = expandedById.get(decl.input);
      const required = isRecord(inputSchema) && Array.isArray(inputSchema.required) ? inputSchema.required : [];
      const props = isRecord(inputSchema) && isRecord(inputSchema.properties) ? inputSchema.properties : undefined;
      const project = props?.projectId;
      const scope = props?.scope;
      if (
        !(required.includes("projectId") && isRecord(project) && project.$ref === "urn:factory:common:ProjectId:1") &&
        !(required.includes("scope") && isRecord(scope) && scope.$ref === "urn:factory:common:Scope:1")
      ) {
        missingSequenceIdentity.push(`${decl.id} (${decl.input}): missing required project scope for ${decl.identity}`);
      }
      for (const field of pair) {
        if (!required.includes(field) || props === undefined || !isRecord(props[field])) {
          missingSequenceIdentity.push(`${decl.id} (${decl.input}): missing required ${field} for ${decl.identity}`);
        }
      }
    }
    expect(missingSequenceIdentity).toStrictEqual([]);
  });

  // Why: Conflicting release decisions must remain distinguishable from ordinary failures.
  it("release resolution and migration declare a conflict when an effect key is reused with changed input", () => {
    const catalogue = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
    for (const id of ["releases.resolveRuntime.v1", "releases.checkMigration.v1"]) {
      const declaration = catalogue.declarations.find((entry) => entry.id === id);
      if (!declaration?.failures.includes("IDEMPOTENCY_CONFLICT")) expect.unreachable(id);
    }
  });

  // Why: workflow bundles import `./temporal`; any runtime import or re-export (validators, node:*,
  // ajv, Temporal SDK) would break workflow determinism or bloat the workflow bundle allowlist.
  it("./temporal imports types only, has no runtime re-exports, and exports typed refs for every kind", () => {
    const entrySource = readFileSync(TEMPORAL_ENTRY, "utf8");
    expect(checkWorkflowSafeAst(entrySource, new Set(["../documents/temporal.ts"]))).toStrictEqual([]);

    const docSource = readFileSync(TEMPORAL_DOC, "utf8");
    expect(checkWorkflowSafeAst(docSource, new Set())).toStrictEqual([]);

    // Negative proof: a runtime re-export such as `export * from "../src/activity.ts"` is caught.
    const poisoned = `${entrySource}\nexport * from "../src/activity.ts";\n`;
    expect(checkWorkflowSafeAst(poisoned, new Set(["../documents/temporal.ts"]))).toStrictEqual([
      "runtime re-export from ../src/activity.ts",
    ]);

    if (activities["session.commitTurn.v1"].execution !== "control") expect.unreachable();
    if (activities["session.runTurn.v1"].execution !== "host") expect.unreachable();
    if (children["session.RunWorkflow.v1"].execution !== "workflow") expect.unreachable();
    if (signals["session.runFenced.v1"].kind !== "signal") expect.unreachable();
    if (updates["pipeline.ownerCommand.v1"].kind !== "update") expect.unreachable();
  });

  // Why: generated import ordering must not depend on locale collation (e.g. Czech sorts "ch" after "h").
  it("generated temporal.ts import order is locale-independent", () => {
    const originalLocaleCompare = String.prototype.localeCompare;
    // Simulate Czech collation where "ch" sorts after "h".
    const czech = new Intl.Collator("cs-CZ");
    String.prototype.localeCompare = function (that: string): number {
      return czech.compare(String(this), that);
    };
    let renderedCzech: string | undefined;
    try {
      renderedCzech = buildTemporal(PACKAGE, inputs).documents.get("documents/temporal.ts");
    } finally {
      String.prototype.localeCompare = originalLocaleCompare;
    }
    const renderedDefault = buildTemporal(PACKAGE, inputs).documents.get("documents/temporal.ts");
    if (!(renderedCzech !== undefined && renderedDefault !== undefined)) expect.unreachable();
    if (renderedCzech !== renderedDefault) expect.unreachable();
  });

  // Why: only session.commitTurn.v1 holds the single-writer co_writes exception; a second checkpoint
  // writer must be rejected by the declaration lint.
  it("co_writes on any declaration other than session.commitTurn.v1 fails the temporal check", () => {
    const rel = "temporal/activities/session.reserveTurn.v1.yaml";
    const r = withDeclEdit(rel, (text) => `${text}co_writes:\n  tables:\n    - deliveries\n`);
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual([`co-writes-forbidden ${rel}`]);
  });

  // Why: declaration metadata must use closed identity, authority and ProblemCode vocabularies so
  // typos never silently disable authority checks or error mapping.
  it("unknown identity, authority, failure code or schema each fail the temporal check", () => {
    const rel = "temporal/activities/session.fenceAttempt.v1.yaml";

    const badIdentity = withDeclEdit(rel, (t) => t.replace("identity: requestIdentity", "identity: inventedKey"));
    if (badIdentity.code !== 1) expect.unreachable();
    expect(badIdentity.found).toStrictEqual([`malformed ${rel}`]);

    const badAuthority = withDeclEdit(rel, (t) => t.replace("authority: workflowControl", "authority: rootAdmin"));
    if (badAuthority.code !== 1) expect.unreachable();
    expect(badAuthority.found).toStrictEqual([`malformed ${rel}`]);

    const badFailure = withDeclEdit(rel, (t) => t.replace("attempt_superseded", "not_a_problem_code"));
    if (badFailure.code !== 1) expect.unreachable();
    expect(badFailure.found).toStrictEqual([`unknown-failure ${rel}`]);

    const badSchema = withDeclEdit(rel, (t) => t.replace("urn:factory:common:Fence:1", "urn:factory:common:NoSuch:1"));
    if (badSchema.code !== 1) expect.unreachable();
    expect(badSchema.found).toStrictEqual([`unknown-schema ${rel}`]);
  });

  // Why: signals carry no execution or output and must name receivers; breaking any of those breaks C6.
  it("kind-specific rules reject a signal with an output or an activity without execution", () => {
    const sig = "temporal/signals/session.runFenced.v1.yaml";
    const sigWithOut = withDeclEdit(sig, (t) => `${t}output: urn:factory:common:Fence:1\n`);
    if (sigWithOut.code !== 1) expect.unreachable();
    expect(sigWithOut.found).toStrictEqual([`output-kind ${sig}`]);

    const act = "temporal/activities/session.fenceAttempt.v1.yaml";
    const actNoExec = withDeclEdit(act, (t) => t.replace("execution: control\n", ""));
    if (actNoExec.code !== 1) expect.unreachable();
    expect(actNoExec.found).toStrictEqual([`execution-kind ${act}`]);
  });

  // Why: generated Temporal outputs must stay fresh; hand-editing temporal.ts or catalogue.json or
  // deleting temporal/ must fail the gate.
  it("edited temporal outputs fail freshness and deleting temporal/ fails the temporal check", () => {
    const dir = copyInputs("temporal", { documents: true });
    try {
      writeFileSync(
        join(dir, "documents", "catalogue.json"),
        `${readFileSync(join(dir, "documents", "catalogue.json"), "utf8")} `,
      );
      expect(documentFindings(dir, "temporal")).toStrictEqual(["stale documents/catalogue.json"]);

      rmSync(join(dir, "temporal"), { recursive: true, force: true });
      const missing = findings(dir);
      if (missing.code !== 1) expect.unreachable();
      expect(missing.found).toStrictEqual(["missing temporal"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Why: implementActivity is the runtime boundary around every activity; valid input and result must
  // pass through, while invalid input must fail as non-retryable invalid_request before fn runs, and
  // an invalid result must fail as non-retryable contract_violation.
  it("implementActivity accepts valid I/O and rejects invalid input and invalid result", async () => {
    const rawInput: unknown = {
      variant: "new_attempt",
      requestId: "bump-1",
      projectId: "proj-1",
      runId: "run-1",
      attemptId: "att-2",
    };
    if (!validateAttemptRequest(rawInput)) expect.unreachable();

    let called = 0;
    const wrapped = implementActivity(activities["session.fenceAttempt.v1"], async (input) => {
      called += 1;
      const rawFence: unknown = {
        runId: input.runId,
        attemptId: input.variant === "new_attempt" ? input.attemptId : "att-0",
        generation: 3,
      };
      if (!validateFence(rawFence)) expect.unreachable();
      return rawFence;
    });

    const out = await wrapped.run(rawInput);
    expect<unknown>(out).toStrictEqual({ runId: "run-1", attemptId: "att-2", generation: 3 });
    if (called !== 1) expect.unreachable();

    // Invalid input (missing required variant + extra field): must reject before invoking fn.

    await expect((() => wrapped.run(Object.assign({ ...rawInput }, { extra: true })))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "invalid_request") expect.unreachable();
        if (err.nonRetryable !== true) expect.unreachable();
        if (err.activity !== "session.fenceAttempt.v1") expect.unreachable();
        if (!(err.details.length > 0)) expect.unreachable();
        return true;
      }),
    );
    expect(called, "handler must not run when input is invalid").toBe(1);

    // Invalid result returned by handler: must reject as contract_violation.
    const badResult = implementActivity("session.fenceAttempt.v1", async () => ({ ...out, generation: -5 }));
    await expect((() => badResult.run(rawInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (err.nonRetryable !== true) expect.unreachable();
        if (err.activity !== "session.fenceAttempt.v1") expect.unreachable();
        if (!(err.details.length > 0)) expect.unreachable();
        return true;
      }),
    );
  });

  // Why: An unaffected result must be justified by the requested runtime.
  it("runtime resolution accepts an unaffected result only for revocation", async () => {
    const result = { variant: "revocation_not_affecting", evidenceRef: "ev-2" } as const;
    const wrapped = implementActivity("releases.resolveRuntime.v1", async () => result);
    for (const fixture of ["stage", "availability", "session", "revocation"]) {
      const file = join(PACKAGE, "fixtures/valid/releases/ResolutionScope", `${fixture}.json`);
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!(isRecord(parsed) && validateResolutionScope(parsed.value))) expect.unreachable(fixture);
      const input = parsed.value;
      if (input.trigger.variant === "runtime_revoked") {
        expect(await wrapped.run(input)).toStrictEqual(result);
      } else {
        await expect((() => wrapped.run(input))()).rejects.toMatchObject({
          name: "ActivityContractError",
          code: "contract_violation",
          nonRetryable: true,
          activity: "releases.resolveRuntime.v1",
        });
      }
    }
  });

  // Why: effect.probe.v1 returns a union of two schemas (ProbeResult | ProbeFailure); the wrapper
  // must accept either valid member and reject anything that matches neither.
  it("implementActivity supports multi-schema union outputs such as effect.probe.v1", async () => {
    const rawProbeInput: unknown = {
      operationId: "op-1",
      stepId: "s-1",
      scope: { projectId: "proj-1", itemId: "item-1" },
      from: "observed",
    };
    if (!validateStepProbeRequest(rawProbeInput)) expect.unreachable();

    const presentProbe = implementActivity("effect.probe.v1", async () => ({
      variant: "absent" as const,
      authoritative: true,
      observedAt: "2026-12-22T10:05:00.000Z",
      evidenceRef: "ev-3",
    }));
    const failureProbe = implementActivity("effect.probe.v1", async () => ({
      code: "probe_timeout",
      retryable: true,
      observationRef: "obs-1",
    }));
    const brokenProbe = implementActivity("effect.probe.v1", async (input) => {
      const result = await presentProbe.run(input);
      Reflect.set(result, "variant", "unknown");
      return result;
    });
    const present = await presentProbe.run(rawProbeInput);
    if (!("variant" in present && present.variant === "absent")) expect.unreachable();
    const failure = await failureProbe.run(rawProbeInput);
    if (!("code" in failure && failure.code === "probe_timeout")) expect.unreachable();
    await expect((() => brokenProbe.run(rawProbeInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation"),
    );
  });

  // Why: registerActivities builds the activities object keyed by declared name so a worker registers
  // only wrapped activities and refuses duplicate registrations.
  it("registerActivities builds a keyed activities object and rejects duplicates", async () => {
    const a1 = implementActivity("session.fenceAttempt.v1", async (input) => {
      const raw: unknown = {
        runId: input.runId,
        attemptId: input.variant === "new_attempt" ? input.attemptId : "att-0",
        generation: 1,
      };
      if (!validateFence(raw)) expect.unreachable();
      return raw;
    });
    const a2 = implementActivity("session.reserveTurn.v1", async (input) => {
      const raw: unknown = {
        projectId: input.projectId,
        assignmentId: input.assignmentId,
        logicalTurnSeq: 1,
      };
      if (!validateLogicalTurn(raw)) expect.unreachable();
      return raw;
    });

    const registered = registerActivities([a1, a2]);
    expect(Object.keys(registered).sort()).toStrictEqual(["session.fenceAttempt.v1", "session.reserveTurn.v1"]);
    const rawInput: unknown = {
      variant: "new_attempt",
      requestId: "bump-1",
      projectId: "proj-1",
      runId: "run-1",
      attemptId: "att-1",
    };
    if (!validateAttemptRequest(rawInput)) expect.unreachable();
    const fence = await registered["session.fenceAttempt.v1"](rawInput);
    if (fence.generation !== 1) expect.unreachable();

    expect(() => registerActivities([a1, a1])).toThrow(/duplicate activity registration/);
  });

  // Why: Ajv reads inherited properties on objects whose JSON serialization is `{}`; implementActivity
  // must normalize with plainJson before both input and output validation so invalid data cannot enter
  // a handler or escape as a successful result.
  it("implementActivity rejects inherited properties and non-plain values on input and output", async () => {
    let called = 0;
    const wrapped = implementActivity("projects.create.v1", async (input) => {
      called += 1;
      expect(Object.getPrototypeOf(input)).toBe(Object.prototype);
      return {
        projectId,
        createdAt: "2026-12-22T10:00:00.000Z",
      };
    });

    // Input whose required fields live only on its prototype (JSON.stringify === "{}").
    const inheritedInput = { requestId: "req-1", name: "alpha", kind: "ordinary" as const };
    Object.setPrototypeOf(inheritedInput, { ...inheritedInput });
    for (const key of Object.keys(inheritedInput)) Reflect.deleteProperty(inheritedInput, key);
    expect(JSON.stringify(inheritedInput)).toBe("{}");
    await expect((() => wrapped.run(inheritedInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "invalid_request") expect.unreachable();
        if (err.nonRetryable !== true) expect.unreachable();
        if (err.activity !== "projects.create.v1") expect.unreachable();
        if (!(err.details.length > 0)) expect.unreachable();
        return true;
      }),
    );
    expect(called, "handler must not run on inherited-property input").toBe(0);

    // Output whose required fields live only on its prototype (JSON.stringify === "{}").
    const badOutput = implementActivity("projects.create.v1", async () => {
      const result = { projectId, createdAt: "2026-12-22T10:00:00.000Z" };
      Object.setPrototypeOf(result, { ...result });
      Reflect.deleteProperty(result, "projectId");
      Reflect.deleteProperty(result, "createdAt");
      return result;
    });
    await expect((() => badOutput.run({ requestId: "req-1", name: "alpha", kind: "ordinary" }))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (err.nonRetryable !== true) expect.unreachable();
        if (err.activity !== "projects.create.v1") expect.unreachable();
        if (!(err.details.length > 0)) expect.unreachable();
        return true;
      }),
    );
  });

  // Why: implementActivity must enforce cross-field rules as well as schemas on inputs and outputs,
  // and must scope schema-specific rules so a voided human-desk ApprovalRef still passes.
  it("implementActivity enforces cross-field rules without falsely rejecting voided ApprovalRef", async () => {
    const gateAssess = implementActivity("gate.assess.v1", async () => ({
      variant: "failed" as const,
      assessmentRef: "assess-1",
      reasonCode: "ci_failed" as const,
    }));
    // Passes GateAssessmentInput schema, but fails gate-scope (ship gate missing traversalId).
    await expect(
      (() =>
        gateAssess.run({
          gateKind: "ship",
          scope: { projectId, itemId },
          operationKey: "op-1",
        }))(),
    ).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "invalid_request") expect.unreachable();
        if (!err.details.some((d) => d.includes("gate-scope"))) expect.unreachable();
        return true;
      }),
    );

    // approval.request.v1 returning a voided human-desk ApprovalRef (no voidCause) must pass.
    const requestApproval = implementActivity("approval.request.v1", async () => ({
      approvalId: "appr-1",
      scopeDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
      state: "voided" as const,
    }));
    const ref = await requestApproval.run({
      variant: "open",
      scope: { projectId, itemId },
      authorizationRef: "authz-1",
      proposalRef: "prop-1",
      approvalScope: {
        approvalId: "appr-1",
        kind: "gate",
        actorRef: { instanceId: "inst-1", actorId: "ship-service", kind: "service" },
        approverEligibilityRef: "elig-1",
        policyRevision: "pol-3",
        riskTier: "T3",
        evidenceRefs: ["ev-1"],
        evidenceDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777",
        steps: [
          {
            operationKey: "op-1",
            stepId: "merge",
            action: "vcs.pull_request.merge",
            targetRef: {
              system: "vcs",
              object: "example-org/example-repo#42",
              revision: "0000000000000000000000000000000000000001",
            },
            audience: "sha256:61ce62d8048af5878063323f3d0c278ee88908a7b25248eeedb31f1f9fd5913d",
            finalRepresentationDigest: "sha256:dedd592a2b5f571a8c6ce0b5e2c9e0309151f9b57439b52da7ae2cd86340b29e",
            artifactRevision: "0000000000000000000000000000000000000002",
            evidenceDigest: "sha256:ed8b930cb9a2b84cd723eb6a9bd131daf3a15c5d5fdc05f46e37d3900b251eb0",
            conditions: [
              { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
              { variant: "ci_green", parameters: { head: "0000000000000000000000000000000000000002" } },
            ],
            maximumInvocations: 1,
            stepScopeDigest: "sha256:5c50b35f2c3144888803757296afbe5438bdfdbb15fd73160aa710af71e05bf2",
          },
        ],
        scopeDigest: "sha256:668632f4f4f5ace08213476117b399ee1d6f0342e40f578d4569e7447207eb7f",
      },
    });
    if (ref.state !== "voided") expect.unreachable();

    // gate.assess.v1 must reject a verdict granting another operation or reusing previousApprovalId.
    const ownerScope = (operationKey: string, approvalId: string) => ({
      variant: "owner_required" as const,
      assessmentRef: "assess-1",
      reasons: ["policy_always_ask" as const],
      approvalScope: {
        approvalId,
        kind: "gate" as const,
        actorRef: { instanceId: "inst-1", actorId: "ship-service", kind: "service" as const },
        approverEligibilityRef: "elig-1",
        policyRevision: "pol-3",
        riskTier: "T3" as const,
        evidenceRefs: ["ev-1"],
        evidenceDigest: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
        steps: [
          {
            operationKey,
            stepId: "merge",
            action: "vcs.pull_request.merge",
            targetRef: {
              system: "vcs",
              object: "example-org/example-repo#42",
              revision: "0000000000000000000000000000000000000001",
            },
            audience: "sha256:61ce62d8048af5878063323f3d0c278ee88908a7b25248eeedb31f1f9fd5913d" as const,
            finalRepresentationDigest:
              "sha256:dedd592a2b5f571a8c6ce0b5e2c9e0309151f9b57439b52da7ae2cd86340b29e" as const,
            artifactRevision: "0000000000000000000000000000000000000002",
            evidenceDigest: "sha256:ed8b930cb9a2b84cd723eb6a9bd131daf3a15c5d5fdc05f46e37d3900b251eb0" as const,
            conditions: [
              { variant: "base_precondition", parameters: { base: "0000000000000000000000000000000000000001" } },
              { variant: "ci_green", parameters: { head: "0000000000000000000000000000000000000002" } },
            ],
            maximumInvocations: 1 as const,
            stepScopeDigest: "sha256:5c50b35f2c3144888803757296afbe5438bdfdbb15fd73160aa710af71e05bf2" as const,
          },
        ],
        scopeDigest: "sha256:668632f4f4f5ace08213476117b399ee1d6f0342e40f578d4569e7447207eb7f" as const,
      },
    });
    const shipInput = {
      gateKind: "ship" as const,
      scope: {
        projectId,
        itemId,
        traversalId: "trav-1",
      },
      operationKey: "op-1",
      previousApprovalId: "appr-prev",
    };
    const crossOpAssess = implementActivity("gate.assess.v1", async () => ownerScope("op-0001", "appr-new"));
    await expect((() => crossOpAssess.run(shipInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (!err.details.some((d) => d.includes("gate-approval-bound"))) expect.unreachable();
        return true;
      }),
    );
    const reusedPrevAssess = implementActivity("gate.assess.v1", async () => ownerScope("op-1", "appr-prev"));
    await expect((() => reusedPrevAssess.run(shipInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (!err.details.some((d) => d.includes("gate-approval-bound"))) expect.unreachable();
        return true;
      }),
    );
    const validOwnerAssess = implementActivity("gate.assess.v1", async () => ownerScope("op-1", "appr-new"));
    const okVerdict = await validOwnerAssess.run(shipInput);
    if (okVerdict.variant !== "owner_required") expect.unreachable();

    // Mutating the handler's input object must not bypass post-handler pair checks.
    const mutatingAssess = implementActivity("gate.assess.v1", async (input) => {
      Reflect.set(input, "operationKey", "op-0001");
      Reflect.deleteProperty(input, "previousApprovalId");
      return ownerScope("op-0001", "appr-prev");
    });
    await expect((() => mutatingAssess.run(shipInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (!err.details.some((d) => d.includes("gate-approval-bound"))) expect.unreachable();
        return true;
      }),
    );

    // Unsupported gateKind (deploy) must fail with unsupported_gate_kind and never accept an approval.
    const deployInput = {
      gateKind: "deploy" as const,
      scope: { projectId },
      operationKey: "op-0001",
    };
    const deployOwnerAssess = implementActivity("gate.assess.v1", async () => ownerScope("op-0001", "appr-new"));
    await expect((() => deployOwnerAssess.run(deployInput))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof ActivityContractError)) expect.unreachable();
        if (err.code !== "contract_violation") expect.unreachable();
        if (!err.details.some((d) => d.includes("gate-approval-bound"))) expect.unreachable();
        return true;
      }),
    );
    const deployFailedAssess = implementActivity("gate.assess.v1", async () => ({
      variant: "failed" as const,
      assessmentRef: "assess-1",
      reasonCode: "unsupported_gate_kind" as const,
    }));
    const deployVerdict = await deployFailedAssess.run(deployInput);
    if (deployVerdict.variant !== "failed") expect.unreachable();
  });

  // Why: received Temporal signals must be checked for both schema and cross-field rules together;
  // a voided pipeline.approvalResolved.v1 without voidCause must fail, while a voided
  // releases.approvalResolved.v1 without voidCause must pass.
  it("checkSignal validates received signals against schema and cross-field rules together", () => {
    const digest = "sha256:7777777777777777777777777777777777777777777777777777777777777777";

    // Valid voided pipeline signal with voidCause passes and returns plain typed data.
    const okPipeline = checkSignal(signals["pipeline.approvalResolved.v1"], {
      projectId: "proj-1",
      approvalId: "appr-1",
      scopeDigest: digest,
      state: "voided",
      voidCause: "revoked",
    });
    if (okPipeline.state !== "voided") expect.unreachable();
    if (okPipeline.voidCause !== "revoked") expect.unreachable();

    // Valid voided releases signal without voidCause passes.
    const okRelease = checkSignal(signals["releases.approvalResolved.v1"], {
      approvalId: "appr-1",
      scopeDigest: digest,
      state: "voided",
    });
    if (okRelease.state !== "voided") expect.unreachable();

    // Pipeline signal voided without voidCause passes schema alone, but checkSignal rejects it by rule.
    expect(() =>
      checkSignal(signals["pipeline.approvalResolved.v1"], {
        projectId: "proj-1",
        approvalId: "appr-1",
        scopeDigest: digest,
        state: "voided",
      }),
    ).toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof SignalContractError)) expect.unreachable();
        if (err.code !== "invalid_signal") expect.unreachable();
        if (err.nonRetryable !== true) expect.unreachable();
        if (err.signal !== "pipeline.approvalResolved.v1") expect.unreachable();
        if (!err.details.some((d) => d.includes("approval-void-cause"))) expect.unreachable();
        return true;
      }),
    );

    // Pipeline signal approved with voidCause fails by rule.
    expect(() =>
      checkSignal("pipeline.approvalResolved.v1", {
        projectId: "proj-1",
        approvalId: "appr-1",
        scopeDigest: digest,
        state: "approved",
        voidCause: "revoked",
      }),
    ).toThrow(
      expect.toSatisfy((err: unknown) => {
        if (!(err instanceof SignalContractError)) expect.unreachable();
        if (!err.details.some((d) => d.includes("approval-void-cause"))) expect.unreachable();
        return true;
      }),
    );

    // Schema failure and inherited properties are rejected as SignalContractError.
    expect(() => checkSignal(signals["pipeline.approvalResolved.v1"], { approvalId: "appr-1" })).toThrow(
      SignalContractError,
    );
    const inherited: unknown = Object.create({ approvalId: "appr-1", scopeDigest: digest, state: "approved" });
    expect(() => checkSignal(signals["pipeline.approvalResolved.v1"], inherited)).toThrow(SignalContractError);
  });
});
