// generated from machines/delivery.machine.json by `sim gen`; do not edit

export const DELIVERY_STATES = [
  "posted",
  "pending",
  "presented",
  "refused",
  "acknowledged",
  "redirected",
  "held",
  "bounced",
  "timed_out",
] as const;
export const DELIVERY_FINAL = [
  "acknowledged",
  "redirected",
  "bounced",
  "refused",
  "timed_out",
] as const;
export const DELIVERY_EVENTS = [
  "resolve_recipients",
  "bind_batch",
  "uncertain_recovery",
  "turn_committed",
  "processing_interrupted",
  "addressee_dead",
  "recipient_available",
  "ask_deadline_expired",
  "policy_refuses",
] as const;
export const DELIVERY_GUARDS = [
  "recipient_authority_ok",
  "redirect_role",
  "redirect_hold",
] as const;

export type DeliveryTag = (typeof DELIVERY_STATES)[number];
export type DeliveryEventType = (typeof DELIVERY_EVENTS)[number];
export type DeliveryGuard = (typeof DELIVERY_GUARDS)[number];
export type DeliveryTransitionId =
  | "posted.resolve_recipients.pending"
  | "pending.bind_batch.presented"
  | "pending.bind_batch.refused"
  | "presented.uncertain_recovery.presented"
  | "presented.turn_committed.acknowledged"
  | "presented.processing_interrupted.pending"
  | "pending.addressee_dead.redirected"
  | "presented.addressee_dead.redirected"
  | "pending.addressee_dead.held"
  | "presented.addressee_dead.held"
  | "pending.addressee_dead.bounced"
  | "presented.addressee_dead.bounced"
  | "held.recipient_available.pending"
  | "held.ask_deadline_expired.timed_out"
  | "pending.policy_refuses.refused"
  | "presented.policy_refuses.refused"
  | "held.policy_refuses.refused";

export const DELIVERY_INITIAL = "posted" satisfies DeliveryTag;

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
export function deliveryStep(
  tag: DeliveryTag,
  type: DeliveryEventType,
  guard: (g: DeliveryGuard) => boolean,
): { id: DeliveryTransitionId; to: DeliveryTag } | null {
  switch (tag) {
    case "posted":
      if (type === "resolve_recipients") {
        return { id: "posted.resolve_recipients.pending", to: "pending" };
      }
      return null;
    case "pending":
      if (type === "bind_batch") {
        if (guard("recipient_authority_ok")) return { id: "pending.bind_batch.presented", to: "presented" };
        return { id: "pending.bind_batch.refused", to: "refused" };
      }
      if (type === "addressee_dead") {
        if (guard("redirect_role")) return { id: "pending.addressee_dead.redirected", to: "redirected" };
        if (guard("redirect_hold")) return { id: "pending.addressee_dead.held", to: "held" };
        return { id: "pending.addressee_dead.bounced", to: "bounced" };
      }
      if (type === "policy_refuses") {
        return { id: "pending.policy_refuses.refused", to: "refused" };
      }
      return null;
    case "presented":
      if (type === "uncertain_recovery") {
        return { id: "presented.uncertain_recovery.presented", to: "presented" };
      }
      if (type === "turn_committed") {
        return { id: "presented.turn_committed.acknowledged", to: "acknowledged" };
      }
      if (type === "processing_interrupted") {
        return { id: "presented.processing_interrupted.pending", to: "pending" };
      }
      if (type === "addressee_dead") {
        if (guard("redirect_role")) return { id: "presented.addressee_dead.redirected", to: "redirected" };
        if (guard("redirect_hold")) return { id: "presented.addressee_dead.held", to: "held" };
        return { id: "presented.addressee_dead.bounced", to: "bounced" };
      }
      if (type === "policy_refuses") {
        return { id: "presented.policy_refuses.refused", to: "refused" };
      }
      return null;
    case "held":
      if (type === "recipient_available") {
        return { id: "held.recipient_available.pending", to: "pending" };
      }
      if (type === "ask_deadline_expired") {
        return { id: "held.ask_deadline_expired.timed_out", to: "timed_out" };
      }
      if (type === "policy_refuses") {
        return { id: "held.policy_refuses.refused", to: "refused" };
      }
      return null;
    default:
      return null;
  }
}
