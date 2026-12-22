// generated from machines/settings_apply.machine.json by `sim gen`; do not edit

export const SETTINGS_APPLY_STATES = [
  "pending",
  "applied_live",
  "queued",
  "activated",
  "superseded",
] as const;
export const SETTINGS_APPLY_FINAL = [
  "applied_live",
  "activated",
  "superseded",
] as const;
export const SETTINGS_APPLY_EVENTS = [
  "apply_classified",
  "apply_point_reached",
  "newer_revision_committed",
] as const;
export const SETTINGS_APPLY_GUARDS = [
  "immediate_or_tighten",
] as const;

export type SettingsApplyTag = (typeof SETTINGS_APPLY_STATES)[number];
export type SettingsApplyEventType = (typeof SETTINGS_APPLY_EVENTS)[number];
export type SettingsApplyGuard = (typeof SETTINGS_APPLY_GUARDS)[number];
export type SettingsApplyTransitionId =
  | "pending.apply_classified.applied_live"
  | "pending.apply_classified.queued"
  | "queued.apply_point_reached.activated"
  | "queued.newer_revision_committed.superseded";

export const SETTINGS_APPLY_INITIAL = "pending" satisfies SettingsApplyTag;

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
export function settingsApplyStep(
  tag: SettingsApplyTag,
  type: SettingsApplyEventType,
  guard: (g: SettingsApplyGuard) => boolean,
): { id: SettingsApplyTransitionId; to: SettingsApplyTag } | null {
  switch (tag) {
    case "pending":
      if (type === "apply_classified") {
        if (guard("immediate_or_tighten")) return { id: "pending.apply_classified.applied_live", to: "applied_live" };
        return { id: "pending.apply_classified.queued", to: "queued" };
      }
      return null;
    case "queued":
      if (type === "apply_point_reached") {
        return { id: "queued.apply_point_reached.activated", to: "activated" };
      }
      if (type === "newer_revision_committed") {
        return { id: "queued.newer_revision_committed.superseded", to: "superseded" };
      }
      return null;
    default:
      return null;
  }
}
