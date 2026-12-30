// generated from machines/ship_stage.machine.json by `sim gen`; do not edit

export const SHIP_STAGE_STATES = [
  "planning",
  "assessing",
  "joining",
  "awaiting_approval",
  "dispatching",
  "awaiting_ci",
  "reassessing",
  "recording",
  "verifying_main",
  "waiting_repair",
  "shipped",
  "finding",
  "escalated",
] as const;
export const SHIP_STAGE_FINAL = [
  "shipped",
  "finding",
  "escalated",
] as const;
export const SHIP_STAGE_EVENTS = [
  "ship_planned",
  "nothing_to_ship",
  "plan_refused",
  "owner_required",
  "gate_failed",
  "gate_unusable",
  "approved",
  "rejected",
  "sent_back",
  "review_after_join",
  "second_look",
  "approval_unusable",
  "approval_lost",
  "ci_pending",
  "merge_denied",
  "target_moved",
  "base_joined",
  "join_refused",
  "join_failed",
  "runtime_revoked",
  "operation_stopped",
  "all_steps_verified",
  "published",
  "wait_ended",
  "wait_exhausted",
  "ci_failed",
  "denial_stands",
  "acceptance_missing",
  "acceptance_stored_unverified",
  "repair_started",
  "main_verified",
  "main_failed",
] as const;
export const SHIP_STAGE_GUARDS = [
  "may_join",
  "may_ask_again",
] as const;

export type ShipStageTag = (typeof SHIP_STAGE_STATES)[number];
export type ShipStageEventType = (typeof SHIP_STAGE_EVENTS)[number];
export type ShipStageGuard = (typeof SHIP_STAGE_GUARDS)[number];
export type ShipStageTransitionId =
  | "planning.ship_planned.assessing"
  | "planning.nothing_to_ship.finding"
  | "planning.plan_refused.escalated"
  | "planning.rejected.finding"
  | "planning.sent_back.finding"
  | "planning.target_moved.joining"
  | "planning.target_moved.finding"
  | "assessing.owner_required.awaiting_approval"
  | "assessing.gate_failed.finding"
  | "assessing.gate_unusable.escalated"
  | "assessing.rejected.finding"
  | "assessing.second_look.finding"
  | "assessing.review_after_join.finding"
  | "assessing.sent_back.finding"
  | "assessing.target_moved.joining"
  | "assessing.target_moved.finding"
  | "joining.base_joined.planning"
  | "joining.join_refused.finding"
  | "joining.join_failed.escalated"
  | "joining.rejected.finding"
  | "joining.sent_back.finding"
  | "awaiting_approval.target_moved.joining"
  | "awaiting_approval.target_moved.finding"
  | "awaiting_approval.approved.dispatching"
  | "awaiting_approval.rejected.finding"
  | "awaiting_approval.sent_back.finding"
  | "awaiting_approval.approval_unusable.escalated"
  | "awaiting_approval.approval_lost.planning"
  | "awaiting_approval.approval_lost.escalated"
  | "dispatching.ci_pending.awaiting_ci"
  | "dispatching.merge_denied.reassessing"
  | "dispatching.approval_lost.planning"
  | "dispatching.approval_lost.escalated"
  | "dispatching.target_moved.joining"
  | "dispatching.target_moved.finding"
  | "planning.runtime_revoked.planning"
  | "assessing.runtime_revoked.planning"
  | "joining.runtime_revoked.planning"
  | "awaiting_approval.runtime_revoked.planning"
  | "dispatching.runtime_revoked.planning"
  | "awaiting_ci.runtime_revoked.planning"
  | "reassessing.runtime_revoked.planning"
  | "dispatching.operation_stopped.escalated"
  | "dispatching.all_steps_verified.recording"
  | "dispatching.published.planning"
  | "awaiting_ci.wait_ended.dispatching"
  | "dispatching.wait_exhausted.escalated"
  | "reassessing.sent_back.finding"
  | "reassessing.ci_failed.finding"
  | "reassessing.target_moved.finding"
  | "reassessing.denial_stands.escalated"
  | "recording.acceptance_missing.escalated"
  | "recording.acceptance_stored_unverified.verifying_main"
  | "verifying_main.main_verified.shipped"
  | "verifying_main.main_failed.escalated"
  | "verifying_main.repair_started.waiting_repair"
  | "waiting_repair.main_verified.shipped"
  | "waiting_repair.main_failed.escalated";

export const SHIP_STAGE_INITIAL = "planning" satisfies ShipStageTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function shipStageStep(
  tag: ShipStageTag,
  type: ShipStageEventType,
  guard: (g: ShipStageGuard) => boolean,
): { id: ShipStageTransitionId; to: ShipStageTag } | null {
  switch (tag) {
    case "planning":
      if (type === "ship_planned") {
        return { id: "planning.ship_planned.assessing", to: "assessing" };
      }
      if (type === "nothing_to_ship") {
        return { id: "planning.nothing_to_ship.finding", to: "finding" };
      }
      if (type === "plan_refused") {
        return { id: "planning.plan_refused.escalated", to: "escalated" };
      }
      if (type === "rejected") {
        return { id: "planning.rejected.finding", to: "finding" };
      }
      if (type === "sent_back") {
        return { id: "planning.sent_back.finding", to: "finding" };
      }
      if (type === "target_moved") {
        if (guard("may_join")) return { id: "planning.target_moved.joining", to: "joining" };
        return { id: "planning.target_moved.finding", to: "finding" };
      }
      if (type === "runtime_revoked") {
        return { id: "planning.runtime_revoked.planning", to: "planning" };
      }
      return null;
    case "assessing":
      if (type === "owner_required") {
        return { id: "assessing.owner_required.awaiting_approval", to: "awaiting_approval" };
      }
      if (type === "gate_failed") {
        return { id: "assessing.gate_failed.finding", to: "finding" };
      }
      if (type === "gate_unusable") {
        return { id: "assessing.gate_unusable.escalated", to: "escalated" };
      }
      if (type === "rejected") {
        return { id: "assessing.rejected.finding", to: "finding" };
      }
      if (type === "second_look") {
        return { id: "assessing.second_look.finding", to: "finding" };
      }
      if (type === "review_after_join") {
        return { id: "assessing.review_after_join.finding", to: "finding" };
      }
      if (type === "sent_back") {
        return { id: "assessing.sent_back.finding", to: "finding" };
      }
      if (type === "target_moved") {
        if (guard("may_join")) return { id: "assessing.target_moved.joining", to: "joining" };
        return { id: "assessing.target_moved.finding", to: "finding" };
      }
      if (type === "runtime_revoked") {
        return { id: "assessing.runtime_revoked.planning", to: "planning" };
      }
      return null;
    case "joining":
      if (type === "base_joined") {
        return { id: "joining.base_joined.planning", to: "planning" };
      }
      if (type === "join_refused") {
        return { id: "joining.join_refused.finding", to: "finding" };
      }
      if (type === "join_failed") {
        return { id: "joining.join_failed.escalated", to: "escalated" };
      }
      if (type === "rejected") {
        return { id: "joining.rejected.finding", to: "finding" };
      }
      if (type === "sent_back") {
        return { id: "joining.sent_back.finding", to: "finding" };
      }
      if (type === "runtime_revoked") {
        return { id: "joining.runtime_revoked.planning", to: "planning" };
      }
      return null;
    case "awaiting_approval":
      if (type === "target_moved") {
        if (guard("may_join")) return { id: "awaiting_approval.target_moved.joining", to: "joining" };
        return { id: "awaiting_approval.target_moved.finding", to: "finding" };
      }
      if (type === "approved") {
        return { id: "awaiting_approval.approved.dispatching", to: "dispatching" };
      }
      if (type === "rejected") {
        return { id: "awaiting_approval.rejected.finding", to: "finding" };
      }
      if (type === "sent_back") {
        return { id: "awaiting_approval.sent_back.finding", to: "finding" };
      }
      if (type === "approval_unusable") {
        return { id: "awaiting_approval.approval_unusable.escalated", to: "escalated" };
      }
      if (type === "approval_lost") {
        if (guard("may_ask_again")) return { id: "awaiting_approval.approval_lost.planning", to: "planning" };
        return { id: "awaiting_approval.approval_lost.escalated", to: "escalated" };
      }
      if (type === "runtime_revoked") {
        return { id: "awaiting_approval.runtime_revoked.planning", to: "planning" };
      }
      return null;
    case "dispatching":
      if (type === "ci_pending") {
        return { id: "dispatching.ci_pending.awaiting_ci", to: "awaiting_ci" };
      }
      if (type === "merge_denied") {
        return { id: "dispatching.merge_denied.reassessing", to: "reassessing" };
      }
      if (type === "approval_lost") {
        if (guard("may_ask_again")) return { id: "dispatching.approval_lost.planning", to: "planning" };
        return { id: "dispatching.approval_lost.escalated", to: "escalated" };
      }
      if (type === "target_moved") {
        if (guard("may_join")) return { id: "dispatching.target_moved.joining", to: "joining" };
        return { id: "dispatching.target_moved.finding", to: "finding" };
      }
      if (type === "runtime_revoked") {
        return { id: "dispatching.runtime_revoked.planning", to: "planning" };
      }
      if (type === "operation_stopped") {
        return { id: "dispatching.operation_stopped.escalated", to: "escalated" };
      }
      if (type === "all_steps_verified") {
        return { id: "dispatching.all_steps_verified.recording", to: "recording" };
      }
      if (type === "published") {
        return { id: "dispatching.published.planning", to: "planning" };
      }
      if (type === "wait_exhausted") {
        return { id: "dispatching.wait_exhausted.escalated", to: "escalated" };
      }
      return null;
    case "awaiting_ci":
      if (type === "runtime_revoked") {
        return { id: "awaiting_ci.runtime_revoked.planning", to: "planning" };
      }
      if (type === "wait_ended") {
        return { id: "awaiting_ci.wait_ended.dispatching", to: "dispatching" };
      }
      return null;
    case "reassessing":
      if (type === "runtime_revoked") {
        return { id: "reassessing.runtime_revoked.planning", to: "planning" };
      }
      if (type === "sent_back") {
        return { id: "reassessing.sent_back.finding", to: "finding" };
      }
      if (type === "ci_failed") {
        return { id: "reassessing.ci_failed.finding", to: "finding" };
      }
      if (type === "target_moved") {
        return { id: "reassessing.target_moved.finding", to: "finding" };
      }
      if (type === "denial_stands") {
        return { id: "reassessing.denial_stands.escalated", to: "escalated" };
      }
      return null;
    case "recording":
      if (type === "acceptance_missing") {
        return { id: "recording.acceptance_missing.escalated", to: "escalated" };
      }
      if (type === "acceptance_stored_unverified") {
        return { id: "recording.acceptance_stored_unverified.verifying_main", to: "verifying_main" };
      }
      return null;
    case "verifying_main":
      if (type === "main_verified") {
        return { id: "verifying_main.main_verified.shipped", to: "shipped" };
      }
      if (type === "main_failed") {
        return { id: "verifying_main.main_failed.escalated", to: "escalated" };
      }
      if (type === "repair_started") {
        return { id: "verifying_main.repair_started.waiting_repair", to: "waiting_repair" };
      }
      return null;
    case "waiting_repair":
      if (type === "main_verified") {
        return { id: "waiting_repair.main_verified.shipped", to: "shipped" };
      }
      if (type === "main_failed") {
        return { id: "waiting_repair.main_failed.escalated", to: "escalated" };
      }
      return null;
    default:
      return null;
  }
}
