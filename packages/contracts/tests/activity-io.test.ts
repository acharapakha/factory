// Activity I/O shapes: every input and result of the activity, child-workflow, signal and Update
// declarations resolves to one authored schema, with a generated validator, and no node of it (or of
// what it refers to) admits an arbitrary value. The list below is provisional: it is replaced by the
// generated declarations once they exist.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import * as contracts from "../src/index.ts";

const SCHEMAS = join(resolve(import.meta.dirname, ".."), "schemas");

/** Each activity, child workflow, signal and Update: its input and result shape names (void: none). */
const DECLARATIONS: readonly (readonly [string, string, readonly string[]])[] = [
  ["intake.prepareAdmission.v1", "IntakeRef", ["AdmissionAssessment"]],
  ["settings.snapshot.v1", "SettingsSnapshotRequest", ["SettingsSnapshotResult"]],
  ["releases.resolveItemManifest.v1", "AdmissionScope", ["ItemManifest"]],
  ["releases.resolveRuntime.v1", "ResolutionScope", ["RuntimeResolution"]],
  ["releases.checkMigration.v1", "MigrationRequest", ["MigrationDisposition"]],
  ["session.RunWorkflow.v1", "RunStart", ["RunOutcome"]],
  ["humanDesk.HumanStepWorkflow.v1", "HumanStepStart", ["VerifiedHumanOutcome"]],
  ["humanDesk.observeStep.v1", "HumanStepObservationRequest", ["ExternalObservation"]],
  ["session.fenceAttempt.v1", "AttemptRequest", ["Fence"]],
  ["session.reserveTurn.v1", "TurnReservationRequest", ["LogicalTurn"]],
  ["session.abandonTurn.v1", "TurnAbandonRequest", ["TurnAbandonDisposition"]],
  ["session.recordAssembly.v1", "SessionAssembly", ["AssemblyReceipt"]],
  ["session.provision.v1", "AssemblyReceipt", ["ProvisionDisposition"]],
  ["session.runTurn.v1", "TurnExecution", ["TurnExecutionResult"]],
  ["session.readJournal.v1", "JournalRequest", ["JournalRef"]],
  ["session.pollQuota.v1", "QuotaPollRequest", ["QuotaObservation"]],
  ["session.commitTurn.v1", "TurnCommit", ["TurnDisposition"]],
  ["messaging.bindBatch.v1", "BatchRequest", ["BoundBatch"]],
  ["messaging.present.v1", "PresentationRequest", ["PresentationDisposition"]],
  ["messaging.redirect.v1", "RedirectRequest", ["DeliveryDisposition"]],
  ["messaging.scanMailbox.v1", "MailboxScanRequest", ["MailboxScanDisposition"]],
  ["usage.observe.v1", "QuotaObservation", ["ObservationDisposition"]],
  ["usage.quotaState.v1", "QuotaQuery", ["QuotaState"]],
  ["scheduling.admit.v1", "AdmissionRequest", ["SlotDisposition"]],
  ["scheduling.release.v1", "SlotRelease", ["ReleaseDisposition"]],
  ["checkIn.assess.v1", "AssessmentInput", ["AssessmentOutcome"]],
  ["lease.acquire.v1", "LeaseRequest", ["LeaseDisposition"]],
  ["knowledge.recordAdr.v1", "OutcomeInputs", ["ArchitectureOutcomeRef"]],
  ["publication.plan.v1", "ReviewedPlanRef", ["PublicationStepPlan"]],
  ["publication.readBack.v1", "PublicationRef", ["PublicationDisposition"]],
  ["intake.admitLinked.v1", "LinkedIntakeRequest", ["AdmissionResult"]],
  ["gate.assess.v1", "GateAssessmentInput", ["GateVerdict"]],
  ["approval.request.v1", "PolicyApprovalRequest", ["ApprovalRef"]],
  ["effect.propose.v1", "EffectProposal", ["ProposalReceipt"]],
  ["effect.dispatch.v1", "StepDispatchRequest", ["StepDisposition"]],
  ["effect.probe.v1", "StepProbeRequest", ["ProbeResult", "ProbeFailure"]],
  ["effect.reconcile.v1", "StepReconciliation", ["StepDisposition"]],
  ["recovery.ingestJournal.v1", "JournalRef", ["IngestionDisposition"]],
  ["recovery.checkDivergence.v1", "ReconciliationScope", ["DivergenceReport"]],
  ["releases.freeze.v1", "FreezeRequest", ["FrozenCandidate"]],
  ["releases.verifyComponents.v1", "VerifyComponentsRequest", ["ComponentVerification"]],
  ["releases.validateProjectOverrides.v1", "ValidateOverridesRequest", ["OverrideValidationReport"]],
  ["releases.runEvaluations.v1", "RunEvaluationsRequest", ["EvaluationReport"]],
  ["releases.reserveBuildSlots.v1", "ReserveBuildSlotsRequest", ["SlotReservation"]],
  ["releases.setCanarySelection.v1", "SetCanarySelectionRequest", ["SelectionPointer"]],
  ["releases.readExposureReport.v1", "ReadExposureReportRequest", ["ExposureReport"]],
  ["releases.verifyDeployment.v1", "VerifyDeploymentRequest", ["DeploymentVerification"]],
  ["releases.commitSelection.v1", "CommitSelectionRequest", ["SelectionCommit"]],
  ["releases.haltSelection.v1", "HaltSelectionRequest", ["HaltRecord"]],
  ["releases.assessImpact.v1", "AssessImpactRequest", ["ImpactAssessment"]],
  ["releases.recordIncident.v1", "RecordIncidentRequest", ["IncidentRecord"]],
  ["releases.checkRetirement.v1", "CheckRetirementRequest", ["RetirementCheck"]],
  ["pipeline.intakeReceived.v1", "BoundIntakeSignal", []],
  ["session.mailboxReady.v1", "MailboxWakeup", []],
  ["pipeline.ownerCommand.v1", "OwnerCommand", ["OwnerCommandDisposition"]],
  ["humanDesk.reportReceived.v1", "HumanReportRef", []],
  ["session.runFenced.v1", "RunFence", []],
  ["releases.approvalResolved.v1", "ApprovalResolved", []],
  ["releases.exposureChanged.v1", "ExposureChanged", []],
  ["releases.healthChanged.v1", "HealthChanged", []],
  ["releases.revoked.v1", "ReleaseRevoked", []],
  ["releases.rollbackRequested.v1", "RollbackRequested", []],
];

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The authored schema of each name, from schemas/<family>/<Name>.schema.yaml. */
function authored(): ReadonlyMap<string, Readonly<Record<string, unknown>>> {
  const byName = new Map<string, Readonly<Record<string, unknown>>>();
  for (const family of readdirSync(SCHEMAS)) {
    for (const file of readdirSync(join(SCHEMAS, family))) {
      const parsed: unknown = parse(readFileSync(join(SCHEMAS, family, file), "utf8"));
      assert.ok(isRecord(parsed), file);
      byName.set(file.replace(/\.schema\.yaml$/, ""), parsed);
    }
  }
  return byName;
}

/** The authored schemas by $id, so a walk can follow a reference. */
function byId(schemas: ReadonlyMap<string, Readonly<Record<string, unknown>>>): ReadonlyMap<string, unknown> {
  return new Map([...schemas.values()].map((s) => [String(s.$id), s]));
}

/**
 * Paths of nodes that admit an arbitrary value: no type, $ref, const, enum, union or generic, or an
 * array with no item schema. Follows each $ref once, so a referenced shape is checked too.
 */
function untyped(node: unknown, path: string, ids: ReadonlyMap<string, unknown>, seen: Set<string>): string[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => untyped(n, `${path}/${i}`, ids, seen));
  if (!isRecord(node)) return [];
  const found: string[] = [];
  const typed = ["type", "$ref", "const", "enum", "oneOf", "x-factory-generic"].some((k) => node[k] !== undefined);
  if (!typed) found.push(path === "" ? "/" : path);
  if (node.type === "array" && node.items === undefined) found.push(`${path}/items`);
  const ref = node.$ref;
  if (typeof ref === "string" && !seen.has(ref)) {
    seen.add(ref);
    found.push(...untyped(ids.get(ref), `${path}->${ref}`, ids, seen));
  }
  const props = node.properties;
  if (isRecord(props)) {
    for (const [k, v] of Object.entries(props)) found.push(...untyped(v, `${path}/${k}`, ids, seen));
  }
  for (const key of ["items", "additionalProperties"]) {
    if (isRecord(node[key])) found.push(...untyped(node[key], `${path}/${key}`, ids, seen));
  }
  if (Array.isArray(node.oneOf)) found.push(...untyped(node.oneOf, `${path}/oneOf`, ids, seen));
  return found;
}

// Why: a declaration whose input or result has no schema cannot be checked at the activity boundary,
// so a worker could accept or return any value.
test("every declared input and result resolves to a schema with a generated validator", () => {
  const schemas = authored();
  const exported: Readonly<Record<string, unknown>> = contracts;
  const missing: string[] = [];
  for (const [name, input, results] of DECLARATIONS) {
    for (const shape of [input, ...results]) {
      if (!schemas.has(shape) || typeof exported[`validate${shape}`] !== "function") missing.push(`${name}: ${shape}`);
    }
  }
  assert.deepEqual(missing, []);
});

// Why: an untyped node is a `payload: unknown` by another name; it lets arbitrary data cross the boundary.
test("no node of an activity input or result admits an arbitrary value", () => {
  const schemas = authored();
  const names = new Set(DECLARATIONS.flatMap(([, input, results]) => [input, ...results]));
  const ids = byId(schemas);
  const open = [...names].flatMap((n) => untyped(schemas.get(n), "", ids, new Set()).map((p) => `${n}${p}`));
  assert.deepEqual(open, []);
});
