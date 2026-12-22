// generated from machines/settings_revision.machine.json by `sim gen`; do not edit

export const SETTINGS_REVISION_STATES = [
  "draft_patch",
  "rejected",
  "awaiting_step_up",
  "validating_concurrency",
  "committed",
] as const;
export const SETTINGS_REVISION_FINAL = [
  "committed",
  "rejected",
] as const;
export const SETTINGS_REVISION_EVENTS = [
  "draft_checked",
  "step_up_result",
  "concurrency_checked",
] as const;
export const SETTINGS_REVISION_GUARDS = [
  "agent_or_invalid_or_floor",
  "any_key_widen_gated",
  "step_up_and_grant_verified",
  "revision_mismatch_or_empty_binding",
] as const;

export type SettingsRevisionTag = (typeof SETTINGS_REVISION_STATES)[number];
export type SettingsRevisionEventType = (typeof SETTINGS_REVISION_EVENTS)[number];
export type SettingsRevisionGuard = (typeof SETTINGS_REVISION_GUARDS)[number];
export type SettingsRevisionTransitionId =
  | "draft_patch.draft_checked.rejected"
  | "draft_patch.draft_checked.awaiting_step_up"
  | "draft_patch.draft_checked.validating_concurrency"
  | "awaiting_step_up.step_up_result.validating_concurrency"
  | "awaiting_step_up.step_up_result.rejected"
  | "validating_concurrency.concurrency_checked.rejected"
  | "validating_concurrency.concurrency_checked.committed";

export const SETTINGS_REVISION_INITIAL = "draft_patch" satisfies SettingsRevisionTag;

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
export function settingsRevisionStep(
  tag: SettingsRevisionTag,
  type: SettingsRevisionEventType,
  guard: (g: SettingsRevisionGuard) => boolean,
): { id: SettingsRevisionTransitionId; to: SettingsRevisionTag } | null {
  switch (tag) {
    case "draft_patch":
      if (type === "draft_checked") {
        if (guard("agent_or_invalid_or_floor")) return { id: "draft_patch.draft_checked.rejected", to: "rejected" };
        if (guard("any_key_widen_gated")) return { id: "draft_patch.draft_checked.awaiting_step_up", to: "awaiting_step_up" };
        return { id: "draft_patch.draft_checked.validating_concurrency", to: "validating_concurrency" };
      }
      return null;
    case "awaiting_step_up":
      if (type === "step_up_result") {
        if (guard("step_up_and_grant_verified")) return { id: "awaiting_step_up.step_up_result.validating_concurrency", to: "validating_concurrency" };
        return { id: "awaiting_step_up.step_up_result.rejected", to: "rejected" };
      }
      return null;
    case "validating_concurrency":
      if (type === "concurrency_checked") {
        if (guard("revision_mismatch_or_empty_binding")) return { id: "validating_concurrency.concurrency_checked.rejected", to: "rejected" };
        return { id: "validating_concurrency.concurrency_checked.committed", to: "committed" };
      }
      return null;
    default:
      return null;
  }
}
