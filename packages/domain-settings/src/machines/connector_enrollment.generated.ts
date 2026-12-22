// generated from machines/connector_enrollment.machine.json by `sim gen`; do not edit

export const CONNECTOR_ENROLLMENT_STATES = [
  "draft",
  "waiting",
  "writing",
  "write_uncertain",
  "checking",
  "verified",
  "selected",
  "retired",
] as const;
export const CONNECTOR_ENROLLMENT_FINAL = [
  "retired",
] as const;
export const CONNECTOR_ENROLLMENT_EVENTS = [
  "prepared",
  "upload_claimed",
  "put_confirmed",
  "put_uncertain",
  "read_back",
  "verification_requested",
  "checked",
  "published",
  "evidence_changed",
  "disabled",
  "cancelled",
] as const;
export const CONNECTOR_ENROLLMENT_GUARDS = [
  "ready_on_prepare",
  "unused_authorized_slot",
  "last_confirmed_with_installation",
  "claimed_purpose",
  "last_present_with_installation",
  "slot_present",
  "slot_unresolved",
  "uploads_complete",
  "current_success",
  "current_failure",
  "publish_ready",
  "stale_evidence",
] as const;

export type ConnectorEnrollmentTag = (typeof CONNECTOR_ENROLLMENT_STATES)[number];
export type ConnectorEnrollmentEventType = (typeof CONNECTOR_ENROLLMENT_EVENTS)[number];
export type ConnectorEnrollmentGuard = (typeof CONNECTOR_ENROLLMENT_GUARDS)[number];
export type ConnectorEnrollmentTransitionId =
  | "draft.prepared.checking"
  | "draft.prepared.waiting"
  | "waiting.upload_claimed.writing"
  | "writing.put_confirmed.checking"
  | "writing.put_confirmed.waiting"
  | "writing.put_uncertain.write_uncertain"
  | "write_uncertain.read_back.checking"
  | "write_uncertain.read_back.waiting"
  | "write_uncertain.read_back.retired"
  | "waiting.verification_requested.checking"
  | "checking.checked.verified"
  | "checking.checked.waiting"
  | "verified.published.selected"
  | "verified.published.checking"
  | "verified.evidence_changed.checking"
  | "selected.disabled.retired"
  | "draft.cancelled.retired"
  | "waiting.cancelled.retired"
  | "writing.cancelled.retired"
  | "write_uncertain.cancelled.retired"
  | "checking.cancelled.retired"
  | "verified.cancelled.retired";

export const CONNECTOR_ENROLLMENT_INITIAL = "draft" satisfies ConnectorEnrollmentTag;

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
export function connectorEnrollmentStep(
  tag: ConnectorEnrollmentTag,
  type: ConnectorEnrollmentEventType,
  guard: (g: ConnectorEnrollmentGuard) => boolean,
): { id: ConnectorEnrollmentTransitionId; to: ConnectorEnrollmentTag } | null {
  switch (tag) {
    case "draft":
      if (type === "prepared") {
        if (guard("ready_on_prepare")) return { id: "draft.prepared.checking", to: "checking" };
        return { id: "draft.prepared.waiting", to: "waiting" };
      }
      if (type === "cancelled") {
        return { id: "draft.cancelled.retired", to: "retired" };
      }
      return null;
    case "waiting":
      if (type === "upload_claimed") {
        if (guard("unused_authorized_slot")) return { id: "waiting.upload_claimed.writing", to: "writing" };
        return null;
      }
      if (type === "verification_requested") {
        if (guard("uploads_complete")) return { id: "waiting.verification_requested.checking", to: "checking" };
        return null;
      }
      if (type === "cancelled") {
        return { id: "waiting.cancelled.retired", to: "retired" };
      }
      return null;
    case "writing":
      if (type === "put_confirmed") {
        if (guard("last_confirmed_with_installation")) return { id: "writing.put_confirmed.checking", to: "checking" };
        if (guard("claimed_purpose")) return { id: "writing.put_confirmed.waiting", to: "waiting" };
        return null;
      }
      if (type === "put_uncertain") {
        return { id: "writing.put_uncertain.write_uncertain", to: "write_uncertain" };
      }
      if (type === "cancelled") {
        return { id: "writing.cancelled.retired", to: "retired" };
      }
      return null;
    case "write_uncertain":
      if (type === "read_back") {
        if (guard("last_present_with_installation")) return { id: "write_uncertain.read_back.checking", to: "checking" };
        if (guard("slot_present")) return { id: "write_uncertain.read_back.waiting", to: "waiting" };
        if (guard("slot_unresolved")) return { id: "write_uncertain.read_back.retired", to: "retired" };
        return null;
      }
      if (type === "cancelled") {
        return { id: "write_uncertain.cancelled.retired", to: "retired" };
      }
      return null;
    case "checking":
      if (type === "checked") {
        if (guard("current_success")) return { id: "checking.checked.verified", to: "verified" };
        if (guard("current_failure")) return { id: "checking.checked.waiting", to: "waiting" };
        return null;
      }
      if (type === "cancelled") {
        return { id: "checking.cancelled.retired", to: "retired" };
      }
      return null;
    case "verified":
      if (type === "published") {
        if (guard("publish_ready")) return { id: "verified.published.selected", to: "selected" };
        if (guard("stale_evidence")) return { id: "verified.published.checking", to: "checking" };
        return null;
      }
      if (type === "evidence_changed") {
        return { id: "verified.evidence_changed.checking", to: "checking" };
      }
      if (type === "cancelled") {
        return { id: "verified.cancelled.retired", to: "retired" };
      }
      return null;
    case "selected":
      if (type === "disabled") {
        return { id: "selected.disabled.retired", to: "retired" };
      }
      return null;
    default:
      return null;
  }
}
