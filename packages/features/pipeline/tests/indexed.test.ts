import assert from "node:assert/strict";
import { test } from "node:test";
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";
import * as activities from "../src/activities/index.ts";

const pin = (index: number) => ({ runId: aFence({ runId: `run-${index}` }).runId, head: { headRevision: "base" } });

// The last transition's new starts omit the slower sibling. Replaying a skip as a child end is invalid.
test("recovery keeps running siblings and repairs only the missing skips", async () => {
  const plan = {
    parts: [
      { objective: "First", paths: ["one"] },
      { objective: "Second", paths: ["two"] },
      { objective: "Third", paths: ["three"], dependsOn: [1] },
      { objective: "Fourth", paths: ["four"], dependsOn: [2] },
    ],
  };
  const failed = { outcome: "failed" } as const;
  const skipped = { outcome: "skipped" } as const;
  const request = {
    plan,
    head: { headRevision: "base" },
    identity: { logicalTurn: aLogicalTurn(), publicationSlot: 1 },
    decision: { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 } as const,
    indexed: { width: 2, order: [1], pins: [pin(0), pin(1), null, null], ends: [null, failed, skipped, null] },
  };
  const counts = { round: 1, helpers: 4 };
  const writes: number[] = [];
  const recover = () =>
    activities.recoverIndexedDelegation(request, counts, async (index) => {
      writes.push(index);
    });
  for (const change of [
    { ends: [null, failed, failed, skipped] },
    { order: [], ends: [null, null, null, null], pins: [pin(0), null, pin(2), null] },
  ])
    await assert.rejects(
      activities.recoverIndexedDelegation(
        { ...request, indexed: { ...request.indexed, ...change } },
        counts,
        async () => assert.fail(),
      ),
      { type: "invalid_request" },
    );
  assert.deepEqual((await recover()).parts, ["running", failed, skipped, skipped]);
  assert.deepEqual(writes, [3]);
  request.indexed.ends[3] = skipped;
  assert.deepEqual((await recover()).starts, []);
  assert.deepEqual(writes, [3]);
});

// If 0 ended first, 1 would take its place and 2 could not finish until 3 freed a place.
test("recovery uses completion order to reconstruct the machine, and plan order for results", async () => {
  const done = { outcome: "done", reportRef: "report" } as const;
  const failed = { outcome: "failed" } as const;
  const plan = {
    parts: [
      { objective: "First", paths: ["one"] },
      { objective: "Second", paths: ["two"], dependsOn: [0] },
      { objective: "Third", paths: ["three"], dependsOn: [0] },
      { objective: "Fourth", paths: ["four"] },
    ],
  };
  const request = {
    plan,
    head: { headRevision: "base" },
    identity: { logicalTurn: aLogicalTurn(), publicationSlot: 1 },
    decision: { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 } as const,
    indexed: { width: 2, order: [3, 0, 2], pins: [pin(0), null, pin(2), pin(3)], ends: [done, null, failed, done] },
  };
  const schedule = await activities.recoverIndexedDelegation(request, { round: 1, helpers: 4 }, async () =>
    assert.fail(),
  );
  assert.deepEqual(schedule.parts, [done, "running", failed, done]);
  // The slot selected after 0 completed has not been pinned, even though 2 has since finished.
  assert.deepEqual(schedule.starts, [1]);
});

test("the stored width selects starts and recovery rejects incompatible pins and ends", async () => {
  const request = {
    plan: { parts: ["one", "two", "three"].map((path) => ({ objective: path, paths: [path] })) },
    head: pin(0).head,
    identity: { logicalTurn: aLogicalTurn(), publicationSlot: 1 },
    decision: { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 } as const,
  };
  const empty = [null, null, null];
  const indexed = { width: 1, order: [], pins: empty, ends: empty };
  const counts = { round: 1, helpers: 3 };
  const recover = (progress: NonNullable<Parameters<typeof activities.recoverIndexedDelegation>[0]["indexed"]>) =>
    activities.recoverIndexedDelegation({ ...request, indexed: progress }, counts, async () => assert.fail());
  assert.deepEqual((await recover(indexed)).starts, [0]);
  assert.deepEqual((await recover({ ...indexed, width: 3 })).starts, [0, 1, 2]);
  const failed = { outcome: "failed" } as const;
  for (const change of [
    { pins: [null, null, pin(2)] },
    { ends: [failed, null, null] },
    { order: [0] },
    { order: [0], ends: [{ outcome: "skipped" } as const, null, null] },
    { order: [1], ends: [null, failed, null] },
  ])
    await assert.rejects(recover({ ...indexed, ...change }), { type: "invalid_request", nonRetryable: true });
});
