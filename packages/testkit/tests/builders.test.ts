import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRules, validateFence, validateLogicalTurn, validateTurnCommit } from "@acharapakha/factory-contracts";
import { aFence, aLogicalTurn, aProjectPair, aTurnCommit } from "@acharapakha/factory-testkit";

// Why: a test built on a builder must start from a value the contract accepts, so it fails only for its own reason.
test("each builder's default value passes its schema and every rule", () => {
  const fence = aFence();
  const turn = aLogicalTurn();
  const commit = aTurnCommit();
  assert.ok(validateFence(fence));
  assert.ok(validateLogicalTurn(turn));
  assert.ok(validateTurnCommit(commit));
  for (const value of [fence, turn, commit]) assert.deepEqual(checkRules(value), []);
  assert.deepEqual(commit.fence, fence);
  assert.deepEqual(commit.logicalTurn, turn);
});

// Why: overrides set the fields a test cares about; the rest keep their defaults.
test("overrides replace the named fields", () => {
  const commit = aTurnCommit({
    fence: { runId: "run-2", attemptId: "attempt-3", generation: 3 },
    consumedDeliveryIds: ["delivery-1"],
  });
  assert.equal(commit.fence.generation, 3);
  assert.equal(commit.fence.runId, "run-2");
  assert.deepEqual(commit.consumedDeliveryIds, ["delivery-1"]);
  assert.deepEqual(commit.logicalTurn, aLogicalTurn());
});

// Why: a builder never hands a test a value the contract would reject, by its schema or by a rule.
test("a builder throws on an override the contract rejects", () => {
  assert.throws(() => aFence({ generation: -1 }), /Fence/);
  assert.throws(() => aLogicalTurn({ projectId: "not an id" }), /LogicalTurn/);
  assert.throws(
    () =>
      aTurnCommit({
        stagedRequestIds: [{ logicalTurn: { ...aLogicalTurn(), logicalTurnSeq: 9 }, publicationSlot: 0 }],
      }),
    /staged-in-turn/,
  );
});

// Why: identical local turns with different project IDs and canaries expose a dropped project predicate.
test("a project pair shares local IDs but has distinct project IDs and canaries", () => {
  const [first, second] = aProjectPair();
  assert.ok(validateLogicalTurn(first.turn));
  assert.ok(validateLogicalTurn(second.turn));
  assert.notEqual(first.turn.projectId, second.turn.projectId);
  assert.notEqual(first.canary, second.canary);
  assert.deepEqual({ ...first.turn, projectId: second.turn.projectId }, second.turn);
});
