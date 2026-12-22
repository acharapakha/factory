// The run fence: one row per run whose generation every write a run causes is checked against.
import type { AttemptId, Transition } from "@acharapakha/factory-kernel";
import { type Builders, type InvalidTransition, machine } from "./machine.ts";
import { type RunFenceTransitionId, runFenceStep } from "./machines/run_fence.generated.ts";
import type { Fence, FenceBumpReason, FenceReason, RunsEffect } from "./types.ts";

export type RunFenceState =
  | { readonly tag: "live"; readonly fence: Fence }
  /** The successor bump: never bumped again, and every fenced write under it is refused. */
  | { readonly tag: "terminal"; readonly fence: Fence };

export type RunFenceEvent =
  | { readonly type: "fence_new_attempt"; readonly attemptId: AttemptId }
  | { readonly type: "fence_revoke"; readonly reason: FenceReason }
  | { readonly type: "fence_stop" }
  | { readonly type: "successor_created" };

/** True when `presented` is the current fence: same run, same attempt, same generation. */
export function isCurrent(current: Fence, presented: Fence): boolean {
  return (
    current.runId === presented.runId &&
    current.attemptId === presented.attemptId &&
    current.generation === presented.generation
  );
}

export function isNewAttempt(previous: Fence, replacement: Fence): boolean {
  return (
    previous.runId === replacement.runId &&
    previous.attemptId !== replacement.attemptId &&
    replacement.generation > previous.generation
  );
}

function bump(fence: Fence, reason: FenceBumpReason, attemptId: AttemptId = fence.attemptId) {
  const next: Fence = { runId: fence.runId, attemptId, generation: fence.generation + 1 };
  const effect: RunsEffect = { type: "record_fence_bump", fence: next, reason };
  return { fence: next, effects: [effect] };
}

const build: Builders<RunFenceState, RunFenceEvent, RunsEffect, RunFenceTransitionId> = {
  "live.fence_new_attempt.live": (s, e) => {
    const { fence, effects } = bump(s.fence, "new_attempt", e.attemptId);
    return { state: { tag: "live", fence }, effects };
  },
  "live.fence_revoke.live": (s, e) => {
    const { fence, effects } = bump(s.fence, e.reason);
    return { state: { tag: "live", fence }, effects };
  },
  "live.fence_stop.live": (s) => {
    const { fence, effects } = bump(s.fence, "stop");
    return { state: { tag: "live", fence }, effects };
  },
  "live.successor_created.terminal": (s) => {
    const { fence, effects } = bump(s.fence, "successor");
    return { state: { tag: "terminal", fence }, effects };
  },
};

export const runFenceTransition: Transition<RunFenceState, RunFenceEvent, RunsEffect, InvalidTransition> = machine(
  runFenceStep,
  {},
  build,
);
