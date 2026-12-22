// generated from machines/secret_remediation.machine.json by `sim gen`; do not edit

export const SECRET_REMEDIATION_STATES = [
  "clean",
  "quarantined",
  "contained",
  "rotated_verified",
  "tombstoned",
  "derived_rebuilt",
  "closed",
  "cleared_false_positive",
  "nothing_to_tombstone",
] as const;
export const SECRET_REMEDIATION_FINAL = [
  "closed",
] as const;
export const SECRET_REMEDIATION_EVENTS = [
  "detected",
  "contain",
  "rotation_verified",
  "tombstone_t3",
  "rebuild_done",
  "close",
  "owner_clear_t2",
  "rotation_human_step",
  "nothing_to_tombstone",
  "affected_entries_found",
] as const;
export const SECRET_REMEDIATION_GUARDS = [
  "nonempty_set_tombstoned",
  "all_entries_tombstoned",
  "empty_set_approved",
  "untombstoned_entries_found",
] as const;

export type SecretRemediationTag = (typeof SECRET_REMEDIATION_STATES)[number];
export type SecretRemediationEventType = (typeof SECRET_REMEDIATION_EVENTS)[number];
export type SecretRemediationGuard = (typeof SECRET_REMEDIATION_GUARDS)[number];
export type SecretRemediationTransitionId =
  | "clean.detected.quarantined"
  | "quarantined.contain.contained"
  | "contained.rotation_verified.rotated_verified"
  | "rotated_verified.tombstone_t3.tombstoned"
  | "tombstoned.rebuild_done.derived_rebuilt"
  | "derived_rebuilt.close.closed"
  | "quarantined.owner_clear_t2.cleared_false_positive"
  | "cleared_false_positive.detected.quarantined"
  | "contained.rotation_human_step.contained"
  | "rotated_verified.nothing_to_tombstone.nothing_to_tombstone"
  | "nothing_to_tombstone.rebuild_done.derived_rebuilt"
  | "nothing_to_tombstone.affected_entries_found.rotated_verified"
  | "tombstoned.affected_entries_found.rotated_verified"
  | "derived_rebuilt.affected_entries_found.rotated_verified";

export const SECRET_REMEDIATION_INITIAL = "clean" satisfies SecretRemediationTag;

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
export function secretRemediationStep(
  tag: SecretRemediationTag,
  type: SecretRemediationEventType,
  guard: (g: SecretRemediationGuard) => boolean,
): { id: SecretRemediationTransitionId; to: SecretRemediationTag } | null {
  switch (tag) {
    case "clean":
      if (type === "detected") {
        return { id: "clean.detected.quarantined", to: "quarantined" };
      }
      return null;
    case "quarantined":
      if (type === "contain") {
        return { id: "quarantined.contain.contained", to: "contained" };
      }
      if (type === "owner_clear_t2") {
        return { id: "quarantined.owner_clear_t2.cleared_false_positive", to: "cleared_false_positive" };
      }
      return null;
    case "contained":
      if (type === "rotation_verified") {
        return { id: "contained.rotation_verified.rotated_verified", to: "rotated_verified" };
      }
      if (type === "rotation_human_step") {
        return { id: "contained.rotation_human_step.contained", to: "contained" };
      }
      return null;
    case "rotated_verified":
      if (type === "tombstone_t3") {
        if (guard("nonempty_set_tombstoned")) return { id: "rotated_verified.tombstone_t3.tombstoned", to: "tombstoned" };
        return null;
      }
      if (type === "nothing_to_tombstone") {
        if (guard("empty_set_approved")) return { id: "rotated_verified.nothing_to_tombstone.nothing_to_tombstone", to: "nothing_to_tombstone" };
        return null;
      }
      return null;
    case "tombstoned":
      if (type === "rebuild_done") {
        if (guard("nonempty_set_tombstoned")) return { id: "tombstoned.rebuild_done.derived_rebuilt", to: "derived_rebuilt" };
        return null;
      }
      if (type === "affected_entries_found") {
        if (guard("untombstoned_entries_found")) return { id: "tombstoned.affected_entries_found.rotated_verified", to: "rotated_verified" };
        return null;
      }
      return null;
    case "derived_rebuilt":
      if (type === "close") {
        if (guard("all_entries_tombstoned")) return { id: "derived_rebuilt.close.closed", to: "closed" };
        return null;
      }
      if (type === "affected_entries_found") {
        if (guard("untombstoned_entries_found")) return { id: "derived_rebuilt.affected_entries_found.rotated_verified", to: "rotated_verified" };
        return null;
      }
      return null;
    case "cleared_false_positive":
      if (type === "detected") {
        return { id: "cleared_false_positive.detected.quarantined", to: "quarantined" };
      }
      return null;
    case "nothing_to_tombstone":
      if (type === "rebuild_done") {
        if (guard("all_entries_tombstoned")) return { id: "nothing_to_tombstone.rebuild_done.derived_rebuilt", to: "derived_rebuilt" };
        return null;
      }
      if (type === "affected_entries_found") {
        if (guard("untombstoned_entries_found")) return { id: "nothing_to_tombstone.affected_entries_found.rotated_verified", to: "rotated_verified" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
