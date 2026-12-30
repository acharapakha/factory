// The item machine through the package entry: the pipeline to delivered, the completion predicate,
// cancel reaching every child, parking, and the typed outcome every linked waiter receives.

import { describe, expect, it } from "bun:test";
import { decideItemEnd, type ItemEvent, type ItemState, itemTransition, type WorkTypeRef } from "../src/index.ts";
import { assignmentId, itemId } from "./ids.ts";

const item = itemId("item-1");
const waiter = itemId("item-0");
const bugFix: WorkTypeRef = { id: "bug-fix", requiredOutputs: ["patch", "test-report"] };
const delivery = { kind: "change", merged: true, targetGreen: true } as const;
const running: ItemState = { tag: "running", itemId: item, waiters: [waiter], workType: bugFix };

function step(state: ItemState, event: ItemEvent) {
  const result = itemTransition(state, event);
  if (!result.ok) expect.unreachable(`rejected ${event.type} in ${state.tag}`);
  return result.value;
}

const proposed = (confidence: number): ItemEvent => ({
  type: "type_proposed",
  workType: bugFix,
  confidence,
  confidenceThreshold: 0.8,
});

describe("item", () => {
  // Why: the main use case; an item runs its pipeline to delivered once every required output has
  // committed evidence, resumes its waiter with the updated criteria and inputs the delivery names (the
  // waiter needs both to continue), starts the observe window, and closes when it elapses.
  it("a confidently typed item runs to delivered and closes after the observe window", () => {
    let state = step({ tag: "received", itemId: item, waiters: [waiter] }, { type: "triage_started" }).state;
    state = step(state, proposed(0.9)).state;
    expect(state).toStrictEqual({ tag: "ready", itemId: item, waiters: [waiter], workType: bugFix });
    state = step(state, { type: "pipeline_started" }).state;
    const delivered = step(state, {
      type: "pipeline_completed",
      delivery,
      committedOutputs: ["test-report", "patch"],
      dispositions: [
        { itemId: waiter, disposition: { variant: "resume", criteriaRef: "c-1", inputRefs: ["input-1", "input-2"] } },
      ],
    });
    expect(delivered.state).toStrictEqual({ tag: "delivered", itemId: item });
    expect(delivered.effects).toStrictEqual([
      {
        kind: "signal_waiter",
        waiter,
        source: item,
        signal: "linked_resumed",
        criteriaRef: "c-1",
        inputRefs: ["input-1", "input-2"],
      },
      { kind: "start_observe_window", itemId: item },
    ]);
    const closed = step(delivered.state, { type: "observe_window_elapsed" });
    expect(closed).toStrictEqual({ state: { tag: "closed", itemId: item }, effects: [] });
  });

  // Why: guard confident (false); a type the classifier is unsure of waits for the owner, who may pick another.
  it("an unsure type proposal waits for the owner to confirm a type", () => {
    const triaging: ItemState = { tag: "triaging", itemId: item, waiters: [] };
    const awaiting = step(triaging, proposed(0.5)).state;
    expect(awaiting).toStrictEqual({ tag: "awaiting_type", itemId: item, waiters: [], proposed: bugFix });
    const feature: WorkTypeRef = { id: "feature", requiredOutputs: ["patch"] };
    expect(step(awaiting, { type: "type_confirmed", workType: feature }).state).toStrictEqual({
      tag: "ready",
      itemId: item,
      waiters: [],
      workType: feature,
    });
  });

  // Why: guard outcomes_complete (false); completing without a required output's committed evidence is a
  // sender bug and must be refused, not delivered.
  it("completion with a required output missing is refused", () => {
    const event: ItemEvent = { type: "pipeline_completed", delivery, committedOutputs: ["patch"], dispositions: [] };
    expect(itemTransition(running, event)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: running, event },
    });
  });

  // Why: each waiter gets the outcome the delivery names for it; one the delivery does not name ends
  // unresolved, so no waiter is left waiting on an item that is gone.
  it("delivery supersedes one waiter and leaves an unnamed one unresolved", () => {
    const other = itemId("item-9");
    const state: ItemState = { ...running, waiters: [waiter, other] };
    const delivered = step(state, {
      type: "pipeline_completed",
      delivery,
      committedOutputs: ["patch", "test-report"],
      dispositions: [{ itemId: waiter, disposition: { variant: "superseded_by", itemIds: [itemId("item-5")] } }],
    });
    expect(delivered.effects.slice(0, 2)).toStrictEqual([
      { kind: "signal_waiter", waiter, source: item, signal: "linked_superseded", supersededBy: [itemId("item-5")] },
      { kind: "signal_waiter", waiter: other, source: item, signal: "linked_ended_unresolved" },
    ]);
  });

  // Why: cancel reaches every child; each open task is cancelled (and through it its run and human step),
  // open approvals are voided, and once they are over the waiter learns the item ended unresolved.
  it("a cancel stops the open tasks and voids approvals, and the item ends when they are over", () => {
    const tasks = [assignmentId("a-1"), assignmentId("a-2")];
    const next = step(running, { type: "human_cancel", openTasks: tasks });
    expect(next.state).toStrictEqual({ ...running, tag: "stopping" });
    expect<unknown>(next.effects).toStrictEqual([
      { kind: "cancel_task", assignmentId: tasks[0] },
      { kind: "cancel_task", assignmentId: tasks[1] },
      { kind: "void_approvals", itemId: item, reason: "item_cancelled" },
    ]);
    expect(step(next.state, { type: "cancel_finished" })).toStrictEqual({
      state: { tag: "cancelled", itemId: item },
      effects: [{ kind: "signal_waiter", waiter, source: item, signal: "linked_ended_unresolved" }],
    });
  });

  // Why: a merge that was already sent can't be taken back. An item that says cancelled would hide the change it made.
  it("an item that is being cancelled can still be delivered, though not without a work type", () => {
    const completed: ItemEvent = {
      type: "pipeline_completed",
      delivery,
      committedOutputs: bugFix.requiredOutputs,
      dispositions: [],
    };
    const stopping: ItemState = { ...running, tag: "stopping" };
    expect(itemTransition(stopping, { ...completed, delivery: { ...delivery, targetGreen: false } }).ok).toBe(false);
    expect(step(stopping, completed).state).toStrictEqual({ tag: "delivered", itemId: item });
    if (itemTransition({ tag: "stopping", itemId: item, waiters: [] }, completed).ok !== false) expect.unreachable();
  });

  it("permanent loss fails the item and leaves its waiter unresolved", () => {
    const event = { type: "pipeline_stopped", reasonRef: "stop-1" } as const;
    expect(decideItemEnd({ reason: "unfamiliar" })).toBe("warning");
    expect(itemTransition(running, event).ok).toBe(false);
    const next = step(running, { ...event, permanentLoss: true });
    expect(next.state).toStrictEqual({ tag: "failed", itemId: item, reasonRef: "stop-1" });
    expect(next.effects).toStrictEqual([
      { kind: "signal_waiter", waiter, source: item, signal: "linked_ended_unresolved" },
    ]);
  });

  // Why: an item can lose what works on it at any point. One left open would block the next ticket for ever.
  it("permanent loss fails an open item", () => {
    const { itemId, waiters } = running;
    const open: ItemState[] = [
      { tag: "received", itemId, waiters },
      { tag: "triaging", itemId, waiters },
      { tag: "awaiting_type", itemId, waiters, proposed: bugFix },
      { ...running, tag: "ready" },
      { ...running, tag: "paused", by: "human" },
      { ...running, tag: "parked_migration" },
      { ...running, tag: "parked_runtime" },
    ];
    for (const state of open)
      expect(step(state, { type: "pipeline_stopped", permanentLoss: true, reasonRef: "stop-1" })).toStrictEqual({
        state: { tag: "failed", itemId: item, reasonRef: "stop-1" },
        effects: [{ kind: "signal_waiter", waiter, source: item, signal: "linked_ended_unresolved" }],
      });
  });

  // Why: a pause records who paused, so status can tell an owner pause from a check-in stop.
  it("a check-in stop pauses the item with its cause, and resume runs it again", () => {
    const paused = step(running, { type: "checkin_stop" }).state;
    expect(paused).toStrictEqual({ ...running, tag: "paused", by: "checkin_stop" });
    expect(step(paused, { type: "human_resume" }).state).toStrictEqual(running);
  });

  // Why: the version-change use case; an item whose pinned manifest cannot continue parks until a
  // migration completes, and an available runtime does not release it.
  it("a migration-parked item leaves only when the migration completes", () => {
    const parked = step(running, { type: "migration_required" }).state;
    if (parked.tag !== "parked_migration") expect.unreachable();
    if (itemTransition(parked, { type: "runtime_available" }).ok !== false) expect.unreachable();
    expect(step(parked, { type: "migration_completed" }).state).toStrictEqual(running);
  });

  // Why: parking has two states because the reason decides the way out; a runtime parking must refuse a
  // migration's completion, or an item would run on a revoked runtime.
  it("a runtime-parked item leaves only when the runtime is available", () => {
    const parked = step(running, { type: "runtime_unavailable" }).state;
    if (parked.tag !== "parked_runtime") expect.unreachable();
    if (itemTransition(parked, { type: "migration_completed" }).ok !== false) expect.unreachable();
    expect(step(parked, { type: "runtime_available" }).state).toStrictEqual(running);
  });
});
