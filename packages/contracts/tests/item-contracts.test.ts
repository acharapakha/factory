import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import * as contracts from "../src/index.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fixture(path: string): Record<string, unknown> {
  const file = new URL(`../fixtures/valid/${path}.json`, import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!(isRecord(parsed) && isRecord(parsed.value))) expect.unreachable();
  return parsed.value;
}

const item = { projectId: "proj-1", itemId: "item-1" };
const request = { ...item, traversalId: "trav-1", stageId: "validate", requestId: "req-1" };
const command = { ...item, commandKey: "6f1c1d1e-2b3a-5c4d-8e9f-0a1b2c3d4e5f" };

describe("item contracts", () => {
  // A different item's revision cannot be used to accept the next owner command.
  it("a transition receipt belongs to the item", async () => {
    const transition = fixture("pipeline/TransitionRecordRequest/delivery");
    if (!contracts.validateTransitionRecordRequest(transition)) expect.unreachable();
    const result = fixture("pipeline/TransitionRecordReceipt/base");
    const other = { ...result, itemId: "item-2" };
    if (!contracts.validateTransitionRecordReceipt(other)) expect.unreachable();
    await expect(
      contracts.implementActivity("pipeline.recordTransition.v1", async () => other).run(transition),
    ).rejects.toMatchObject({
      code: "contract_violation",
    });
  });

  // A reworked stage cannot reuse evidence from the previous traversal.
  it("only the requested traversal can supply a passing assessment", async () => {
    if (!contracts.validateStageRequest(request)) expect.unreachable();
    const passed = fixture("pipeline/StageAssessment/passed");
    if (!contracts.validateStageAssessment(passed)) expect.unreachable();
    const run = contracts.implementActivity("pipeline.assessStage.v1", async () => passed).run;
    expect(await run(request)).toStrictEqual(passed);
    for (const field of ["projectId", "itemId", "stageId", "traversalId"]) {
      const changed: unknown = { ...request, [field]: "other" };
      if (!contracts.validateStageRequest(changed)) expect.unreachable();
      await expect(run(changed)).rejects.toMatchObject({ code: "contract_violation" });
    }
  });

  // A successor can consume only the check made at the closed boundary, never a caller's permission.
  it("migration applies an earlier check at the same boundary", async () => {
    for (const boundary of ["basic", "before-first-stage"]) {
      const input = fixture(`releases/ApplyMigrationRequest/${boundary}`);
      const applied = fixture(`releases/MigrationApplied/${boundary}`);
      if (!contracts.validateApplyMigrationRequest(input)) expect.unreachable();
      if (!contracts.validateMigrationApplied(applied)) expect.unreachable();
      const run = contracts.implementActivity("releases.applyMigration.v1", async () => applied).run;
      expect(await run(input)).toStrictEqual(applied);
      await expect(run({ ...input, boundaryTraversalId: "trav-2" })).rejects.toMatchObject({
        code: "contract_violation",
      });
    }
  });

  // A published message uses the stored intent selected by the desk.
  it("a steer supplies the publication selectors", () => {
    const steer = fixture("pipeline/OwnerCommand/steer");
    if (!(contracts.validateOwnerCommand(steer) && steer.variant === "steer")) expect.unreachable();
    const { projectId, commandKey, messageId, intentRef } = steer;
    if (!contracts.validatePublishOwnerRequest({ projectId, commandKey, messageId, intentRef })) expect.unreachable();
  });

  // Only the scoped command that recorded the increment can consume it.
  it("an extension receipt belongs to the requested command and item", async () => {
    const receipt = fixture("settings/ItemExtensionReceipt/base");
    if (!contracts.validateItemExtensionReceipt(receipt)) expect.unreachable();
    const run = contracts.implementActivity("settings.recordItemExtension.v1", async () => receipt).run;
    if (!contracts.validateItemExtensionRequest(command)) expect.unreachable();
    expect(await run(command)).toStrictEqual(receipt);
    for (const change of [
      { projectId: "other" },
      { itemId: "other" },
      { commandKey: "00000000-0000-4000-8000-000000000002" },
    ]) {
      const other: unknown = { ...command, ...change };
      if (!contracts.validateItemExtensionRequest(other)) expect.unreachable();
      await expect(run(other)).rejects.toMatchObject({ code: "contract_violation" });
    }
  });

  // An accepted revision names the decision that authorized the merge.
  it("recording acceptance rejects a revision approved by another decision", async () => {
    const input = fixture("ship/RecordAcceptedInput/basic");
    const revision = fixture("security/AcceptedRevision/basic");
    if (!contracts.validateRecordAcceptedInput(input)) expect.unreachable();
    if (!contracts.validateAcceptedRevision(revision)) expect.unreachable();
    const run = contracts.implementActivity("gate.recordAccepted.v1", async () => revision).run;
    expect(await run(input)).toStrictEqual(revision);
    await expect(run({ ...input, approvalId: "other" })).rejects.toMatchObject({ code: "contract_violation" });
  });

  // Rework can produce another accepted head for the same item.
  it("a passing ship assessment preserves the requested acceptance", async () => {
    const transition = fixture("pipeline/TransitionRecordRequest/ship");
    const passed = { variant: "passed", evidence: transition.stageEvidence };
    if (!contracts.validateStageAssessment(passed)) expect.unreachable();
    const run = contracts.implementActivity("pipeline.assessStage.v1", async () => passed).run;
    const ship = { ...request, stageId: "ship", acceptedRevisionRef: "rev-1" };
    if (!contracts.validateStageRequest(ship)) expect.unreachable();
    expect(await run(ship)).toStrictEqual(passed);
    await expect(run({ ...ship, acceptedRevisionRef: "previous" })).rejects.toMatchObject({
      code: "contract_violation",
    });
  });

  // A fresh proposal after rework must name its own merge step and current traversal.
  it("ship planning rejects proposals from a previous traversal", async () => {
    const plan = fixture("ship/ShipPlan/basic");
    if (!contracts.validateShipPlan(plan)) expect.unreachable();
    const ship = { ...request, stageId: "ship" };
    if (!contracts.validateStageRequest(ship)) expect.unreachable();
    const run = contracts.implementActivity("gate.planShip.v1", async () => plan).run;
    expect(await run(ship)).toStrictEqual(plan);
    await expect(run({ ...ship, traversalId: "previous" })).rejects.toMatchObject({ code: "contract_violation" });
  });

  // A partial denial can require a decision on the operation even when no individual step awaits one.
  it("only a recorded decision for this operation reaches the machine", async () => {
    const request = { ...command, operationId: "op-1" };
    if (!contracts.validateOperationDecisionRequest(request)) expect.unreachable();
    const result = { operationId: "op-1", decision: "abandon", citationRef: "cit-1" };
    if (!contracts.validateOperationDecision(result)) expect.unreachable();
    const run = contracts.implementActivity("pipeline.readOperationDecision.v1", async () => result).run;
    expect(await run(request)).toStrictEqual(result);
    await expect(run({ ...request, operationId: "op-2" })).rejects.toMatchObject({ code: "contract_violation" });
  });

  // A broker's answer for another step cannot settle a pending owner decision.
  it("owner reconciliation binds the returned step", async () => {
    const request = fixture("effects/StepReconciliation/owner");
    const result = fixture("effects/StepDisposition/verified");
    if (!contracts.validateStepReconciliation(request)) expect.unreachable();
    if (!contracts.validateStepDisposition(result)) expect.unreachable();
    const run = contracts.implementActivity("effect.reconcile.v1", async () => result).run;
    await expect(run(request)).rejects.toMatchObject({ code: "contract_violation" });
  });
});
