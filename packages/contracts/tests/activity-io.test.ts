// Activity I/O shapes: every input and result of the activity, child-workflow, signal and Update
// declarations resolves to one authored schema, with a generated validator, and no node of it (or of
// what it refers to) admits an arbitrary value. The list below is provisional: it is replaced by the
// generated declarations once they exist.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { authorityFields, closureGaps, type Published } from "../scripts/authority.ts";
import { expand } from "../scripts/generate.ts";
import { type JsonObject, loadSchemas } from "../scripts/schemas.ts";
import * as contracts from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const SCHEMAS = join(PACKAGE, "schemas");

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

/** The published (expanded) form of every authored schema, by $id. */
function published(): Published {
  return new Map(expand(loadSchemas(PACKAGE).schemas).map((s) => [String(s.schema.$id), s.schema]));
}

/** The $id of an authored schema, by name. */
function idOf(schemas: Published, name: string): string {
  const found = [...schemas.values()].find((s) => s.title === name);
  assert.ok(found !== undefined, name);
  return String(found.$id);
}

// Why: an untyped node, an open map or an unpinned generic is a `payload: unknown` by another name; it lets
// arbitrary data cross the activity boundary.
test("no activity input or result, through its references, admits an arbitrary value", () => {
  const schemas = published();
  const names = new Set(DECLARATIONS.flatMap(([, input, results]) => [input, ...results]));
  assert.deepEqual(
    [...names].flatMap((n) => closureGaps(schemas, idOf(schemas, n))),
    [],
  );
});

// Why: the closure check must catch each escape it names, or the test above proves nothing.
test("the closure check refuses an open map, a typed additionalProperties, an untyped node and an unpinned generic", () => {
  const T = "urn:factory:t";
  const shape = (name: string, body: JsonObject): [string, JsonObject] => [
    `${T}:${name}:1`,
    { $id: `${T}:${name}:1`, title: name, ...body },
  ];
  const schemas: Published = new Map([
    shape("Open", { type: "object", additionalProperties: { type: "string" } }),
    shape("Untyped", { type: "object", additionalProperties: false, properties: { x: { description: "any" } } }),
    shape("Items", { type: "array" }),
    shape("Arg", { type: "string" }),
    shape("Other", { type: "string" }),
    shape("BoxOfArg", {
      type: "object",
      additionalProperties: false,
      properties: { schemaId: { const: `${T}:Other:1` } },
    }),
    shape("UsesBox", { type: "object", additionalProperties: false, properties: { b: { $ref: `${T}:BoxOfArg:1` } } }),
  ]);
  for (const name of ["Open", "Untyped", "Items", "UsesBox"]) {
    assert.notDeepEqual(closureGaps(schemas, `${T}:${name}:1`), [], name);
  }
});

// Why: an activity input that admits an authority field through a map key or an open object lets the caller
// choose its own actor, project, fence, labels or approvals (the tool catalogue's input-authority rule).
// Fields the design declares by name (a fence, a project) are the declared inputs and stay allowed.
test("no activity input admits an authority field through a pattern or an open object", () => {
  const schemas = published();
  const inputs = new Set(DECLARATIONS.map(([, input]) => input));
  assert.deepEqual(
    [...inputs].flatMap((n) => authorityFields(schemas, idOf(schemas, n), { byName: false })),
    [],
  );
});
