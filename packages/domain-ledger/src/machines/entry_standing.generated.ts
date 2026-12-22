// generated from machines/entry_standing.machine.json by `sim gen`; do not edit

export const ENTRY_STANDING_STATES = [
  "unrecorded",
  "unverified",
  "reported",
  "verified",
  "user_confirmed",
  "pending",
  "accepted",
  "rejected",
  "refuted",
  "superseded",
] as const;
export const ENTRY_STANDING_FINAL = [
  "accepted",
  "rejected",
  "refuted",
  "superseded",
] as const;
export const ENTRY_STANDING_EVENTS = [
  "record_unverified",
  "record_reported",
  "record_verified",
  "record_owner",
  "record_suggestion",
  "evidence_added",
  "check_passed",
  "check_failed",
  "owner_confirms",
  "owner_rejects",
  "replaced",
  "owner_replaces",
  "disputed",
] as const;
export const ENTRY_STANDING_GUARDS = [] as const;

export type EntryStandingTag = (typeof ENTRY_STANDING_STATES)[number];
export type EntryStandingEventType = (typeof ENTRY_STANDING_EVENTS)[number];
export type EntryStandingGuard = (typeof ENTRY_STANDING_GUARDS)[number];
export type EntryStandingTransitionId =
  | "unrecorded.record_unverified.unverified"
  | "unrecorded.record_reported.reported"
  | "unrecorded.record_verified.verified"
  | "unrecorded.record_owner.user_confirmed"
  | "unrecorded.record_suggestion.pending"
  | "unverified.evidence_added.reported"
  | "unverified.check_passed.verified"
  | "unverified.check_failed.refuted"
  | "unverified.owner_confirms.user_confirmed"
  | "unverified.owner_rejects.refuted"
  | "unverified.replaced.superseded"
  | "unverified.owner_replaces.superseded"
  | "unverified.disputed.unverified"
  | "reported.check_passed.verified"
  | "reported.check_failed.refuted"
  | "reported.owner_confirms.user_confirmed"
  | "reported.owner_rejects.refuted"
  | "reported.replaced.superseded"
  | "reported.owner_replaces.superseded"
  | "reported.disputed.reported"
  | "verified.check_failed.refuted"
  | "verified.owner_confirms.user_confirmed"
  | "verified.owner_rejects.refuted"
  | "verified.replaced.superseded"
  | "verified.owner_replaces.superseded"
  | "verified.disputed.verified"
  | "user_confirmed.owner_rejects.refuted"
  | "user_confirmed.owner_replaces.superseded"
  | "user_confirmed.disputed.user_confirmed"
  | "pending.owner_confirms.accepted"
  | "pending.owner_rejects.rejected"
  | "pending.replaced.superseded"
  | "pending.owner_replaces.superseded"
  | "pending.disputed.pending";

export const ENTRY_STANDING_INITIAL = "unrecorded" satisfies EntryStandingTag;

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
export function entryStandingStep(
  tag: EntryStandingTag,
  type: EntryStandingEventType,
  _guard: (g: EntryStandingGuard) => boolean,
): { id: EntryStandingTransitionId; to: EntryStandingTag } | null {
  switch (tag) {
    case "unrecorded":
      if (type === "record_unverified") {
        return { id: "unrecorded.record_unverified.unverified", to: "unverified" };
      }
      if (type === "record_reported") {
        return { id: "unrecorded.record_reported.reported", to: "reported" };
      }
      if (type === "record_verified") {
        return { id: "unrecorded.record_verified.verified", to: "verified" };
      }
      if (type === "record_owner") {
        return { id: "unrecorded.record_owner.user_confirmed", to: "user_confirmed" };
      }
      if (type === "record_suggestion") {
        return { id: "unrecorded.record_suggestion.pending", to: "pending" };
      }
      return null;
    case "unverified":
      if (type === "evidence_added") {
        return { id: "unverified.evidence_added.reported", to: "reported" };
      }
      if (type === "check_passed") {
        return { id: "unverified.check_passed.verified", to: "verified" };
      }
      if (type === "check_failed") {
        return { id: "unverified.check_failed.refuted", to: "refuted" };
      }
      if (type === "owner_confirms") {
        return { id: "unverified.owner_confirms.user_confirmed", to: "user_confirmed" };
      }
      if (type === "owner_rejects") {
        return { id: "unverified.owner_rejects.refuted", to: "refuted" };
      }
      if (type === "replaced") {
        return { id: "unverified.replaced.superseded", to: "superseded" };
      }
      if (type === "owner_replaces") {
        return { id: "unverified.owner_replaces.superseded", to: "superseded" };
      }
      if (type === "disputed") {
        return { id: "unverified.disputed.unverified", to: "unverified" };
      }
      return null;
    case "reported":
      if (type === "check_passed") {
        return { id: "reported.check_passed.verified", to: "verified" };
      }
      if (type === "check_failed") {
        return { id: "reported.check_failed.refuted", to: "refuted" };
      }
      if (type === "owner_confirms") {
        return { id: "reported.owner_confirms.user_confirmed", to: "user_confirmed" };
      }
      if (type === "owner_rejects") {
        return { id: "reported.owner_rejects.refuted", to: "refuted" };
      }
      if (type === "replaced") {
        return { id: "reported.replaced.superseded", to: "superseded" };
      }
      if (type === "owner_replaces") {
        return { id: "reported.owner_replaces.superseded", to: "superseded" };
      }
      if (type === "disputed") {
        return { id: "reported.disputed.reported", to: "reported" };
      }
      return null;
    case "verified":
      if (type === "check_failed") {
        return { id: "verified.check_failed.refuted", to: "refuted" };
      }
      if (type === "owner_confirms") {
        return { id: "verified.owner_confirms.user_confirmed", to: "user_confirmed" };
      }
      if (type === "owner_rejects") {
        return { id: "verified.owner_rejects.refuted", to: "refuted" };
      }
      if (type === "replaced") {
        return { id: "verified.replaced.superseded", to: "superseded" };
      }
      if (type === "owner_replaces") {
        return { id: "verified.owner_replaces.superseded", to: "superseded" };
      }
      if (type === "disputed") {
        return { id: "verified.disputed.verified", to: "verified" };
      }
      return null;
    case "user_confirmed":
      if (type === "owner_rejects") {
        return { id: "user_confirmed.owner_rejects.refuted", to: "refuted" };
      }
      if (type === "owner_replaces") {
        return { id: "user_confirmed.owner_replaces.superseded", to: "superseded" };
      }
      if (type === "disputed") {
        return { id: "user_confirmed.disputed.user_confirmed", to: "user_confirmed" };
      }
      return null;
    case "pending":
      if (type === "owner_confirms") {
        return { id: "pending.owner_confirms.accepted", to: "accepted" };
      }
      if (type === "owner_rejects") {
        return { id: "pending.owner_rejects.rejected", to: "rejected" };
      }
      if (type === "replaced") {
        return { id: "pending.replaced.superseded", to: "superseded" };
      }
      if (type === "owner_replaces") {
        return { id: "pending.owner_replaces.superseded", to: "superseded" };
      }
      if (type === "disputed") {
        return { id: "pending.disputed.pending", to: "pending" };
      }
      return null;
    default:
      return null;
  }
}
