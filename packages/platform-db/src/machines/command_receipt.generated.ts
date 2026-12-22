// generated from machines/command_receipt.machine.json by `sim gen`; do not edit

export const COMMAND_RECEIPT_STATES = [
  "received",
  "checking",
  "rejected",
  "conflict",
  "replayed",
  "accepted",
  "applied",
  "declined",
] as const;
export const COMMAND_RECEIPT_FINAL = [
  "rejected",
  "conflict",
  "replayed",
  "applied",
  "declined",
] as const;
export const COMMAND_RECEIPT_EVENTS = [
  "validated",
  "looked_up",
  "consumer_accepted",
  "consumer_declined",
  "dispatch_ack_lost",
] as const;
export const COMMAND_RECEIPT_GUARDS = [
  "valid_identity_and_request",
  "existing_other_digest",
  "existing_match_disclosure_ok",
  "existing_disclosure_denied",
  "new_authz_denied",
] as const;

export type CommandReceiptTag = (typeof COMMAND_RECEIPT_STATES)[number];
export type CommandReceiptEventType = (typeof COMMAND_RECEIPT_EVENTS)[number];
export type CommandReceiptGuard = (typeof COMMAND_RECEIPT_GUARDS)[number];
export type CommandReceiptTransitionId =
  | "received.validated.checking"
  | "received.validated.rejected"
  | "checking.looked_up.conflict"
  | "checking.looked_up.replayed"
  | "checking.looked_up.rejected.when_existing_disclosure_denied"
  | "checking.looked_up.rejected.when_new_authz_denied"
  | "checking.looked_up.accepted"
  | "accepted.consumer_accepted.applied"
  | "accepted.consumer_declined.declined"
  | "accepted.dispatch_ack_lost.accepted";

export const COMMAND_RECEIPT_INITIAL = "received" satisfies CommandReceiptTag;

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
export function commandReceiptStep(
  tag: CommandReceiptTag,
  type: CommandReceiptEventType,
  guard: (g: CommandReceiptGuard) => boolean,
): { id: CommandReceiptTransitionId; to: CommandReceiptTag } | null {
  switch (tag) {
    case "received":
      if (type === "validated") {
        if (guard("valid_identity_and_request")) return { id: "received.validated.checking", to: "checking" };
        return { id: "received.validated.rejected", to: "rejected" };
      }
      return null;
    case "checking":
      if (type === "looked_up") {
        if (guard("existing_other_digest")) return { id: "checking.looked_up.conflict", to: "conflict" };
        if (guard("existing_match_disclosure_ok")) return { id: "checking.looked_up.replayed", to: "replayed" };
        if (guard("existing_disclosure_denied")) return { id: "checking.looked_up.rejected.when_existing_disclosure_denied", to: "rejected" };
        if (guard("new_authz_denied")) return { id: "checking.looked_up.rejected.when_new_authz_denied", to: "rejected" };
        return { id: "checking.looked_up.accepted", to: "accepted" };
      }
      return null;
    case "accepted":
      if (type === "consumer_accepted") {
        return { id: "accepted.consumer_accepted.applied", to: "applied" };
      }
      if (type === "consumer_declined") {
        return { id: "accepted.consumer_declined.declined", to: "declined" };
      }
      if (type === "dispatch_ack_lost") {
        return { id: "accepted.dispatch_ack_lost.accepted", to: "accepted" };
      }
      return null;
    default:
      return null;
  }
}
