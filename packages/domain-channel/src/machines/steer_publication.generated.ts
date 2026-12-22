// generated from machines/steer_publication.machine.json by `sim gen`; do not edit

export const STEER_PUBLICATION_STATES = [
  "drafted",
  "confirmed",
  "abandoned",
  "posted",
  "held_stale",
] as const;
export const STEER_PUBLICATION_FINAL = [
  "posted",
  "abandoned",
] as const;
export const STEER_PUBLICATION_EVENTS = [
  "owner_confirm",
  "owner_discard",
  "post",
  "stale_relay_detected",
] as const;
export const STEER_PUBLICATION_GUARDS = [] as const;

export type SteerPublicationTag = (typeof STEER_PUBLICATION_STATES)[number];
export type SteerPublicationEventType = (typeof STEER_PUBLICATION_EVENTS)[number];
export type SteerPublicationGuard = (typeof STEER_PUBLICATION_GUARDS)[number];
export type SteerPublicationTransitionId =
  | "drafted.owner_confirm.confirmed"
  | "drafted.owner_discard.abandoned"
  | "confirmed.post.posted"
  | "drafted.stale_relay_detected.held_stale"
  | "held_stale.owner_confirm.confirmed"
  | "held_stale.owner_discard.abandoned";

export const STEER_PUBLICATION_INITIAL = "drafted" satisfies SteerPublicationTag;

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
export function steerPublicationStep(
  tag: SteerPublicationTag,
  type: SteerPublicationEventType,
  _guard: (g: SteerPublicationGuard) => boolean,
): { id: SteerPublicationTransitionId; to: SteerPublicationTag } | null {
  switch (tag) {
    case "drafted":
      if (type === "owner_confirm") {
        return { id: "drafted.owner_confirm.confirmed", to: "confirmed" };
      }
      if (type === "owner_discard") {
        return { id: "drafted.owner_discard.abandoned", to: "abandoned" };
      }
      if (type === "stale_relay_detected") {
        return { id: "drafted.stale_relay_detected.held_stale", to: "held_stale" };
      }
      return null;
    case "confirmed":
      if (type === "post") {
        return { id: "confirmed.post.posted", to: "posted" };
      }
      return null;
    case "held_stale":
      if (type === "owner_confirm") {
        return { id: "held_stale.owner_confirm.confirmed", to: "confirmed" };
      }
      if (type === "owner_discard") {
        return { id: "held_stale.owner_discard.abandoned", to: "abandoned" };
      }
      return null;
    default:
      return null;
  }
}
