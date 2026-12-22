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

const item = { projectId: "proj-1", itemId: "item-1" };
const request = { ...item, traversalId: "trav-1", stageId: "validate", requestId: "req-1" };
const command = { ...item, commandKey: "6f1c1d1e-2b3a-5c4d-8e9f-0a1b2c3d4e5f" };

// A different item's revision cannot be used to accept the next owner command.
test("a transition receipt belongs to the item", async () => {
  const transition = fixture("pipeline/TransitionRecordRequest/delivery");
  assert.ok(contracts.validateTransitionRecordRequest(transition));
  const result = fixture("pipeline/TransitionRecordReceipt/base");
  const other = { ...result, itemId: "item-2" };
  assert.ok(contracts.validateTransitionRecordReceipt(other));
  await assert.rejects(contracts.implementActivity("pipeline.recordTransition.v1", async () => other).run(transition), {
    code: "contract_violation",
  });
});

// A reworked stage cannot reuse evidence from the previous traversal.
test("only the requested traversal can supply a passing assessment", async () => {
  assert.ok(contracts.validateStageRequest(request));
  const passed = fixture("pipeline/StageAssessment/passed");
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
  for (const boundary of ["basic", "before-first-stage"]) {
    const input = fixture(`releases/ApplyMigrationRequest/${boundary}`);
    const applied = fixture(`releases/MigrationApplied/${boundary}`);
    assert.ok(contracts.validateApplyMigrationRequest(input));
    assert.ok(contracts.validateMigrationApplied(applied));
    const run = contracts.implementActivity("releases.applyMigration.v1", async () => applied).run;
    assert.deepEqual(await run(input), applied);
    await assert.rejects(run({ ...input, boundaryTraversalId: "trav-2" }), { code: "contract_violation" });
  }
});

// A published message uses the stored intent selected by the desk.
test("a steer supplies the publication selectors", () => {
  const steer = fixture("pipeline/OwnerCommand/steer");
  assert.ok(contracts.validateOwnerCommand(steer) && steer.variant === "steer");
  const { projectId, commandKey, messageId, intentRef } = steer;
  assert.ok(contracts.validatePublishOwnerRequest({ projectId, commandKey, messageId, intentRef }));
});

// Only the scoped command that recorded the increment can consume it.
test("an extension receipt belongs to the requested command and item", async () => {
  const receipt = fixture("settings/ItemExtensionReceipt/base");
  assert.ok(contracts.validateItemExtensionReceipt(receipt));
  const run = contracts.implementActivity("settings.recordItemExtension.v1", async () => receipt).run;
  assert.ok(contracts.validateItemExtensionRequest(command));
  assert.deepEqual(await run(command), receipt);
  for (const change of [
    { projectId: "other" },
    { itemId: "other" },
    { commandKey: "7f1c1d1e-2b3a-5c4d-8e9f-0a1b2c3d4e5f" },
  ]) {
    const other: unknown = { ...command, ...change };
    assert.ok(contracts.validateItemExtensionRequest(other));
    await assert.rejects(run(other), { code: "contract_violation" });
  }
});

// An accepted revision names the decision that authorized the merge.
test("recording acceptance rejects a revision approved by another decision", async () => {
  const input = fixture("ship/RecordAcceptedInput/basic");
  const revision = fixture("security/AcceptedRevision/basic");
  assert.ok(contracts.validateRecordAcceptedInput(input));
  assert.ok(contracts.validateAcceptedRevision(revision));
  const run = contracts.implementActivity("gate.recordAccepted.v1", async () => revision).run;
  assert.deepEqual(await run(input), revision);
  await assert.rejects(run({ ...input, approvalId: "other" }), { code: "contract_violation" });
});

// Rework can produce another accepted head for the same item.
test("a passing ship assessment preserves the requested acceptance", async () => {
  const transition = fixture("pipeline/TransitionRecordRequest/ship");
  const passed = { variant: "passed", evidence: transition.stageEvidence };
  assert.ok(contracts.validateStageAssessment(passed));
  const run = contracts.implementActivity("pipeline.assessStage.v1", async () => passed).run;
  const ship = { ...request, stageId: "ship", acceptedRevisionRef: "rev-1" };
  assert.ok(contracts.validateStageRequest(ship));
  assert.deepEqual(await run(ship), passed);
  await assert.rejects(run({ ...ship, acceptedRevisionRef: "previous" }), { code: "contract_violation" });
});

// A fresh proposal after rework must name its own merge step and current traversal.
test("ship planning rejects proposals from a previous traversal", async () => {
  const plan = fixture("ship/ShipPlan/basic");
  assert.ok(contracts.validateShipPlan(plan));
  const ship = { ...request, stageId: "ship" };
  assert.ok(contracts.validateStageRequest(ship));
  const run = contracts.implementActivity("gate.planShip.v1", async () => plan).run;
  assert.deepEqual(await run(ship), plan);
  await assert.rejects(run({ ...ship, traversalId: "previous" }), { code: "contract_violation" });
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
