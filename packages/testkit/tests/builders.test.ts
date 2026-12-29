import { describe, expect, it } from "bun:test";
import { checkRules, validateFence, validateLogicalTurn, validateTurnCommit } from "@acharapakha/factory-contracts";
import { aFence, aLogicalTurn, aProjectPair, aTurnCommit } from "@acharapakha/factory-testkit";

describe("builders", () => {
  // Why: a test built on a builder must start from a value the contract accepts, so it fails only for its own reason.
  it("each builder's default value passes its schema and every rule", () => {
    const fence = aFence();
    const turn = aLogicalTurn();
    const commit = aTurnCommit();
    if (!validateFence(fence)) expect.unreachable();
    if (!validateLogicalTurn(turn)) expect.unreachable();
    if (!validateTurnCommit(commit)) expect.unreachable();
    for (const value of [fence, turn, commit]) expect(checkRules(value)).toStrictEqual([]);
    expect(commit.fence).toStrictEqual(fence);
    expect(commit.logicalTurn).toStrictEqual(turn);
  });

  // Why: overrides set the fields a test cares about; the rest keep their defaults.
  it("overrides replace the named fields", () => {
    const commit = aTurnCommit({
      fence: { runId: "run-2", attemptId: "attempt-3", generation: 3 },
      consumedDeliveryIds: ["delivery-1"],
    });
    if (commit.fence.generation !== 3) expect.unreachable();
    if (commit.fence.runId !== "run-2") expect.unreachable();
    expect(commit.consumedDeliveryIds).toStrictEqual(["delivery-1"]);
    expect(commit.logicalTurn).toStrictEqual(aLogicalTurn());
  });

  // Why: a builder never hands a test a value the contract would reject, by its schema or by a rule.
  it("a builder throws on an override the contract rejects", () => {
    expect(() => aFence({ generation: -1 })).toThrow(/Fence/);
    expect(() => aLogicalTurn({ projectId: "not an id" })).toThrow(/LogicalTurn/);
    expect(() =>
      aTurnCommit({
        stagedRequestIds: [{ logicalTurn: { ...aLogicalTurn(), logicalTurnSeq: 9 }, publicationSlot: 0 }],
      }),
    ).toThrow(/staged-in-turn/);
  });

  // Why: identical local turns with different project IDs and canaries expose a dropped project predicate.
  it("a project pair shares local IDs but has distinct project IDs and canaries", () => {
    const [first, second] = aProjectPair();
    if (!validateLogicalTurn(first.turn)) expect.unreachable();
    if (!validateLogicalTurn(second.turn)) expect.unreachable();
    expect(first.turn.projectId).not.toBe(second.turn.projectId);
    expect(first.canary).not.toBe(second.canary);
    expect({ ...first.turn, projectId: second.turn.projectId }).toStrictEqual(second.turn);
  });
});
