// The `turns` row of one logical turn: reserved before presentation, then committed or abandoned.
import type { Digest } from "@acharapakha/factory-contracts";
import type { Transition } from "@acharapakha/factory-kernel";
import { type Builders, type EachType, type InvalidTransition, machine } from "./machine.ts";
import {
  type LogicalTurnGuard,
  type LogicalTurnTransitionId,
  logicalTurnStep,
} from "./machines/logical_turn.generated.ts";
import { isCurrent, isNewAttempt, type RunFenceState } from "./run-fence.ts";
import type { AbandonReason, Fence, LogicalTurn, RunsEffect } from "./types.ts";

export type LogicalTurnState =
  /** `fence` is the attempt recorded on the row: the one that may commit it. */
  | { readonly tag: "reserved"; readonly turn: LogicalTurn; readonly fence: Fence }
  | { readonly tag: "committed"; readonly turn: LogicalTurn; readonly fence: Fence; readonly digest: Digest }
  | { readonly tag: "abandoned"; readonly turn: LogicalTurn; readonly reason: AbandonReason };

export type LogicalTurnEvent =
  /** The checkpoint: `fence` is the committing attempt's, `current` the run fence read under its lock. */
  | { readonly type: "commit"; readonly fence: Fence; readonly current: RunFenceState; readonly digest: Digest }
  /** A new attempt of the same run, or a successor run, takes the turn over under its own fence. */
  | EachType<
      "adopt_native_resume" | "adopt_completed_journal" | "transfer_to_successor_native",
      { readonly fence: Fence }
    >
  | EachType<AbandonReason>;

const guards: { readonly [G in LogicalTurnGuard]: (s: LogicalTurnState, e: LogicalTurnEvent) => boolean } = {
  // A reserved row holds no digest yet, so any digest is new; a replay of a committed turn never reaches here.
  fence_current_and_digest_new: (s, e) =>
    s.tag === "reserved" &&
    e.type === "commit" &&
    e.current.tag === "live" &&
    isCurrent(e.current.fence, e.fence) &&
    // The committing fence must also be the one the reservation was made or adopted under, generation included.
    isCurrent(s.fence, e.fence),
  new_attempt_of_run: (s, e) =>
    s.tag === "reserved" &&
    (e.type === "adopt_native_resume" || e.type === "adopt_completed_journal") &&
    isNewAttempt(s.fence, e.fence),
  different_run: (s, e) =>
    s.tag === "reserved" && e.type === "transfer_to_successor_native" && s.fence.runId !== e.fence.runId,
};

const abandon =
  (reason: AbandonReason) =>
  (
    s: Extract<LogicalTurnState, { tag: "reserved" }>,
  ): { state: Extract<LogicalTurnState, { tag: "abandoned" }>; effects: readonly RunsEffect[] } => ({
    state: { tag: "abandoned", turn: s.turn, reason },
    effects: [],
  });

const adopt = (
  s: Extract<LogicalTurnState, { tag: "reserved" }>,
  e: { readonly fence: Fence },
): { state: Extract<LogicalTurnState, { tag: "reserved" }>; effects: readonly RunsEffect[] } => ({
  state: { tag: "reserved", turn: s.turn, fence: e.fence },
  effects: [],
});

const build: Builders<LogicalTurnState, LogicalTurnEvent, RunsEffect, LogicalTurnTransitionId> = {
  "reserved.commit.committed": (s, e) => ({
    state: { tag: "committed", turn: s.turn, fence: e.fence, digest: e.digest },
    effects: [],
  }),
  "reserved.commit.reserved": (s) => ({
    state: s,
    effects: [{ type: "record_commit_refused", turn: s.turn, reason: "attempt_superseded" }],
  }),
  "reserved.adopt_native_resume.reserved": adopt,
  "reserved.adopt_completed_journal.reserved": adopt,
  "reserved.transfer_to_successor_native.reserved": adopt,
  "reserved.fresh_rehydration.abandoned": abandon("fresh_rehydration"),
  "reserved.failover_fresh_session.abandoned": abandon("failover_fresh_session"),
  "reserved.stop_or_cancel.abandoned": abandon("stop_or_cancel"),
  "reserved.nothing_presented.abandoned": abandon("nothing_presented"),
};

export const logicalTurnTransition: Transition<LogicalTurnState, LogicalTurnEvent, RunsEffect, InvalidTransition> =
  machine(logicalTurnStep, guards, build);
