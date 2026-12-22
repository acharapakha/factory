// The stage traversal machine: one pass of an item through a stage. Machine file:
// machines/stage_traversal.machine.json; the transition table is generated from it.

import type { Id } from "@acharapakha/factory-contracts";
import type { AssignmentId, Transition } from "@acharapakha/factory-kernel";
import type { PlanRejection, TraversalRef, WorkEffect } from "./effects.ts";
import { type Builder, type InvalidTransition, machine, type Next } from "./machine.ts";
import {
  type EventOf,
  type FromOf,
  type StageTraversalGuard,
  type StageTraversalTransitionId,
  stageTraversalStep,
  type ToOf,
} from "./machines/stage_traversal.generated.ts";

/** Fields of every state before exit; `fanOut` is the stage's: it plans its tasks before running them. */
interface Stage {
  readonly traversal: TraversalRef;
  readonly fanOut: boolean;
}

/** Before a runtime is selected: the digest last run on (by an earlier traversal, or one just revoked). */
interface Selecting extends Stage {
  readonly previousRuntimeDigest: string | null;
}

/** Once a runtime is selected: the runtime set the traversal runs on, and the digests of its artifacts. */
interface Selected extends Stage {
  readonly runtimeDigest: string;
  readonly componentDigests: readonly string[];
}

export type TraversalOutcome =
  | { readonly variant: "passed" }
  | { readonly variant: "failed"; readonly reason: "task_failed_after_retries" | PlanRejection };

export type StageState =
  | ({ readonly tag: "pending" } & Selecting)
  | ({ readonly tag: "resolving_runtime" } & Selecting)
  | ({ readonly tag: "blocked_runtime" } & Selecting)
  | ({ readonly tag: "planning" } & Selected)
  | ({ readonly tag: "running" } & Selected)
  | ({ readonly tag: "gating"; readonly outcome: TraversalOutcome } & Selected)
  | {
      readonly tag: "exited";
      readonly traversal: TraversalRef;
      readonly outcome: TraversalOutcome;
      readonly findings: readonly Id[];
    };

export type StageEvent =
  | { readonly type: "stage_entered" }
  /** Sent only after the selection row is persisted. */
  | {
      readonly type: "runtime_resolved";
      readonly runtimeDigest: string;
      readonly componentDigests: readonly string[];
    }
  | { readonly type: "runtime_unavailable" }
  /** The plan validator's positive result: within the task limit, and acyclic. */
  | { readonly type: "plan_accepted"; readonly taskIds: readonly Id[] }
  | { readonly type: "all_tasks_done" }
  | { readonly type: "task_failed_after_retries"; readonly assignmentId: AssignmentId }
  /** The revoked artifact digests; a set that contains any of them is affected. */
  | { readonly type: "runtime_revoked"; readonly digests: readonly string[] }
  | { readonly type: "all_gates_resolved"; readonly findings: readonly Id[] }
  | { readonly type: "runtime_available" }
  | { readonly type: "plan_rejected"; readonly reason: PlanRejection };

const guards: Record<StageTraversalGuard, (s: StageState, e: StageEvent) => boolean> = {
  fan_out: (s) => s.tag !== "exited" && s.fanOut,
  affects_this_set: (s, e) =>
    e.type === "runtime_revoked" && "componentDigests" in s && e.digests.some((d) => s.componentDigests.includes(d)),
};

type Build<K extends StageTraversalTransitionId> = Builder<
  StageState,
  StageEvent,
  WorkEffect,
  FromOf<K>,
  EventOf<K>,
  ToOf<K>
>;

const stage = (s: Stage): Stage => ({ traversal: s.traversal, fanOut: s.fanOut });
const select = (s: Stage): WorkEffect => ({ kind: "select_stage_runtime", traversal: s.traversal });

/** A new runtime set is recorded; the same set as before is not. */
function resolved(s: Selecting, runtimeDigest: string): WorkEffect[] {
  if (s.previousRuntimeDigest === runtimeDigest) return [];
  return [{ kind: "record_fact", fact: { fact: "version_set_advanced", traversal: s.traversal, runtimeDigest } }];
}

/** The revoked set is this traversal's: fence its runs first, then select again. */
const reselect = (s: Selected): Next<Extract<StageState, { tag: "resolving_runtime" }>, WorkEffect> => ({
  state: { tag: "resolving_runtime", ...stage(s), previousRuntimeDigest: s.runtimeDigest },
  effects: [{ kind: "fence_traversal_runs", traversal: s.traversal }, select(s)],
});

/** Another set was revoked: an explicit no-op, recorded. */
function unaffected<S extends Extract<StageState, Selected>>(
  s: S,
  e: { readonly digests: readonly string[] },
): Next<S, WorkEffect> {
  return {
    state: s,
    effects: [
      {
        kind: "record_fact",
        fact: { fact: "revocation_not_affecting", traversal: s.traversal, digests: e.digests },
      },
    ],
  };
}

const build: { [K in StageTraversalTransitionId]: Build<K> } = {
  "pending.stage_entered.resolving_runtime": (s) => ({
    state: { ...s, tag: "resolving_runtime" },
    effects: [select(s)],
  }),
  "resolving_runtime.runtime_resolved.planning": (s, e) => ({
    state: { tag: "planning", ...stage(s), runtimeDigest: e.runtimeDigest, componentDigests: e.componentDigests },
    effects: resolved(s, e.runtimeDigest),
  }),
  "resolving_runtime.runtime_resolved.running": (s, e) => ({
    state: { tag: "running", ...stage(s), runtimeDigest: e.runtimeDigest, componentDigests: e.componentDigests },
    effects: resolved(s, e.runtimeDigest),
  }),
  "resolving_runtime.runtime_unavailable.blocked_runtime": (s) => ({
    state: { ...s, tag: "blocked_runtime" },
    effects: [{ kind: "item_event", itemId: s.traversal.itemId, event: "runtime_unavailable" }],
  }),
  "planning.plan_accepted.running": (s, e) => ({
    state: { ...s, tag: "running" },
    effects: [{ kind: "create_assignments", traversal: s.traversal, taskIds: e.taskIds }],
  }),
  "running.all_tasks_done.gating": (s) => ({
    state: { ...s, tag: "gating", outcome: { variant: "passed" } },
    effects: [{ kind: "request_gates", traversal: s.traversal }],
  }),
  // Every entry into gating requests the gates: gating leaves only on their resolution, also when failed.
  "running.task_failed_after_retries.gating": (s) => ({
    state: { ...s, tag: "gating", outcome: { variant: "failed", reason: "task_failed_after_retries" } },
    effects: [{ kind: "request_gates", traversal: s.traversal }],
  }),
  "running.runtime_revoked.resolving_runtime": reselect,
  "gating.all_gates_resolved.exited": (s, e) => ({
    state: { tag: "exited", traversal: s.traversal, outcome: s.outcome, findings: e.findings },
    effects: [],
  }),
  "blocked_runtime.runtime_available.resolving_runtime": (s) => ({
    state: { ...s, tag: "resolving_runtime" },
    effects: [select(s)],
  }),
  "planning.plan_rejected.gating": (s, e) => ({
    state: { ...s, tag: "gating", outcome: { variant: "failed", reason: e.reason } },
    effects: [
      { kind: "record_fact", fact: { fact: "plan_rejected", traversal: s.traversal, reason: e.reason } },
      { kind: "request_gates", traversal: s.traversal },
    ],
  }),
  "running.runtime_revoked.running": unaffected,
  // No runtime is selected yet, so any revocation may touch the result: select again.
  "resolving_runtime.runtime_revoked.resolving_runtime": (s) => ({ state: s, effects: [select(s)] }),
  "planning.runtime_revoked.resolving_runtime": reselect,
  "planning.runtime_revoked.planning": unaffected,
  "gating.runtime_revoked.resolving_runtime": reselect,
  "gating.runtime_revoked.gating": unaffected,
};

export const stageTransition: Transition<StageState, StageEvent, WorkEffect, InvalidTransition> = machine(
  stageTraversalStep,
  guards,
  build,
);
