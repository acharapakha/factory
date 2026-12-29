import { describe, expect, it } from "bun:test";
import { validateWorkStatus } from "@acharapakha/factory-contracts";
import { itemTransition, taskTransition } from "../src/index.ts";
import { assignmentId, itemId, runId } from "./ids.ts";

describe("work status", () => {
  // Why: a real wait must survive the wire even when the run's phase and the linked target are unavailable.
  it("work status round trips a running item waiting on another item", () => {
    const started = itemTransition(
      { tag: "ready", itemId: itemId("item-1"), workType: { id: "change", requiredOutputs: [] }, waiters: [] },
      { type: "pipeline_started" },
    );
    const waiting = taskTransition(
      { tag: "running", assignmentId: assignmentId("task-1"), runId: runId("run-1") },
      { type: "spawn_edge_taken", linkedItemId: itemId("other") },
    );
    if (!(started.ok && waiting.ok)) expect.unreachable();
    const item = started.value.state;
    const task = waiting.value.state;
    if (task.tag !== "waiting_linked_item") expect.unreachable();
    const value = {
      projectId: "proj-1",
      itemId: item.itemId,
      revision: "rev-1",
      status: item.tag,
      tasks: {
        variant: "known",
        items: [{ assignmentId: task.assignmentId, state: task.tag, run: { runId: task.runId, phase: "unknown" } }],
        omitted: 0,
      },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    };
    const decoded: unknown = JSON.parse(JSON.stringify(value));
    if (!validateWorkStatus(decoded)) expect.unreachable();
    expect<unknown>(decoded).toStrictEqual(value);
  });
});
