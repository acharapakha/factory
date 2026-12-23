import type { Fence, LogicalTurn, RunTransitionRequest } from "@acharapakha/factory-contracts";
import type { RunEvent, RunState, TurnOutcome } from "@acharapakha/factory-domain/runs";

/** What a command, a cancel or a fence asked of the run. A successor is asked for only when the run can't yield yet. */
export type Interruption =
  | Extract<RunEvent, { type: "stop_authorized" | "run_cancelled" | "run_fenced" | "successor_started" }>
  | { readonly type: "resume_explicit" };
export interface TransitionFacts {
  /** The run's reserved turn and the fence that holds it. */
  reserved: { logicalTurn: LogicalTurn; fence: Fence } | null;
  /** The outcome of the checkpoint that the request names. */
  committed?: TurnOutcome | undefined;
  interruption?: Interruption | undefined;
}

/** Whether the request can only come from a command, a cancel or a fence. */
export function interrupts({ fromState, toState }: Pick<RunTransitionRequest, "fromState" | "toState">) {
  if (fromState === toState || toState === "stopping") return true;
  if (fromState === "stopped") return toState !== "superseded";
  return fromState !== "stopping" && (toState === "stopped" || toState === "cancelled");
}

/**
 * The machine event behind a change of state. The request names only the two states and a cause, so stored facts
 * supply the rest. The run machine then decides whether the event leads to the requested state.
 */
export function eventFor(from: RunState, toState: string, facts: TransitionFacts): RunEvent | undefined {
  const { reserved, committed, interruption } = facts;
  if (interrupts({ fromState: from.tag, toState }))
    return interruption?.type === "resume_explicit"
      ? { type: "resume_explicit", providerEligible: toState === "idle" }
      : interruption;
  switch (toState) {
    case "provisioning":
      return { type: "slots_granted" };
    case "requested":
      return { type: "quota_reset" };
    case "admitting":
      return from.tag === "suspended"
        ? { type: "quota_reset" }
        : { type: "admit_requested", inputAvailable: true, paused: false, ownerInput: false };
    case "in_turn":
      // A turn that was committed before its attempt was lost is no longer reserved. The run still holds it.
      if (from.tag === "recovering")
        return { type: "attempt_started", turn: reserved?.logicalTurn ?? from.turn, providerEligible: true };
      return reserved ? { type: "turn_reserved", turn: reserved.logicalTurn } : undefined;
    case "recovering":
      return { type: "turn_lost" };
    case "suspended":
      if (from.tag === "in_turn") return { type: "turn_limit" };
      if (from.tag !== "recovering") return { type: "binding_exhausted" };
      if (!reserved) return undefined;
      return {
        type: "turn_limit",
        handoff: { tag: "suspended_handoff", journalLimit: true, turn: reserved.logicalTurn, fence: reserved.fence },
      };
    case "completed":
      return { type: "task_result_submitted" };
    case "superseded":
      return { type: ["idle", "stopped", "stopping"].includes(from.tag) ? "successor_started" : "failover_decided" };
    case "failed":
      return { type: from.tag === "recovering" ? "recovery_exhausted" : "provision_failed" };
    case "stopped":
    case "cancelled":
      return { type: "interrupt_confirmed" };
    case "idle":
    case "awaiting_input":
    case "awaiting_approval":
      if (from.tag === "in_turn")
        return committed
          ? { type: "turn_committed", outcome: committed }
          : { type: "turn_abandoned", waitingFor: toState === "awaiting_input" };
      if (from.tag === "provisioning") return { type: "sandbox_ready" };
      if (from.tag === "suspended") return { type: "quota_reset" };
      if (from.tag === "awaiting_input") return { type: "input_available" };
      return undefined;
    default:
      return undefined;
  }
}
