// The run of an assignment: provisioning, admitted turns, waits, recovery, interrupts and how it ends.
import {
  type Builders,
  type Each,
  type EachType,
  type InvalidTransition,
  machine,
  type RunId,
  type Step,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import { type RunGuard, type RunTag, type RunTransitionId, runStep } from "./machines/run.generated.ts";
import type { TurnExecutionState } from "./turn-execution.ts";
import {
  type FenceReason,
  type Interrupt,
  type LogicalTurn,
  type RunsEffect,
  sameAssignment,
  sameTurn,
  type TurnOutcome,
} from "./types.ts";

/** Why a run failed. */
export type RunFailure = "auth_isolation_unsupported" | "provision_failed" | "recovery_exhausted";

interface Base {
  readonly runId: RunId;
}
type PlainTag = Exclude<RunTag, "failed" | "admitting" | "in_turn" | "recovering" | "stopping" | "suspended">;
type LimitHandoff = Extract<TurnExecutionState, { tag: "suspended_handoff" | "failover_handoff" }>;

export type RunState =
  | Each<PlainTag, Base>
  | (Base & { readonly tag: "failed"; readonly reason: RunFailure })
  /** `attachActive`: the turn returns to `attached` (owner input from the attach view, or an attach during the turn). */
  | (Base & { readonly tag: "admitting"; readonly attachActive: boolean; readonly turn?: LogicalTurn })
  | (Base & { readonly tag: "in_turn"; readonly turn: LogicalTurn; readonly attachActive: boolean })
  | (Base & { readonly tag: "recovering"; readonly turn: LogicalTurn; readonly attachActive: boolean })
  | (Base & { readonly tag: "suspended" } & (
        | { readonly provisioned: false; readonly turn?: never }
        | { readonly provisioned: true; readonly turn?: LogicalTurn }
      ))
  /** `interrupt`: the pending disposition, applied on `interrupt_confirmed`. */
  | (Base & { readonly tag: "stopping"; readonly interrupt: Interrupt });

export type RunEvent =
  | { readonly type: "turn_reserved"; readonly turn: LogicalTurn }
  | { readonly type: "turn_committed"; readonly outcome: TurnOutcome }
  /** Recovery supplies the handoff for a confirmed journal limit. */
  | { readonly type: "turn_limit"; readonly handoff?: LimitHandoff }
  /** The turn ended with nothing presented; `waitingFor`: its objective waits on an answer. */
  | { readonly type: "turn_abandoned"; readonly waitingFor: boolean }
  /** `ownerInput`: the input was typed by the attached owner. */
  | {
      readonly type: "admit_requested";
      readonly inputAvailable: boolean;
      readonly paused: boolean;
      readonly ownerInput: boolean;
    }
  /** `providerEligible`: in the role's binding chain, schedulable, and no revoked digest in the assembly. */
  | { readonly type: "resume_explicit"; readonly providerEligible: boolean }
  /** Control supplies the same reservation to the replacement turn sub-machine. */
  | { readonly type: "attempt_started"; readonly providerEligible: boolean; readonly turn: LogicalTurn }
  | { readonly type: "run_fenced"; readonly reason: FenceReason }
  | EachType<
      | RunFailure
      | "slots_granted"
      | "binding_exhausted"
      | "sandbox_ready"
      | "turn_lost"
      | "stop_authorized"
      | "run_cancelled"
      | "interrupt_confirmed"
      | "approval_resolved"
      | "approval_expired"
      | "input_available"
      | "ask_no_answer"
      | "quota_reset"
      | "failover_decided"
      | "attach_interactive"
      | "attach_released"
      | "task_result_submitted"
      | "successor_started"
    >;

const SLOT_HOLDING: ReadonlySet<RunTag> = new Set<RunTag>([
  "provisioning",
  "admitting",
  "in_turn",
  "recovering",
  "stopping",
]);

/** True for the states that hold a turn slot; every exit from one of them releases it. */
export function holdsTurnSlot(tag: RunTag): boolean {
  return SLOT_HOLDING.has(tag);
}

const attachActive = (s: RunState): boolean =>
  s.tag === "attached" || ((s.tag === "in_turn" || s.tag === "admitting" || s.tag === "recovering") && s.attachActive);
const waitingFor = (e: RunEvent): boolean =>
  (e.type === "turn_committed" && e.outcome === "waiting_for") || (e.type === "turn_abandoned" && e.waitingFor);

const guards: { readonly [G in RunGuard]: (s: RunState, e: RunEvent) => boolean } = {
  approval_requested: (_s, e) => e.type === "turn_committed" && e.outcome === "approval_requested",
  waiting_for: (_s, e) => waitingFor(e),
  attach_active: (s) => attachActive(s),
  is_stop: (s) => s.tag === "stopping" && s.interrupt.kind !== "cancel",
  provider_eligible: (s, e) =>
    (e.type === "resume_explicit" && e.providerEligible) ||
    (s.tag === "recovering" &&
      e.type === "attempt_started" &&
      e.providerEligible &&
      e.turn !== undefined &&
      sameAssignment(s.turn, e.turn) &&
      e.turn.logicalTurnSeq >= s.turn.logicalTurnSeq),
  input_available_not_paused: (_s, e) => e.type === "admit_requested" && e.inputAvailable && !e.paused,
  owner_input: (_s, e) => e.type === "admit_requested" && e.ownerInput,
  retained_turn: (s) => s.tag === "suspended" && s.turn !== undefined,
  needs_provisioning: (s) => s.tag === "suspended" && !s.provisioned,
  reservation_matches: (s, e) =>
    s.tag === "admitting" && e.type === "turn_reserved" && (s.turn === undefined || sameTurn(s.turn, e.turn)),
  journal_limit_confirmed: (s, e) =>
    s.tag === "recovering" &&
    e.type === "turn_limit" &&
    e.handoff?.journalLimit === true &&
    (e.handoff.tag === "suspended_handoff" || e.handoff.tag === "failover_handoff") &&
    e.handoff.fence.runId === s.runId &&
    sameTurn(s.turn, e.handoff.turn),
};

/** Moves to a state that carries only the run id. */
const go =
  <T extends PlainTag>(tag: T, effects: (s: Base) => readonly RunsEffect[] = () => []) =>
  (s: Base): Step<Base & { readonly tag: T }, RunsEffect> => ({ state: { tag, runId: s.runId }, effects: effects(s) });

const fail =
  (reason: RunFailure, effects: (s: Base) => readonly RunsEffect[] = () => []) =>
  (s: Base): Step<Extract<RunState, { tag: "failed" }>, RunsEffect> => ({
    state: { tag: "failed", runId: s.runId, reason },
    effects: effects(s),
  });

type InterruptEvent = Extract<RunEvent, { type: "stop_authorized" | "run_cancelled" | "run_fenced" }>;

function interruptOf(e: InterruptEvent): Interrupt {
  switch (e.type) {
    case "stop_authorized":
      return { kind: "stop" };
    case "run_cancelled":
      return { kind: "cancel" };
    case "run_fenced":
      return { kind: "fence", reason: e.reason };
  }
}

/** In a turn: the interrupt becomes the pending disposition and is forwarded to the turn sub-machine. */
const toStopping = (s: Base, e: InterruptEvent): Step<Extract<RunState, { tag: "stopping" }>, RunsEffect> => {
  const interrupt = interruptOf(e);
  return {
    state: { tag: "stopping", runId: s.runId, interrupt },
    effects: [{ type: "interrupt_turn", runId: s.runId, interrupt }],
  };
};
/** Already stopping: a later interrupt replaces the pending disposition. */
const RANK: { readonly [K in Interrupt["kind"]]: number } = { stop: 1, cancel: 2, fence: 3 };

/**
 * Already stopping: precedence is fence > cancel > stop. A stronger interrupt replaces the pending one; a weaker or
 * equal one never does, so a stop cannot undo a cancel's cleanup and nothing drops a fence's successor handling.
 */
const restop = (
  s: Extract<RunState, { tag: "stopping" }>,
  e: InterruptEvent,
): Step<Extract<RunState, { tag: "stopping" }>, RunsEffect> => {
  const incoming = interruptOf(e);
  const interrupt = RANK[incoming.kind] > RANK[s.interrupt.kind] ? incoming : s.interrupt;
  return { state: { tag: "stopping", runId: s.runId, interrupt }, effects: [] };
};

/** In recovery the turn sub-machine waits in `recovering_handoff`: the interrupt reaches it and abandons the turn. */
const interruptRecovery =
  <T extends "stopped" | "cancelled">(tag: T) =>
  (s: Base, e: InterruptEvent): Step<Base & { readonly tag: T }, RunsEffect> => ({
    state: { tag, runId: s.runId },
    effects: [{ type: "interrupt_turn", runId: s.runId, interrupt: interruptOf(e) }],
  });

/** Interrupted before a slot was granted: the pending request is withdrawn. */
const withdraw = (s: Base): readonly RunsEffect[] => [{ type: "withdraw_slot_request", runId: s.runId }];

function abandon(
  s: Base & { readonly turn?: LogicalTurn },
  reason: "stop_or_cancel" | "failover_fresh_session",
): readonly RunsEffect[] {
  return s.turn === undefined ? [] : [{ type: "abandon_turn", turn: s.turn, reason }];
}

const abandonOnFailover = (s: Base & { readonly turn?: LogicalTurn }): readonly RunsEffect[] =>
  abandon(s, "failover_fresh_session");
const abandonOnInterrupt = (s: Base & { readonly turn?: LogicalTurn }): readonly RunsEffect[] =>
  abandon(s, "stop_or_cancel");
const interruptAdmission = (s: Base & { readonly turn?: LogicalTurn }): readonly RunsEffect[] => [
  ...abandonOnInterrupt(s),
  ...withdraw(s),
];

type Suspended = Extract<RunState, { tag: "suspended" }>;

const suspendUnprovisioned = (s: Base): Step<Suspended, RunsEffect> => ({
  state: { tag: "suspended", runId: s.runId, provisioned: false },
  effects: [],
});

const suspend = (s: Base & { readonly turn?: LogicalTurn }): Step<Suspended, RunsEffect> => ({
  state: { tag: "suspended", runId: s.runId, provisioned: true, ...(s.turn === undefined ? {} : { turn: s.turn }) },
  effects: [],
});

const admit = (
  s: Base & { readonly turn?: LogicalTurn },
  attach: boolean,
): Step<Extract<RunState, { tag: "admitting" }>, RunsEffect> => ({
  state: { tag: "admitting", runId: s.runId, attachActive: attach, ...(s.turn === undefined ? {} : { turn: s.turn }) },
  effects: [],
});

const build: Builders<RunState, RunEvent, RunsEffect, RunTransitionId> = {
  "requested.slots_granted.provisioning": go("provisioning"),
  "requested.binding_exhausted.suspended": suspendUnprovisioned,
  "requested.provision_failed.failed": fail("provision_failed"),
  "provisioning.sandbox_ready.idle": go("idle"),
  "provisioning.auth_isolation_unsupported.failed": fail("auth_isolation_unsupported"),
  "provisioning.provision_failed.failed": fail("provision_failed"),
  "in_turn.turn_limit.suspended": suspend,
  "recovering.turn_limit.suspended": suspend,
  "in_turn.turn_committed.awaiting_approval": go("awaiting_approval"),
  "in_turn.turn_committed.awaiting_input": go("awaiting_input"),
  "in_turn.turn_committed.attached": go("attached"),
  "in_turn.turn_committed.idle": go("idle"),
  "in_turn.turn_lost.recovering": (s) => ({
    state: { tag: "recovering", runId: s.runId, turn: s.turn, attachActive: s.attachActive },
    effects: [],
  }),
  "in_turn.stop_authorized.stopping": toStopping,
  "in_turn.run_cancelled.stopping": toStopping,
  "recovering.attempt_started.in_turn": (s, e) => ({
    state: { tag: "in_turn", runId: s.runId, turn: e.turn, attachActive: s.attachActive },
    effects: [],
  }),
  "recovering.recovery_exhausted.failed": fail("recovery_exhausted", abandonOnFailover),
  "stopping.interrupt_confirmed.stopped": go("stopped"),
  "stopping.interrupt_confirmed.cancelled": go("cancelled"),
  "stopped.resume_explicit.idle": go("idle"),
  "stopped.stop_authorized.stopped": go("stopped"),
  "awaiting_approval.approval_resolved.idle": go("idle"),
  "awaiting_approval.approval_expired.idle": go("idle"),
  "awaiting_input.input_available.idle": go("idle"),
  "awaiting_input.ask_no_answer.idle": go("idle"),
  "suspended.quota_reset.admitting": (s) => admit(s, false),
  "suspended.quota_reset.requested": go("requested"),
  "suspended.quota_reset.idle": go("idle"),
  "suspended.failover_decided.superseded": go("superseded", abandonOnFailover),
  "idle.binding_exhausted.suspended": suspend,
  "idle.attach_interactive.attached": go("attached"),
  "attached.attach_released.idle": go("idle"),
  "admitting.attach_released.admitting": (s) => ({ state: { ...s, attachActive: false }, effects: [] }),
  "in_turn.attach_released.in_turn": (s) => ({ state: { ...s, attachActive: false }, effects: [] }),
  "recovering.attach_released.recovering": (s) => ({ state: { ...s, attachActive: false }, effects: [] }),
  "idle.task_result_submitted.completed": go("completed"),
  "idle.successor_started.superseded": go("superseded"),
  "idle.stop_authorized.stopped": go("stopped"),
  "awaiting_input.stop_authorized.stopped": go("stopped"),
  "awaiting_approval.stop_authorized.stopped": go("stopped"),
  "suspended.stop_authorized.stopped": go("stopped", abandonOnInterrupt),
  "stopped.run_cancelled.cancelled": go("cancelled"),
  "idle.run_cancelled.cancelled": go("cancelled"),
  "awaiting_input.run_cancelled.cancelled": go("cancelled"),
  "awaiting_approval.run_cancelled.cancelled": go("cancelled"),
  "suspended.run_cancelled.cancelled": go("cancelled", abandonOnInterrupt),
  "requested.stop_authorized.stopped": go("stopped", withdraw),
  "provisioning.stop_authorized.stopped": go("stopped"),
  "recovering.stop_authorized.stopped": interruptRecovery("stopped"),
  "attached.stop_authorized.stopped": go("stopped"),
  "requested.run_cancelled.cancelled": go("cancelled", withdraw),
  "provisioning.run_cancelled.cancelled": go("cancelled"),
  "recovering.run_cancelled.cancelled": interruptRecovery("cancelled"),
  "attached.run_cancelled.cancelled": go("cancelled"),
  "idle.admit_requested.admitting": (s) => admit(s, false),
  "admitting.turn_reserved.in_turn": (s, e) => ({
    state: { tag: "in_turn", runId: s.runId, turn: e.turn, attachActive: s.attachActive },
    effects: [],
  }),
  "admitting.binding_exhausted.suspended": suspend,
  "admitting.failover_decided.superseded": go("superseded", abandonOnFailover),
  "admitting.provision_failed.failed": fail("provision_failed", abandonOnFailover),
  "admitting.auth_isolation_unsupported.failed": fail("auth_isolation_unsupported", abandonOnFailover),
  "admitting.stop_authorized.stopped": go("stopped", interruptAdmission),
  "admitting.run_cancelled.cancelled": go("cancelled", interruptAdmission),
  "attached.admit_requested.admitting": (s) => admit(s, true),
  "in_turn.attach_interactive.in_turn": (s) => ({ state: { ...s, attachActive: true }, effects: [] }),
  "in_turn.turn_abandoned.awaiting_input": go("awaiting_input"),
  "in_turn.turn_abandoned.attached": go("attached"),
  "in_turn.turn_abandoned.idle": go("idle"),
  "recovering.failover_decided.superseded": go("superseded", abandonOnFailover),
  // The provider is no longer eligible: no session starts on it; a successor is requested by role.
  "stopped.resume_explicit.stopped": go("stopped", (s) => [{ type: "request_successor", runId: s.runId }]),
  "in_turn.run_fenced.stopping": toStopping,
  "requested.run_fenced.stopped": go("stopped", withdraw),
  "provisioning.run_fenced.stopped": go("stopped"),
  "admitting.run_fenced.stopped": go("stopped", interruptAdmission),
  "idle.run_fenced.stopped": go("stopped"),
  "awaiting_input.run_fenced.stopped": go("stopped"),
  "awaiting_approval.run_fenced.stopped": go("stopped"),
  "suspended.run_fenced.stopped": go("stopped", abandonOnInterrupt),
  "recovering.run_fenced.stopped": interruptRecovery("stopped"),
  "attached.run_fenced.stopped": go("stopped"),
  "stopped.run_fenced.stopped": go("stopped"),
  "stopping.successor_started.superseded": go("superseded"),
  "stopped.successor_started.superseded": go("superseded"),
  "stopping.stop_authorized.stopping": restop,
  "stopping.run_cancelled.stopping": restop,
  "stopping.run_fenced.stopping": restop,
};

/** Effects that follow from the states left and entered alone. */
function after(from: RunState, to: RunState): readonly RunsEffect[] {
  const effects: RunsEffect[] = [];
  if (holdsTurnSlot(from.tag) && !holdsTurnSlot(to.tag)) effects.push({ type: "release_turn_slot", runId: to.runId });
  if (attachActive(from) && !attachActive(to)) effects.push({ type: "release_attach", runId: to.runId });
  if (to.tag === "cancelled") effects.push({ type: "close_open_waits", runId: to.runId });
  return effects;
}

export const runTransition: Transition<RunState, RunEvent, RunsEffect, InvalidTransition> = machine(
  runStep,
  guards,
  build,
  after,
);
