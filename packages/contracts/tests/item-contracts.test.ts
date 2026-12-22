import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as contracts from "../src/index.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fixture(path: string): Record<string, unknown> {
  const file = new URL(`../fixtures/valid/${path}.json`, import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(isRecord(parsed) && isRecord(parsed.value));
  return parsed.value;
}

function valid(name: string, value: unknown): boolean {
  return contracts.validateContract(`urn:factory:pipeline:${name}:1`, value).ok;
}

const item = { projectId: "proj-1", itemId: "item-1" };
const stageScope = { ...item, traversalId: "trav-1" };
const stage = { ...stageScope, stageId: "validate" };
const request = { ...stage, requestId: "req-1" };
const effect = { ...item, workflowId: "wi/item-1", effectSeq: 7 };
const command = { ...item, commandKey: "6f1c1d1e-2b3a-5c4d-8e9f-0a1b2c3d4e5f" };
const evidence = {
  ...stage,
  assessmentRef: "assessment-1",
  outputs: [{ outputId: "report", outputRef: "report-1" }],
  checkpoints: [{ checkpointId: "review", evidenceRef: "review-1" }],
};
const transition = {
  ...effect,
  fromState: "running",
  toState: "delivered",
  causation: { variant: "root", correlationId: "cor-1" },
  stageEvidence: evidence,
};

// Replaying a transition must identify the original item and the exact evidence cut.
test("delivery binds a stage assessment to the item's workflow effect", () => {
  assert.ok(valid("TransitionRecordRequest", transition));
  for (const change of [
    { workflowId: "wi/other" },
    { effectSeq: -1 },
    { itemId: "other", workflowId: "wi/other" },
    { projectId: "other" },
  ]) {
    assert.equal(valid("TransitionRecordRequest", { ...transition, ...change }), false);
  }
  const { stageEvidence, ...bare } = transition;
  assert.equal(valid("TransitionRecordRequest", bare), false);
  assert.equal(
    valid("TransitionRecordRequest", {
      ...transition,
      stageEvidence: {
        ...stageEvidence,
        checkpoints: [...stageEvidence.checkpoints, { checkpointId: "review", evidenceRef: "other" }],
      },
    }),
    false,
  );
});

// A different item's revision cannot be used to accept the next owner command.
test("a transition receipt belongs to the item", async () => {
  assert.ok(contracts.validateTransitionRecordRequest(transition));
  const result = fixture("pipeline/TransitionRecordReceipt/base");
  const other = { ...result, itemId: "item-2" };
  assert.ok(contracts.validateTransitionRecordReceipt(other));
  await assert.rejects(contracts.implementActivity("pipeline.recordTransition.v1", async () => other).run(transition), {
    code: "contract_violation",
  });
});

// An ordinary stage must not select its own gates or reuse evidence after rework.
test("only the requested traversal can supply a passing assessment", async () => {
  assert.ok(contracts.validateStageRequest(request));
  assert.equal(valid("StageRequest", { ...request, gates: [] }), false);
  const passed = { variant: "passed", evidence };
  assert.ok(contracts.validateStageAssessment(passed));
  const run = contracts.implementActivity("pipeline.assessStage.v1", async () => passed).run;
  assert.deepEqual(await run(request), passed);
  for (const field of ["projectId", "itemId", "stageId", "traversalId"]) {
    const changed: unknown = { ...request, [field]: "other" };
    assert.ok(contracts.validateStageRequest(changed));
    await assert.rejects(run(changed), { code: "contract_violation" });
  }
});

// A successor can consume only the check made at the closed boundary, never a caller's permission.
test("migration applies an earlier check at the same boundary", async () => {
  const input = { ...effect, checkEffectSeq: 6, boundaryTraversalId: "trav-1", nextStage: "validate" };
  const id = "urn:factory:releases:ApplyMigrationRequest:1";
  assert.ok(contracts.validateContract(id, input).ok);
  for (const change of [{ checkEffectSeq: 7 }, { authorization: "owner" }, { workflowId: "wi/other" }])
    assert.equal(contracts.validateContract(id, { ...input, ...change }).ok, false);
  assert.ok(contracts.validateApplyMigrationRequest(input));
  const applied = fixture("releases/MigrationApplied/basic");
  assert.ok(contracts.validateMigrationApplied(applied));
  const run = contracts.implementActivity("releases.applyMigration.v1", async () => applied).run;
  assert.deepEqual(await run(input), applied);
  await assert.rejects(run({ ...input, boundaryTraversalId: "trav-2" }), { code: "contract_violation" });
});

// Neither confirmation nor settlement of a stuck step is an approval grant.
test("owner decisions identify the proposed type or the cited operation step", () => {
  const confirm = { ...command, variant: "confirm_type", typeId: "ticket" };
  assert.ok(valid("OwnerCommand", confirm));
  assert.equal(valid("OwnerCommand", { ...confirm, workDefinition: {} }), false);
  const owner = { operationId: "op-1", stepId: "push", decision: "adopt", citationRef: "cit-1" };
  const resolve = { ...command, variant: "resolve_operation", operationId: owner.operationId };
  assert.ok(valid("OwnerCommand", resolve));
  assert.equal(valid("OwnerCommand", { ...resolve, ...owner }), false);
  assert.ok(
    contracts.validateContract("urn:factory:effects:StepReconciliation:1", {
      variant: "owner",
      scope: stageScope,
      ...owner,
    }).ok,
  );
  assert.equal(valid("OwnerCommand", { ...command, variant: "approve", approvalId: "a", state: "approved" }), false);
});

// A published message uses the stored intent selected by the desk.
test("a steer supplies the publication selectors", () => {
  const selectors = { messageId: "msg-1", intentRef: "intent-1" };
  const steer = { ...command, variant: "steer", ...selectors };
  assert.ok(valid("OwnerCommand", { ...steer, reviewedThrough: 2 }));
  assert.equal(valid("OwnerCommand", steer), false);
  assert.ok(
    contracts.validatePublishOwnerRequest({ projectId: item.projectId, commandKey: command.commandKey, ...selectors }),
  );
});

// An extension adds a finite number of traversals without replacing a counter.
test("a cited extension carries the same edge and increment into settings", () => {
  const delta = { edgeId: "fix", extraTraversals: 2, citationRef: "cit-1" };
  assert.ok(valid("OwnerCommand", { ...command, variant: "extend", ...delta }));
  assert.ok(contracts.validateItemExtensionRequest({ ...item, requestId: command.commandKey, ...delta }));
  assert.equal(valid("OwnerCommand", { ...command, variant: "extend", ...delta, extraTraversals: 0 }), false);
});

// A child can enter and leave several waits without finishing or giving up its assignment.
test("run wait changes identify the run and carry only the event's selectors", () => {
  const wait = { ...item, runId: "run-1", assignmentId: "asg-1", waitId: "wait-1", requestId: "req-1" };
  for (const event of [
    { variant: "slot_unavailable" },
    { variant: "slots_granted" },
    { variant: "ask_sent", askRef: "ask" },
    { variant: "answer" },
    { variant: "no_answer" },
    { variant: "approval_opened", approvalRef: "a" },
    { variant: "binding_exhausted" },
    { variant: "quota_reset" },
    { variant: "failover_decided" },
    { variant: "no_credential" },
    { variant: "credential_provided" },
    { variant: "lease_queued", resourceRef: "r" },
    { variant: "spawn_edge_taken", linkedItemId: "other" },
  ]) {
    assert.deepEqual(contracts.checkSignal("pipeline.runWait.v1", { ...wait, event }).event, event);
  }
  assert.equal(valid("RunWaitSignal", { ...wait, event: { variant: "ask_sent" } }), false);
  assert.equal(valid("RunWaitSignal", { ...wait, event: { variant: "approved" } }), false);
});

// The dispatcher must still wake an omitted waiter with an unresolved outcome.
test("linked delivery keeps project and source even for an empty disposition list", () => {
  const outcome = { sourceItemId: item.itemId, outcomeRef: "out-1", waitingItems: [] };
  assert.deepEqual(
    contracts.checkSignal("pipeline.linkedOutcome.v1", { projectId: item.projectId, outcome }).outcome,
    outcome,
  );
  assert.equal(valid("LinkedOutcomeSignal", { outcome }), false);
});

// A fresh proposal after rework must name its own merge step and current traversal.
test("ship planning rejects stale proposals and missing merge steps", async () => {
  const plan = fixture("ship/ShipPlan/basic");
  assert.ok(contracts.validateShipPlan(plan));
  assert.ok(contracts.validateEffectProposal(plan.proposal));
  assert.equal(
    contracts.validateContract("urn:factory:ship:ShipPlan:1", { ...plan, mergeStepId: "missing" }).ok,
    false,
  );
  const ship = { ...request, stageId: "ship" };
  assert.ok(contracts.validateStageRequest(ship));
  const run = contracts.implementActivity("gate.planShip.v1", async () => plan).run;
  assert.deepEqual(await run(ship), plan);
  await assert.rejects(run({ ...ship, traversalId: "previous" }), { code: "contract_violation" });
});

// Session cannot infer the selected mode from the provider or role.
test("planned tasks supply the mode for standard run starts", () => {
  const start = fixture("session/RunStart/first");
  const task = { taskId: start.assignmentId, provider: start.provider, profileId: start.profileId };
  assert.equal(valid("PlannedTask", task), false);
  for (const roleMode of ["default", "code", "web"]) {
    assert.ok(valid("PlannedTask", { ...task, roleMode }));
    assert.ok(contracts.validateRunStart({ ...start, roleMode }));
  }
});

// A dispatcher cannot route an unscoped approval into an item's open gate.
test("approval resolution requires a project", () => {
  const { projectId: _, ...unscoped } = fixture("pipeline/PipelineApprovalResolved/approved");
  assert.equal(valid("PipelineApprovalResolved", unscoped), false);
});

// A partial denial can require a decision on the operation even when no individual step awaits one.
test("only a recorded decision for this operation reaches the machine", async () => {
  const request = { ...command, operationId: "op-1" };
  assert.ok(contracts.validateOperationDecisionRequest(request));
  const result = { operationId: "op-1", decision: "abandon", citationRef: "cit-1" };
  assert.ok(contracts.validateOperationDecision(result));
  const run = contracts.implementActivity("pipeline.readOperationDecision.v1", async () => result).run;
  assert.deepEqual(await run(request), result);
  await assert.rejects(run({ ...request, operationId: "op-2" }), { code: "contract_violation" });
});

// A broker's answer for another step cannot settle a pending owner decision.
test("owner reconciliation binds the returned step", async () => {
  const request = fixture("effects/StepReconciliation/owner");
  const result = fixture("effects/StepDisposition/verified");
  assert.ok(contracts.validateStepReconciliation(request));
  assert.ok(contracts.validateStepDisposition(result));
  const run = contracts.implementActivity("effect.reconcile.v1", async () => result).run;
  await assert.rejects(run(request), { code: "contract_violation" });
});

// A self-link would leave the task waiting for its own completion.
test("a run cannot wait on its own item", () => {
  const wait = fixture("pipeline/RunWaitSignal/spawn-edge-taken");
  assert.doesNotThrow(() => contracts.checkSignal("pipeline.runWait.v1", wait));
  const self = { ...wait, event: { variant: "spawn_edge_taken", linkedItemId: wait.itemId } };
  assert.throws(() => contracts.checkSignal("pipeline.runWait.v1", self), contracts.SignalContractError);
});

// An Update carries a scoped receipt key. Treating it as a bare command ID loses its principal.
test("type confirmation requires the scoped command as the sole transition source", () => {
  const confirm = { ...effect, fromState: "awaiting_type", toState: "ready" };
  const authorized = { ...confirm, commandKey: command.commandKey };
  assert.ok(valid("TransitionRecordRequest", authorized));
  for (const input of [
    confirm,
    { ...confirm, causation: transition.causation },
    { ...authorized, causation: transition.causation },
    { ...confirm, causation: { variant: "command", commandId: command.commandKey, correlationId: "cor-1" } },
  ])
    assert.equal(valid("TransitionRecordRequest", input), false);
});
