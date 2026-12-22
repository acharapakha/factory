// generated from machines/follow_up.machine.json by `sim gen`; do not edit

export const FOLLOW_UP_STATES = [
  "proposed",
  "authorized",
  "declined",
  "started",
  "refused",
] as const;
export const FOLLOW_UP_FINAL = [
  "started",
  "declined",
  "refused",
] as const;
export const FOLLOW_UP_EVENTS = [
  "owner_accepts",
  "owner_declines",
  "spawned",
  "spawn_refused",
] as const;
export const FOLLOW_UP_GUARDS = [] as const;

export type FollowUpTag = (typeof FOLLOW_UP_STATES)[number];
export type FollowUpEventType = (typeof FOLLOW_UP_EVENTS)[number];
export type FollowUpGuard = (typeof FOLLOW_UP_GUARDS)[number];
export type FollowUpTransitionId =
  | "proposed.owner_accepts.authorized"
  | "proposed.owner_declines.declined"
  | "authorized.spawned.started"
  | "authorized.spawn_refused.refused";

export const FOLLOW_UP_INITIAL = "proposed" satisfies FollowUpTag;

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
export function followUpStep(
  tag: FollowUpTag,
  type: FollowUpEventType,
  _guard: (g: FollowUpGuard) => boolean,
): { id: FollowUpTransitionId; to: FollowUpTag } | null {
  switch (tag) {
    case "proposed":
      if (type === "owner_accepts") {
        return { id: "proposed.owner_accepts.authorized", to: "authorized" };
      }
      if (type === "owner_declines") {
        return { id: "proposed.owner_declines.declined", to: "declined" };
      }
      return null;
    case "authorized":
      if (type === "spawned") {
        return { id: "authorized.spawned.started", to: "started" };
      }
      if (type === "spawn_refused") {
        return { id: "authorized.spawn_refused.refused", to: "refused" };
      }
      return null;
    default:
      return null;
  }
}
