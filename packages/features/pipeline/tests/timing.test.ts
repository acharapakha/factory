import assert from "node:assert/strict";
import { test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { aFence, aProjectPair } from "@acharapakha/factory-testkit";
import { workflowTiming } from "../src/activities/index.ts";

const [own, other] = aProjectPair();
const { projectId } = own.turn;
const itemId = "item";
assert.ok(validateItemId(itemId));
const namespace = `proj-${projectId}`;
const fence = aFence();
const parent = { namespace, workflowId: `wi/${itemId}` };
const source = { namespace, workflowType: "session.RunWorkflow.v1", workflowId: `run/${fence.runId}`, parent };
const slot = {
  projectId,
  itemId,
  traversalId: "pass",
  fence,
  kind: "slot",
  requestId: "slot",
  startMs: 1,
  endMs: 2,
} as const;

// Why: before assembly, storage knows the attempt but cannot tell whose item requested the slot.
test("only the served project's run under its item can report a slot", async () => {
  const seen: string[] = [];
  const { fn } = workflowTiming({ projectId }, namespace, async (_, interval) => {
    seen.push(interval.itemId);
  }).timing.run;
  for (const change of [
    { namespace: "foreign" },
    { workflowType: "WorkItemWorkflow" },
    { workflowId: "run/other" },
    { parent: { ...parent, namespace: "foreign" } },
    { parent: { ...parent, workflowId: "wi/other" } },
  ])
    await fn({ ...source, ...change }, slot);
  await fn(source, { ...slot, projectId: other.turn.projectId });
  await fn(source, { ...slot, kind: "approval", operationKey: "op", approvalId: "approval" });
  await fn(source, slot);
  assert.deepEqual(seen, [itemId]);
});

// Why: even a stalled or failed write must leave room for ordinary work and later measurements.
test("the recorder bounds pending writes and keeps going after a failure", async () => {
  const stuck = Promise.withResolvers<void>();
  const writes: number[] = [];
  const { fn } = workflowTiming({ projectId }, namespace, async (_, interval) => {
    writes.push(interval.endMs);
    if (writes.length === 1) await stuck.promise;
  }).timing.run;
  const pending = Array.from({ length: 100 }, (_, i) => fn(source, { ...slot, endMs: i + 2 }));
  await Promise.resolve();
  assert.deepEqual(writes, [2]);
  stuck.reject(new Error("storage failed"));
  await Promise.all(pending);
  assert.deepEqual(
    writes,
    Array.from({ length: 64 }, (_, i) => i + 2),
  );
  await fn(source, { ...slot, endMs: 102 });
  assert.equal(writes.at(-1), 102);
});
