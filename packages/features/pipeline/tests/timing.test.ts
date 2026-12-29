import { describe, expect, it } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { aFence, aProjectPair } from "@acharapakha/factory-testkit";
import { workflowTiming } from "../src/activities/index.ts";

const [own, other] = aProjectPair();
const { projectId } = own.turn;
const itemId = "item";
if (!validateItemId(itemId)) expect.unreachable();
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

describe("timing", () => {
  // Why: before assembly, storage knows the attempt but cannot tell whose item requested the slot.
  it("only the served project's run under its item can report a slot", async () => {
    const seen: string[] = [];
    const written = Promise.withResolvers<void>();
    const { fn } = workflowTiming({ projectId }, namespace, async (_, interval) => {
      seen.push(interval.itemId);
      if (interval.kind === "slot" && interval.requestId === "valid") written.resolve();
    }).timing.run;
    for (const change of [
      { namespace: "foreign" },
      { workflowType: "WorkItemWorkflow" },
      { workflowId: "run/other" },
      { parent: { ...parent, namespace: "foreign" } },
      { parent: { ...parent, workflowId: "wi/other" } },
    ])
      fn({ ...source, ...change }, slot);
    fn(source, { ...slot, projectId: other.turn.projectId });
    fn(source, { ...slot, kind: "approval", operationKey: "op", approvalId: "approval" });
    fn(source, { ...slot, requestId: "valid" });
    await written.promise;
    expect(seen).toStrictEqual([itemId]);
  });

  // Why: even a stalled or failed write must leave room for ordinary work and later measurements.
  it("the recorder bounds pending writes and keeps going after a failure", async () => {
    const started = Promise.withResolvers<void>();
    const stuck = Promise.withResolvers<void>();
    const full = Promise.withResolvers<void>();
    const resumed = Promise.withResolvers<void>();
    const writes: number[] = [];
    const { fn } = workflowTiming({ projectId }, namespace, async (_, interval) => {
      writes.push(interval.endMs);
      if (writes.length === 1) {
        started.resolve();
        await stuck.promise;
      }
      if (writes.length === 64) full.resolve();
      if (interval.endMs === 102) resumed.resolve();
    }).timing.run;
    expect(fn(source, slot)).toBe(undefined);
    for (let i = 3; i <= 101; i++) fn(source, { ...slot, endMs: i });
    await started.promise;
    expect(writes).toStrictEqual([2]);
    stuck.reject(new Error("storage failed"));
    await full.promise;
    fn(source, { ...slot, endMs: 102 });
    await resumed.promise;
    expect(writes).toStrictEqual([...Array.from({ length: 64 }, (_, i) => i + 2), 102]);
  });
});
