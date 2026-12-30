// The item machine: one unit of work from admission to outcome. Machine file:
// machines/item.machine.json; the transition table is generated from it.

import type { Id, LinkedOutcome } from "@acharapakha/factory-contracts";
import {
  type AssignmentId,
  type Builders,
  err,
  type InvalidTransition,
  type ItemId,
  machine,
  type Step,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import type { WorkEffect } from "./effects.ts";
import { type ItemGuard, type ItemTransitionId, itemStep } from "./machines/item.generated.ts";

/** The work type an item runs, with the outputs its completion predicate requires. */
export interface WorkTypeRef {
  readonly id: Id;
  /** Each must have committed evidence before the item may be delivered. */
  readonly requiredOutputs: readonly string[];
}

/** Fields of every state before an outcome: the item and the linked items waiting on it. */
interface Open {
  readonly itemId: ItemId;
  readonly waiters: readonly ItemId[];
}

/** Fields of every state once the type is fixed. */
interface Typed extends Open {
  readonly workType: WorkTypeRef;
}

export type ItemState =
  | ({ readonly tag: "received" } & Open)
  | ({ readonly tag: "triaging" } & Open)
  | ({ readonly tag: "awaiting_type"; readonly proposed: WorkTypeRef } & Open)
  | ({ readonly tag: "ready" } & Typed)
  | ({ readonly tag: "running" } & Typed)
  | ({ readonly tag: "paused"; readonly by: "human" | "checkin_stop" } & Typed)
  /** Status shows it as parked with MIGRATION_REQUIRED; only a completed migration leaves it. */
  | ({ readonly tag: "parked_migration" } & Typed)
  /** Status shows it as parked with runtime_revoked; only an available runtime leaves it. */
  | ({ readonly tag: "parked_runtime" } & Typed)
  /**
   * The owner cancelled it, and what it started is not over yet. It is still at work: what was sent can change the
   * repository. It has a work type once that was fixed.
   */
  | ({ readonly tag: "stopping"; readonly workType?: WorkTypeRef } & Open)
  | { readonly tag: "delivered"; readonly itemId: ItemId }
  | { readonly tag: "failed"; readonly itemId: ItemId; readonly reasonRef: Id }
  | { readonly tag: "closed"; readonly itemId: ItemId }
  | { readonly tag: "cancelled"; readonly itemId: ItemId };

type Delivery =
  { kind: "change"; merged: boolean; targetGreen: boolean } | { kind: "report"; outputsComplete: boolean };

type EndFacts = { delivery?: Delivery; ownerCancelled?: boolean; permanentLoss?: boolean; reason?: string };

export function decideItemEnd({ delivery, ownerCancelled, permanentLoss }: EndFacts) {
  if (delivery?.kind === "change" ? delivery.merged && delivery.targetGreen : delivery?.outputsComplete)
    return "delivered";
  if (ownerCancelled) return "cancelled";
  return permanentLoss ? "failed" : "warning";
}

export type ItemEvent =
  | { readonly type: "triage_started" }
  | {
      readonly type: "type_proposed";
      readonly workType: WorkTypeRef;
      readonly confidence: number;
      readonly confidenceThreshold: number;
    }
  | { readonly type: "type_confirmed"; readonly workType: WorkTypeRef }
  | { readonly type: "pipeline_started" }
  | { readonly type: "human_pause" }
  | { readonly type: "checkin_stop" }
  | { readonly type: "human_resume" }
  | {
      readonly type: "pipeline_completed";
      readonly delivery?: Delivery;
      /** Outputs whose evidence is committed. */
      readonly committedOutputs: readonly string[];
      /** The delivered outcome's disposition for each waiter it names. */
      readonly dispositions: LinkedOutcome["waitingItems"];
    }
  | { readonly type: "pipeline_stopped"; readonly permanentLoss?: boolean; readonly reasonRef: Id }
  | { readonly type: "observe_window_elapsed" }
  | { readonly type: "human_cancel"; readonly openTasks: readonly AssignmentId[] }
  /** Nothing the cancelled item started is open any more, and it delivered nothing. */
  | { readonly type: "cancel_finished" }
  | { readonly type: "migration_required" }
  | { readonly type: "runtime_unavailable" }
  | { readonly type: "migration_completed" }
  | { readonly type: "runtime_available" };

const guards: Record<ItemGuard, (s: ItemState, e: ItemEvent) => boolean> = {
  confident: (_, e) => e.type === "type_proposed" && e.confidence >= e.confidenceThreshold,
  outcomes_complete: (s, e) =>
    e.type === "pipeline_completed" &&
    decideItemEnd(e) === "delivered" &&
    (s.tag === "running" || s.tag === "stopping") &&
    s.workType?.requiredOutputs.every((output) => e.committedOutputs.includes(output)) === true,
};

const typed = (s: Typed): Typed => ({ itemId: s.itemId, waiters: s.waiters, workType: s.workType });

/** Every waiter is told the item ended without resolving its wait. */
function unresolved(s: Open): WorkEffect[] {
  return s.waiters.map((waiter) => ({
    kind: "signal_waiter",
    waiter,
    source: s.itemId,
    signal: "linked_ended_unresolved",
  }));
}

/** Each waiter gets what the delivery names for it; one it does not name ends unresolved. */
function delivered(s: Open, dispositions: LinkedOutcome["waitingItems"]): WorkEffect[] {
  return s.waiters.map((waiter): WorkEffect => {
    const named = dispositions.find((d) => d.itemId === waiter)?.disposition;
    if (named?.variant === "resume")
      return {
        kind: "signal_waiter",
        waiter,
        source: s.itemId,
        signal: "linked_resumed",
        criteriaRef: named.criteriaRef,
        inputRefs: named.inputRefs,
      };
    if (named?.variant === "superseded_by")
      return {
        kind: "signal_waiter",
        waiter,
        source: s.itemId,
        signal: "linked_superseded",
        supersededBy: named.itemIds,
      };
    return { kind: "signal_waiter", waiter, source: s.itemId, signal: "linked_ended_unresolved" };
  });
}

/**
 * Cancel reaches every child: each open task (and through it its run and human step), and every approval. The waiters
 * hear of it at the end, which may still be a delivery.
 */
function cancel(s: Open & { readonly workType?: WorkTypeRef }, e: Extract<ItemEvent, { type: "human_cancel" }>) {
  const effects: WorkEffect[] = [
    ...e.openTasks.map((assignmentId): WorkEffect => ({ kind: "cancel_task", assignmentId })),
    { kind: "void_approvals", itemId: s.itemId, reason: "item_cancelled" },
  ];
  const { itemId, waiters, workType } = s;
  return { state: { tag: "stopping", itemId, waiters, ...(workType && { workType }) }, effects } as const;
}

function complete(s: Open, e: Extract<ItemEvent, { type: "pipeline_completed" }>) {
  const effects: WorkEffect[] = [...delivered(s, e.dispositions), { kind: "start_observe_window", itemId: s.itemId }];
  return { state: { tag: "delivered", itemId: s.itemId }, effects } as const;
}

/** Nothing works on the item any more. That can happen before its pipeline starts, and while it is paused or parked. */
function stop(s: Open, e: Extract<ItemEvent, { type: "pipeline_stopped" }>) {
  return { state: { tag: "failed", itemId: s.itemId, reasonRef: e.reasonRef }, effects: unresolved(s) } as const;
}

const toRunning = (s: Typed): Step<Extract<ItemState, { tag: "running" }>, WorkEffect> => ({
  state: { tag: "running", ...typed(s) },
  effects: [],
});

const build: Builders<ItemState, ItemEvent, WorkEffect, ItemTransitionId> = {
  "received.triage_started.triaging": (s) => ({
    state: { tag: "triaging", itemId: s.itemId, waiters: s.waiters },
    effects: [],
  }),
  "triaging.type_proposed.ready": (s, e) => ({
    state: { tag: "ready", itemId: s.itemId, waiters: s.waiters, workType: e.workType },
    effects: [],
  }),
  "triaging.type_proposed.awaiting_type": (s, e) => ({
    state: { tag: "awaiting_type", itemId: s.itemId, waiters: s.waiters, proposed: e.workType },
    effects: [],
  }),
  "awaiting_type.type_confirmed.ready": (s, e) => ({
    state: { tag: "ready", itemId: s.itemId, waiters: s.waiters, workType: e.workType },
    effects: [],
  }),
  "ready.pipeline_started.running": toRunning,
  "running.human_pause.paused": (s) => ({ state: { tag: "paused", ...typed(s), by: "human" }, effects: [] }),
  "running.checkin_stop.paused": (s) => ({ state: { tag: "paused", ...typed(s), by: "checkin_stop" }, effects: [] }),
  "paused.human_resume.running": toRunning,
  "running.pipeline_completed.delivered": complete,
  "stopping.pipeline_completed.delivered": complete,
  "received.pipeline_stopped.failed": stop,
  "triaging.pipeline_stopped.failed": stop,
  "awaiting_type.pipeline_stopped.failed": stop,
  "ready.pipeline_stopped.failed": stop,
  "running.pipeline_stopped.failed": stop,
  "paused.pipeline_stopped.failed": stop,
  "parked_migration.pipeline_stopped.failed": stop,
  "parked_runtime.pipeline_stopped.failed": stop,
  "stopping.pipeline_stopped.failed": stop,
  "stopping.cancel_finished.cancelled": (s) => ({
    state: { tag: "cancelled", itemId: s.itemId },
    effects: unresolved(s),
  }),
  "delivered.observe_window_elapsed.closed": (s) => ({ state: { tag: "closed", itemId: s.itemId }, effects: [] }),
  "received.human_cancel.stopping": cancel,
  "triaging.human_cancel.stopping": cancel,
  "awaiting_type.human_cancel.stopping": cancel,
  "ready.human_cancel.stopping": cancel,
  "running.human_cancel.stopping": cancel,
  "paused.human_cancel.stopping": cancel,
  "running.migration_required.parked_migration": (s) => ({
    state: { tag: "parked_migration", ...typed(s) },
    effects: [],
  }),
  "running.runtime_unavailable.parked_runtime": (s) => ({ state: { tag: "parked_runtime", ...typed(s) }, effects: [] }),
  "parked_migration.migration_completed.running": toRunning,
  "parked_runtime.runtime_available.running": toRunning,
  "parked_migration.human_cancel.stopping": cancel,
  "parked_runtime.human_cancel.stopping": cancel,
};

const transition = machine(itemStep, guards, build);

export const itemTransition: Transition<ItemState, ItemEvent, WorkEffect, InvalidTransition> = (state, event) => {
  if (event.type === "pipeline_stopped" || event.type === "cancel_finished") {
    const end = decideItemEnd({ ...event, ownerCancelled: state.tag === "stopping" });
    if (end !== (event.type === "pipeline_stopped" ? "failed" : "cancelled"))
      return err({ rejected: "invalid_transition", state, event });
  }
  return transition(state, event);
};
