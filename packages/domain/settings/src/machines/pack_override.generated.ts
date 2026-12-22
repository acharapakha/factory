// generated from machines/pack_override.machine.json by `sim gen`; do not edit

export const PACK_OVERRIDE_STATES = [
  "valid",
  "revalidating",
  "invalid_override",
] as const;
export const PACK_OVERRIDE_FINAL = [] as const;
export const PACK_OVERRIDE_EVENTS = [
  "promotion_candidate_ready",
  "overrides_checked",
  "owner_valid_patch",
  "settings_edited",
  "candidate_cancelled",
] as const;
export const PACK_OVERRIDE_GUARDS = [
  "all_valid",
  "current_conflicts",
  "revision_changed",
  "updated_conflicts",
  "checked_repair",
  "pending_promotion",
] as const;

export type PackOverrideTag = (typeof PACK_OVERRIDE_STATES)[number];
export type PackOverrideEventType = (typeof PACK_OVERRIDE_EVENTS)[number];
export type PackOverrideGuard = (typeof PACK_OVERRIDE_GUARDS)[number];
export type PackOverrideTransitionId =
  | "valid.promotion_candidate_ready.revalidating"
  | "revalidating.promotion_candidate_ready.revalidating"
  | "invalid_override.promotion_candidate_ready.revalidating"
  | "revalidating.overrides_checked.valid"
  | "revalidating.overrides_checked.invalid_override"
  | "revalidating.settings_edited.revalidating"
  | "valid.settings_edited.revalidating"
  | "invalid_override.settings_edited.invalid_override"
  | "invalid_override.owner_valid_patch.valid"
  | "valid.candidate_cancelled.valid"
  | "revalidating.candidate_cancelled.valid"
  | "invalid_override.candidate_cancelled.valid";

export const PACK_OVERRIDE_INITIAL = "valid" satisfies PackOverrideTag;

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
export function packOverrideStep(
  tag: PackOverrideTag,
  type: PackOverrideEventType,
  guard: (g: PackOverrideGuard) => boolean,
): { id: PackOverrideTransitionId; to: PackOverrideTag } | null {
  switch (tag) {
    case "valid":
      if (type === "promotion_candidate_ready") {
        return { id: "valid.promotion_candidate_ready.revalidating", to: "revalidating" };
      }
      if (type === "settings_edited") {
        if (guard("revision_changed")) return { id: "valid.settings_edited.revalidating", to: "revalidating" };
        return null;
      }
      if (type === "candidate_cancelled") {
        if (guard("pending_promotion")) return { id: "valid.candidate_cancelled.valid", to: "valid" };
        return null;
      }
      return null;
    case "revalidating":
      if (type === "promotion_candidate_ready") {
        return { id: "revalidating.promotion_candidate_ready.revalidating", to: "revalidating" };
      }
      if (type === "overrides_checked") {
        if (guard("all_valid")) return { id: "revalidating.overrides_checked.valid", to: "valid" };
        if (guard("current_conflicts")) return { id: "revalidating.overrides_checked.invalid_override", to: "invalid_override" };
        return null;
      }
      if (type === "settings_edited") {
        if (guard("revision_changed")) return { id: "revalidating.settings_edited.revalidating", to: "revalidating" };
        return null;
      }
      if (type === "candidate_cancelled") {
        if (guard("pending_promotion")) return { id: "revalidating.candidate_cancelled.valid", to: "valid" };
        return null;
      }
      return null;
    case "invalid_override":
      if (type === "promotion_candidate_ready") {
        return { id: "invalid_override.promotion_candidate_ready.revalidating", to: "revalidating" };
      }
      if (type === "settings_edited") {
        if (guard("updated_conflicts")) return { id: "invalid_override.settings_edited.invalid_override", to: "invalid_override" };
        return null;
      }
      if (type === "owner_valid_patch") {
        if (guard("checked_repair")) return { id: "invalid_override.owner_valid_patch.valid", to: "valid" };
        return null;
      }
      if (type === "candidate_cancelled") {
        if (guard("pending_promotion")) return { id: "invalid_override.candidate_cancelled.valid", to: "valid" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
