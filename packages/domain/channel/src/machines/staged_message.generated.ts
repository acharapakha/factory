// generated from machines/staged_message.machine.json by `sim gen`; do not edit

export const STAGED_MESSAGE_STATES = [
  "allocated",
  "staged",
  "posted",
  "abandoned",
] as const;
export const STAGED_MESSAGE_FINAL = [
  "posted",
  "abandoned",
] as const;
export const STAGED_MESSAGE_EVENTS = [
  "staged_insert",
  "adopt",
  "commit_promote",
  "fresh_rehydration",
  "regenerated_turn",
  "failover_new_run",
  "stop_or_cancel",
] as const;
export const STAGED_MESSAGE_GUARDS = [] as const;

export type StagedMessageTag = (typeof STAGED_MESSAGE_STATES)[number];
export type StagedMessageEventType = (typeof STAGED_MESSAGE_EVENTS)[number];
export type StagedMessageGuard = (typeof STAGED_MESSAGE_GUARDS)[number];
export type StagedMessageTransitionId =
  | "allocated.staged_insert.staged"
  | "staged.adopt.staged"
  | "staged.commit_promote.posted"
  | "staged.fresh_rehydration.abandoned"
  | "staged.regenerated_turn.abandoned"
  | "staged.failover_new_run.abandoned"
  | "staged.stop_or_cancel.abandoned";

export const STAGED_MESSAGE_INITIAL = "allocated" satisfies StagedMessageTag;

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
export function stagedMessageStep(
  tag: StagedMessageTag,
  type: StagedMessageEventType,
  _guard: (g: StagedMessageGuard) => boolean,
): { id: StagedMessageTransitionId; to: StagedMessageTag } | null {
  switch (tag) {
    case "allocated":
      if (type === "staged_insert") {
        return { id: "allocated.staged_insert.staged", to: "staged" };
      }
      return null;
    case "staged":
      if (type === "adopt") {
        return { id: "staged.adopt.staged", to: "staged" };
      }
      if (type === "commit_promote") {
        return { id: "staged.commit_promote.posted", to: "posted" };
      }
      if (type === "fresh_rehydration") {
        return { id: "staged.fresh_rehydration.abandoned", to: "abandoned" };
      }
      if (type === "regenerated_turn") {
        return { id: "staged.regenerated_turn.abandoned", to: "abandoned" };
      }
      if (type === "failover_new_run") {
        return { id: "staged.failover_new_run.abandoned", to: "abandoned" };
      }
      if (type === "stop_or_cancel") {
        return { id: "staged.stop_or_cancel.abandoned", to: "abandoned" };
      }
      return null;
    default:
      return null;
  }
}
