// The turn sub-machine inside the run's `in_turn`: bind a batch, present it, execute, checkpoint, hand off.
import type { Id } from "@acharapakha/factory-contracts";
import type { Transition } from "@acharapakha/factory-kernel";
import type { LogicalTurnEvent } from "./logical-turn.ts";
import { type Builders, type Each, type EachType, type InvalidTransition, machine, type Step } from "./machine.ts";
import {
  type TurnExecutionGuard,
  type TurnExecutionTag,
  type TurnExecutionTransitionId,
  turnExecutionStep,
} from "./machines/turn_execution.generated.ts";
import { isCurrent, isNewAttempt } from "./run-fence.ts";
import {
  type Fence,
  type FenceReason,
  type Interrupt,
  type LogicalTurn,
  type RunsEffect,
  sameAssignment,
  sameTurn,
  type TurnOutcome,
} from "./types.ts";

/** Why a turn went to recovery. */
export type RecoveryCause =
  "crash_before_input" | "adapter_incompatible" | "process_killed" | "heartbeat_lost" | "adapter_error";

interface Base {
  readonly turn: LogicalTurn;
  readonly fence: Fence;
}
type Batched = Base & { readonly batchId: Id };

/** Final substates: the run machine reads the handoff and takes the matching event. */
type HandoffTag = Exclude<
  TurnExecutionTag,
  | "binding_batch"
  | "presenting"
  | "executing"
  | "committing"
  | "limit_hit"
  | "recovering_handoff"
  | "stopping_handoff"
  | "suspended_handoff"
  | "failover_handoff"
>;

export type TurnExecutionState =
  | (Base & { readonly tag: "binding_batch" })
  | Each<"presenting" | "executing", Batched>
  | (Base & { readonly tag: "committing" })
  | Each<"limit_hit" | "suspended_handoff" | "failover_handoff", Base & { readonly journalLimit?: true }>
  | (Base & { readonly tag: "recovering_handoff"; readonly cause: RecoveryCause })
  | (Base & { readonly tag: "stopping_handoff"; readonly interrupt: Interrupt })
  | Each<HandoffTag, Base>;

export type TurnExecutionEvent =
  | { readonly type: "batch_bound"; readonly batchId: Id }
  | { readonly type: "inbox_empty"; readonly objectiveWaiting: boolean }
  | { readonly type: "delivery_refused_by_policy"; readonly deliveryId: Id; readonly rule: Id }
  | { readonly type: "turn_committed"; readonly outcome: TurnOutcome }
  | { readonly type: "run_fenced"; readonly reason: FenceReason }
  /** Control confirmed a sealed limit for this turn and its original writer. */
  | ({ readonly type: "journal_limit" } & Base)
  /**
   * A new attempt took over under `fence`, continuing `turn` (or a fresh one) the way recovery chose:
   * `continuation` is the logical-turn event recovery applied.
   */
  | {
      readonly type: "attempt_replaced";
      readonly turn: LogicalTurn;
      readonly fence: Fence;
      readonly continuation: Exclude<LogicalTurnEvent["type"], "commit" | "stop_or_cancel" | "nothing_presented">;
    }
  | EachType<
      | RecoveryCause
      | "adapter_turn_started"
      | "adapter_turn_completed"
      | "adapter_turn_limit"
      | "cmd_authorized_stop"
      | "cmd_cancel"
      | "attempt_superseded"
      | "policy_wait_reset"
      | "policy_failover_next_profile"
      | "provider_down"
      | "commit_retry"
      | "recovery_exhausted"
    >;

const outcomeIs =
  (outcome: TurnOutcome) =>
  (_s: TurnExecutionState, e: TurnExecutionEvent): boolean =>
    e.type === "turn_committed" && e.outcome === outcome;

const guards: { readonly [G in TurnExecutionGuard]: (s: TurnExecutionState, e: TurnExecutionEvent) => boolean } = {
  objective_waiting: (_s, e) => e.type === "inbox_empty" && e.objectiveWaiting,
  end_or_max_steps: outcomeIs("continue"),
  waiting: outcomeIs("waiting_for"),
  approval_required: outcomeIs("approval_requested"),
  journal_completed: (s, e) =>
    e.type === "attempt_replaced" &&
    e.continuation === "adopt_completed_journal" &&
    isNewAttempt(s.fence, e.fence) &&
    sameTurn(s.turn, e.turn),
  adopted_staged_or_rehydrated: (s, e) =>
    e.type === "attempt_replaced" &&
    isNewAttempt(s.fence, e.fence) &&
    ((e.continuation === "adopt_native_resume" && sameTurn(s.turn, e.turn)) ||
      (e.continuation === "fresh_rehydration" &&
        sameAssignment(s.turn, e.turn) &&
        e.turn.logicalTurnSeq > s.turn.logicalTurnSeq)),
  journal_matches: (s, e) => e.type === "journal_limit" && sameTurn(s.turn, e.turn) && isCurrent(s.fence, e.fence),
};

type At<T extends TurnExecutionTag> = Extract<TurnExecutionState, { tag: T }>;
type Out<T extends TurnExecutionTag> = Step<At<T>, RunsEffect>;

const keep = ({ turn, fence }: Base): Base => ({ turn, fence });

const recover =
  (cause: RecoveryCause) =>
  (s: Base): Out<"recovering_handoff"> => ({ state: { tag: "recovering_handoff", ...keep(s), cause }, effects: [] });

const abandonFor =
  (reason: "stop_or_cancel" | "nothing_presented") =>
  (s: Base): readonly RunsEffect[] => [{ type: "abandon_turn", turn: s.turn, reason }];

const stopping = (s: Base, interrupt: Interrupt): Out<"stopping_handoff"> => ({
  state: { tag: "stopping_handoff", ...keep(s), interrupt },
  effects: abandonFor("stop_or_cancel")(s),
});
const onStop = (s: Base): Out<"stopping_handoff"> => stopping(s, { kind: "stop" });
const onCancel = (s: Base): Out<"stopping_handoff"> => stopping(s, { kind: "cancel" });
const onFence = (s: Base, e: Extract<TurnExecutionEvent, { type: "run_fenced" }>): Out<"stopping_handoff"> =>
  stopping(s, { kind: "fence", reason: e.reason });

const commit = (s: Base): Out<"committing"> => ({
  state: { tag: "committing", ...keep(s) },
  effects: [{ type: "commit_turn", turn: s.turn, fence: s.fence }],
});

const build: Builders<TurnExecutionState, TurnExecutionEvent, RunsEffect, TurnExecutionTransitionId> = {
  "binding_batch.batch_bound.presenting": (s, e) => ({
    state: { tag: "presenting", ...keep(s), batchId: e.batchId },
    effects: [{ type: "run_turn", turn: s.turn, fence: s.fence, batchId: e.batchId }],
  }),
  "binding_batch.inbox_empty.awaiting_input_handoff": (s) => ({
    state: { tag: "awaiting_input_handoff", ...keep(s) },
    effects: abandonFor("nothing_presented")(s),
  }),
  "binding_batch.inbox_empty.abandoned_handoff": (s) => ({
    state: { tag: "abandoned_handoff", ...keep(s) },
    effects: abandonFor("nothing_presented")(s),
  }),
  "binding_batch.delivery_refused_by_policy.binding_batch": (s, e) => ({
    state: s,
    effects: [{ type: "record_delivery_refused", turn: s.turn, deliveryId: e.deliveryId, rule: e.rule }],
  }),
  "presenting.adapter_turn_started.executing": (s) => ({ state: { ...s, tag: "executing" }, effects: [] }),
  "presenting.crash_before_input.recovering_handoff": recover("crash_before_input"),
  "presenting.adapter_incompatible.recovering_handoff": recover("adapter_incompatible"),
  "executing.adapter_turn_completed.committing": commit,
  "executing.adapter_turn_limit.limit_hit": (s) => ({ state: { tag: "limit_hit", ...keep(s) }, effects: [] }),
  "executing.process_killed.recovering_handoff": recover("process_killed"),
  "executing.heartbeat_lost.recovering_handoff": recover("heartbeat_lost"),
  "executing.adapter_error.recovering_handoff": recover("adapter_error"),
  "committing.turn_committed.idle_handoff": (s) => ({ state: { tag: "idle_handoff", ...keep(s) }, effects: [] }),
  "committing.turn_committed.awaiting_input_handoff": (s) => ({
    state: { tag: "awaiting_input_handoff", ...keep(s) },
    effects: [],
  }),
  "committing.turn_committed.awaiting_approval_handoff": (s) => ({
    state: { tag: "awaiting_approval_handoff", ...keep(s) },
    effects: [],
  }),
  "committing.turn_committed.completed_handoff": (s) => ({
    state: { tag: "completed_handoff", ...keep(s) },
    effects: [],
  }),
  "committing.attempt_superseded.attempt_superseded_exit": (s) => ({
    state: { tag: "attempt_superseded_exit", ...keep(s) },
    effects: [],
  }),
  "committing.commit_retry.committing": commit,
  "limit_hit.policy_wait_reset.suspended_handoff": (s) => ({
    state: { ...s, tag: "suspended_handoff" },
    effects: [],
  }),
  "limit_hit.policy_failover_next_profile.failover_handoff": (s) => ({
    state: { ...s, tag: "failover_handoff" },
    effects: [],
  }),
  // The journal holds the finished turn: checkpoint it under the new fence; the model never runs again.
  "recovering_handoff.attempt_replaced.committing": (_s, e) => commit({ turn: e.turn, fence: e.fence }),
  "recovering_handoff.attempt_replaced.binding_batch": (_s, e) => ({
    state: { tag: "binding_batch", turn: e.turn, fence: e.fence },
    effects: [],
  }),
  "recovering_handoff.adapter_incompatible.failover_handoff": (s) => ({
    state: { tag: "failover_handoff", ...keep(s) },
    effects: [],
  }),
  "recovering_handoff.provider_down.failover_handoff": (s) => ({
    state: { tag: "failover_handoff", ...keep(s) },
    effects: [],
  }),
  "recovering_handoff.recovery_exhausted.failover_handoff": (s) => ({
    state: { tag: "failover_handoff", ...keep(s) },
    effects: [],
  }),
  "recovering_handoff.journal_limit.limit_hit": (s) => ({
    state: { tag: "limit_hit", ...keep(s), journalLimit: true },
    effects: [],
  }),
  "binding_batch.cmd_authorized_stop.stopping_handoff": onStop,
  "binding_batch.cmd_cancel.stopping_handoff": onCancel,
  "binding_batch.run_fenced.stopping_handoff": onFence,
  "presenting.cmd_authorized_stop.stopping_handoff": onStop,
  "presenting.cmd_cancel.stopping_handoff": onCancel,
  "presenting.run_fenced.stopping_handoff": onFence,
  "executing.cmd_authorized_stop.stopping_handoff": onStop,
  "executing.cmd_cancel.stopping_handoff": onCancel,
  "executing.run_fenced.stopping_handoff": onFence,
  "committing.cmd_authorized_stop.stopping_handoff": onStop,
  "committing.cmd_cancel.stopping_handoff": onCancel,
  "committing.run_fenced.stopping_handoff": onFence,
  "limit_hit.cmd_authorized_stop.stopping_handoff": onStop,
  "limit_hit.cmd_cancel.stopping_handoff": onCancel,
  "limit_hit.run_fenced.stopping_handoff": onFence,
  "recovering_handoff.cmd_authorized_stop.stopping_handoff": onStop,
  "recovering_handoff.cmd_cancel.stopping_handoff": onCancel,
  "recovering_handoff.run_fenced.stopping_handoff": onFence,
};

export const turnExecutionTransition: Transition<
  TurnExecutionState,
  TurnExecutionEvent,
  RunsEffect,
  InvalidTransition
> = machine(turnExecutionStep, guards, build);
