import assert from "node:assert/strict";
import { test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { aFence, aLogicalTurn, testChannelRules } from "@acharapakha/factory-testkit";
import { MockActivityEnvironment } from "@temporalio/testing";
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

const writer = { headRevision: "writer" };
const done = (i: number) => ({
  outcome: "done" as const,
  reportRef: "report",
  head: { headRevision: `change-${i}`, journalId: `journal-${i}` },
});
function round(...deps: number[][]) {
  return {
    head: writer,
    plan: { parts: deps.map((dependsOn, i) => ({ objective: String(i), paths: [String(i)], dependsOn })) },
    indexed: {
      pins: deps.map((_, i) => pin(i)),
      ends: deps.map((_, i) => done(i)) as (ReturnType<typeof done> | { outcome: "done"; reportRef: string } | null)[],
    },
  };
}

test("independent helpers both start at the writer even on retry after their sibling ends", async () => {
  const r = round([], []);
  r.indexed.ends.fill(null);
  const start = (i: number) => activities.selectHelperStart(r, i, async () => assert.fail());
  assert.deepEqual(await start(0), writer);
  assert.deepEqual(await start(1), writer);
  r.indexed.ends[0] = done(0);
  assert.deepEqual(await start(1), writer);
});

for (const [label, dependencies, expected] of [
  ["one branch", [1], [0, 1]],
  ["diamond", [2, 1], [0, 1, 2]],
  ["report only", [1, 2], [0, 2]],
  ["closing", undefined, [0, 1, 2, 3]],
] as const)
  test(`selection includes each committed prerequisite once in plan order for ${label}`, async () => {
    const r = round([], [0], [0], [...(dependencies ?? [])]);
    if (label === "report only") r.indexed.ends[1] = { outcome: "done", reportRef: "report" };
    const head = { headRevision: "joined", compositionKey: "sha256:abc" as const };
    const selected = await activities.selectHelperStart(r, dependencies ? 3 : undefined, async (changes) => {
      assert.deepEqual(
        changes,
        expected.map((index) => ({ index, startHead: "base", ...done(index).head })),
      );
      return head;
    });
    assert.deepEqual(selected, head);
  });

test("a missing or refused composition never falls back to the last commit", async () => {
  const r = round([], [], [0, 1]);
  for (const reason of ["overlap", "missing_mirror"])
    await assert.rejects(
      activities.selectHelperStart(r, 2, async () => ({ reason })),
      { type: "invalid_request", nonRetryable: true, message: new RegExp(reason) },
    );
  r.indexed.ends[0] = null;
  await assert.rejects(
    activities.selectHelperStart(r, 2, async () => assert.fail()),
    { type: "invalid_request" },
  );
});

// Advance the clock before the first read rejects the unbound context. No database is needed.
test("v2 sends heartbeats immediately and every ten seconds until the call ends", async (t) => {
  const { projectId, assignmentId } = aLogicalTurn();
  const itemId = "item-1";
  assert.ok(validateItemId(itemId));
  const advance = activities.pipelineActivities({
    context: { projectId },
    producer: { instanceId: "instance", actorId: "control", kind: "service" },
    servingBuild: "test",
    closeApprovals: async () => {},
    workTypes: [],
    joinLabels: testChannelRules.joinLabels,
  })["pipeline.advanceDelegation.v2"];
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 60_000 });
  t.mock.timers.enable({ apis: ["setInterval"] });
  let beats = 0;
  env.on("heartbeat", () => beats++);
  const heard: number[] = [];
  await assert.rejects(
    env.run(async () => {
      const reply = advance({
        projectId,
        itemId,
        assignmentId,
        traversalId: "pass",
        writerRunId: aFence().runId,
        mode: "indexed",
        helpers: 0,
        round: 0,
        remainingMs: 0,
      });
      for (const ms of [0, 9999, 1, 10000]) {
        t.mock.timers.tick(ms);
        heard.push(beats);
      }
      return reply;
    }),
    { type: "not_found" },
  );
  t.mock.timers.tick(10000);
  assert.deepEqual([...heard, beats], [1, 1, 2, 3, 3]);
});
