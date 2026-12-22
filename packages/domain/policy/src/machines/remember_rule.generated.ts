// generated from machines/remember_rule.machine.json by `sim gen`; do not edit

export const REMEMBER_RULE_STATES = [
  "proposed",
  "active",
  "refused",
  "exhausted",
  "expired",
  "revoked",
] as const;
export const REMEMBER_RULE_FINAL = [
  "refused",
  "exhausted",
  "expired",
  "revoked",
] as const;
export const REMEMBER_RULE_EVENTS = [
  "owner_grants",
  "used",
  "ttl_elapsed",
  "session_ended",
  "owner_revokes",
  "policy_tightened",
] as const;
export const REMEMBER_RULE_GUARDS = [
  "within_bounds",
  "uses_remain",
  "session_scope",
] as const;

export type RememberRuleTag = (typeof REMEMBER_RULE_STATES)[number];
export type RememberRuleEventType = (typeof REMEMBER_RULE_EVENTS)[number];
export type RememberRuleGuard = (typeof REMEMBER_RULE_GUARDS)[number];
export type RememberRuleTransitionId =
  | "proposed.owner_grants.active"
  | "proposed.owner_grants.refused"
  | "active.used.active"
  | "active.used.exhausted"
  | "active.ttl_elapsed.expired"
  | "active.session_ended.expired"
  | "active.owner_revokes.revoked"
  | "active.policy_tightened.revoked";

export const REMEMBER_RULE_INITIAL = "proposed" satisfies RememberRuleTag;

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
export function rememberRuleStep(
  tag: RememberRuleTag,
  type: RememberRuleEventType,
  guard: (g: RememberRuleGuard) => boolean,
): { id: RememberRuleTransitionId; to: RememberRuleTag } | null {
  switch (tag) {
    case "proposed":
      if (type === "owner_grants") {
        if (guard("within_bounds")) return { id: "proposed.owner_grants.active", to: "active" };
        return { id: "proposed.owner_grants.refused", to: "refused" };
      }
      return null;
    case "active":
      if (type === "used") {
        if (guard("uses_remain")) return { id: "active.used.active", to: "active" };
        return { id: "active.used.exhausted", to: "exhausted" };
      }
      if (type === "ttl_elapsed") {
        return { id: "active.ttl_elapsed.expired", to: "expired" };
      }
      if (type === "session_ended") {
        if (guard("session_scope")) return { id: "active.session_ended.expired", to: "expired" };
        return null;
      }
      if (type === "owner_revokes") {
        return { id: "active.owner_revokes.revoked", to: "revoked" };
      }
      if (type === "policy_tightened") {
        return { id: "active.policy_tightened.revoked", to: "revoked" };
      }
      return null;
    default:
      return null;
  }
}
