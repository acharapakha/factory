// generated from machines/provider_health.machine.json by `sim gen`; do not edit

export const PROVIDER_HEALTH_STATES = [
  "unregistered",
  "unverified",
  "healthy",
  "disabled",
  "degraded_incompatible",
  "degraded_behaviour",
  "rate_limited",
  "down",
  "recovering",
] as const;
export const PROVIDER_HEALTH_FINAL = [] as const;
export const PROVIDER_HEALTH_EVENTS = [
  "adapter_registered",
  "self_test_and_probe_passed",
  "cred_probe_failed",
  "self_test_failed",
  "cli_changed_self_test_failed",
  "drift_correlated",
  "limit_burst",
  "circuit_open",
  "image_promoted_probe_failed",
  "window_reset",
  "sustained_errors",
  "probe_succeeded",
  "ramp_passed",
  "probe_failed",
  "adapter_or_pin_promoted_self_test_passed",
  "fix_or_pin_promoted_evals_passed",
  "cred_probe_passed",
  "owner_exception_enabled",
  "owner_exception_revoked",
] as const;
export const PROVIDER_HEALTH_GUARDS = [
  "new_tuple",
  "probe_ineligible",
  "behaviour_outstanding",
  "outage_down",
  "outage_recovering",
  "window_outstanding",
  "self_test_unverified",
  "relying_on_exception",
  "probe_unprobed",
  "self_test_outstanding_new_tuple",
  "self_test_outstanding",
  "behaviour_outstanding_new_tuple_self_test_failed",
  "behaviour_outstanding_new_tuple",
  "self_test_failed_outstanding",
] as const;

export type ProviderHealthTag = (typeof PROVIDER_HEALTH_STATES)[number];
export type ProviderHealthEventType = (typeof PROVIDER_HEALTH_EVENTS)[number];
export type ProviderHealthGuard = (typeof PROVIDER_HEALTH_GUARDS)[number];
export type ProviderHealthTransitionId =
  | "unregistered.adapter_registered.unverified"
  | "unverified.adapter_registered.unverified"
  | "unverified.self_test_and_probe_passed.disabled"
  | "unverified.self_test_and_probe_passed.degraded_behaviour"
  | "unverified.self_test_and_probe_passed.down"
  | "unverified.self_test_and_probe_passed.recovering"
  | "unverified.self_test_and_probe_passed.rate_limited"
  | "unverified.self_test_and_probe_passed.healthy"
  | "unverified.self_test_failed.degraded_incompatible"
  | "unverified.cred_probe_failed.disabled"
  | "unverified.image_promoted_probe_failed.disabled"
  | "unverified.cred_probe_passed.disabled"
  | "unverified.cred_probe_passed.unverified"
  | "unverified.cred_probe_passed.degraded_behaviour"
  | "unverified.cred_probe_passed.down"
  | "unverified.cred_probe_passed.recovering"
  | "unverified.cred_probe_passed.rate_limited"
  | "unverified.cred_probe_passed.healthy"
  | "unverified.window_reset.unverified"
  | "unverified.owner_exception_enabled.unverified"
  | "unverified.owner_exception_revoked.disabled"
  | "unverified.owner_exception_revoked.unverified"
  | "healthy.adapter_registered.unverified"
  | "healthy.cli_changed_self_test_failed.degraded_incompatible"
  | "healthy.drift_correlated.degraded_behaviour"
  | "healthy.limit_burst.rate_limited"
  | "healthy.circuit_open.down"
  | "healthy.cred_probe_failed.disabled"
  | "healthy.image_promoted_probe_failed.disabled"
  | "healthy.cred_probe_passed.disabled"
  | "healthy.cred_probe_passed.healthy"
  | "healthy.owner_exception_enabled.healthy"
  | "healthy.owner_exception_revoked.disabled"
  | "healthy.owner_exception_revoked.healthy"
  | "rate_limited.adapter_registered.unverified"
  | "rate_limited.window_reset.healthy"
  | "rate_limited.sustained_errors.down"
  | "rate_limited.cred_probe_failed.disabled"
  | "rate_limited.image_promoted_probe_failed.disabled"
  | "rate_limited.cred_probe_passed.disabled"
  | "rate_limited.cred_probe_passed.rate_limited"
  | "rate_limited.owner_exception_enabled.rate_limited"
  | "rate_limited.owner_exception_revoked.disabled"
  | "rate_limited.owner_exception_revoked.rate_limited"
  | "down.adapter_registered.unverified"
  | "down.probe_succeeded.recovering"
  | "down.window_reset.down"
  | "down.cred_probe_failed.disabled"
  | "down.image_promoted_probe_failed.disabled"
  | "down.cred_probe_passed.disabled"
  | "down.cred_probe_passed.down"
  | "down.owner_exception_enabled.down"
  | "down.owner_exception_revoked.disabled"
  | "down.owner_exception_revoked.down"
  | "recovering.adapter_registered.unverified"
  | "recovering.ramp_passed.rate_limited"
  | "recovering.ramp_passed.healthy"
  | "recovering.probe_failed.down"
  | "recovering.window_reset.recovering"
  | "recovering.cred_probe_failed.disabled"
  | "recovering.image_promoted_probe_failed.disabled"
  | "recovering.cred_probe_passed.disabled"
  | "recovering.cred_probe_passed.recovering"
  | "recovering.owner_exception_enabled.recovering"
  | "recovering.owner_exception_revoked.disabled"
  | "recovering.owner_exception_revoked.recovering"
  | "degraded_incompatible.adapter_registered.unverified"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.unverified"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.degraded_behaviour"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.down"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.recovering"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.rate_limited"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.healthy"
  | "degraded_incompatible.window_reset.degraded_incompatible"
  | "degraded_incompatible.cred_probe_failed.disabled"
  | "degraded_incompatible.image_promoted_probe_failed.disabled"
  | "degraded_incompatible.cred_probe_passed.disabled"
  | "degraded_incompatible.cred_probe_passed.degraded_incompatible"
  | "degraded_incompatible.owner_exception_enabled.degraded_incompatible"
  | "degraded_incompatible.owner_exception_revoked.disabled"
  | "degraded_incompatible.owner_exception_revoked.degraded_incompatible"
  | "degraded_behaviour.adapter_registered.unverified"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.unverified"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.down"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.recovering"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.rate_limited"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy"
  | "degraded_behaviour.window_reset.degraded_behaviour"
  | "degraded_behaviour.cred_probe_failed.disabled"
  | "degraded_behaviour.image_promoted_probe_failed.disabled"
  | "degraded_behaviour.cred_probe_passed.disabled"
  | "degraded_behaviour.cred_probe_passed.degraded_behaviour"
  | "degraded_behaviour.owner_exception_enabled.degraded_behaviour"
  | "degraded_behaviour.owner_exception_revoked.disabled"
  | "degraded_behaviour.owner_exception_revoked.degraded_behaviour"
  | "disabled.adapter_registered.unverified"
  | "disabled.cred_probe_failed.disabled"
  | "disabled.image_promoted_probe_failed.disabled"
  | "disabled.owner_exception_revoked.disabled"
  | "disabled.self_test_failed.disabled"
  | "disabled.adapter_or_pin_promoted_self_test_passed.unverified"
  | "disabled.adapter_or_pin_promoted_self_test_passed.disabled"
  | "disabled.fix_or_pin_promoted_evals_passed.degraded_incompatible"
  | "disabled.fix_or_pin_promoted_evals_passed.unverified"
  | "disabled.fix_or_pin_promoted_evals_passed.disabled"
  | "disabled.window_reset.disabled"
  | "disabled.sustained_errors.disabled"
  | "disabled.probe_succeeded.disabled"
  | "disabled.ramp_passed.disabled"
  | "disabled.probe_failed.disabled"
  | "disabled.cred_probe_passed.disabled"
  | "disabled.cred_probe_passed.degraded_incompatible"
  | "disabled.cred_probe_passed.unverified"
  | "disabled.cred_probe_passed.degraded_behaviour"
  | "disabled.cred_probe_passed.down"
  | "disabled.cred_probe_passed.recovering"
  | "disabled.cred_probe_passed.rate_limited"
  | "disabled.cred_probe_passed.healthy"
  | "disabled.owner_exception_enabled.disabled"
  | "disabled.owner_exception_enabled.degraded_incompatible"
  | "disabled.owner_exception_enabled.unverified"
  | "disabled.owner_exception_enabled.degraded_behaviour"
  | "disabled.owner_exception_enabled.down"
  | "disabled.owner_exception_enabled.recovering"
  | "disabled.owner_exception_enabled.rate_limited"
  | "disabled.owner_exception_enabled.healthy";

export const PROVIDER_HEALTH_INITIAL = "unregistered" satisfies ProviderHealthTag;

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
export function providerHealthStep(
  tag: ProviderHealthTag,
  type: ProviderHealthEventType,
  guard: (g: ProviderHealthGuard) => boolean,
): { id: ProviderHealthTransitionId; to: ProviderHealthTag } | null {
  switch (tag) {
    case "unregistered":
      if (type === "adapter_registered") {
        return { id: "unregistered.adapter_registered.unverified", to: "unverified" };
      }
      return null;
    case "unverified":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "unverified.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "self_test_and_probe_passed") {
        if (guard("probe_ineligible")) return { id: "unverified.self_test_and_probe_passed.disabled", to: "disabled" };
        if (guard("behaviour_outstanding")) return { id: "unverified.self_test_and_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("outage_down")) return { id: "unverified.self_test_and_probe_passed.down", to: "down" };
        if (guard("outage_recovering")) return { id: "unverified.self_test_and_probe_passed.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "unverified.self_test_and_probe_passed.rate_limited", to: "rate_limited" };
        return { id: "unverified.self_test_and_probe_passed.healthy", to: "healthy" };
      }
      if (type === "self_test_failed") {
        return { id: "unverified.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "unverified.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "unverified.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "unverified.cred_probe_passed.disabled", to: "disabled" };
        if (guard("self_test_unverified")) return { id: "unverified.cred_probe_passed.unverified", to: "unverified" };
        if (guard("behaviour_outstanding")) return { id: "unverified.cred_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("outage_down")) return { id: "unverified.cred_probe_passed.down", to: "down" };
        if (guard("outage_recovering")) return { id: "unverified.cred_probe_passed.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "unverified.cred_probe_passed.rate_limited", to: "rate_limited" };
        return { id: "unverified.cred_probe_passed.healthy", to: "healthy" };
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "unverified.window_reset.unverified", to: "unverified" };
        return null;
      }
      if (type === "owner_exception_enabled") {
        return { id: "unverified.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "unverified.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "unverified.owner_exception_revoked.unverified", to: "unverified" };
      }
      return null;
    case "healthy":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "healthy.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "healthy.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "drift_correlated") {
        return { id: "healthy.drift_correlated.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "limit_burst") {
        return { id: "healthy.limit_burst.rate_limited", to: "rate_limited" };
      }
      if (type === "circuit_open") {
        return { id: "healthy.circuit_open.down", to: "down" };
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "healthy.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "healthy.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "healthy.cred_probe_passed.disabled", to: "disabled" };
        return { id: "healthy.cred_probe_passed.healthy", to: "healthy" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "healthy.owner_exception_enabled.healthy", to: "healthy" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "healthy.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "healthy.owner_exception_revoked.healthy", to: "healthy" };
      }
      return null;
    case "rate_limited":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "rate_limited.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "window_reset") {
        return { id: "rate_limited.window_reset.healthy", to: "healthy" };
      }
      if (type === "sustained_errors") {
        return { id: "rate_limited.sustained_errors.down", to: "down" };
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "rate_limited.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "rate_limited.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "rate_limited.cred_probe_passed.disabled", to: "disabled" };
        return { id: "rate_limited.cred_probe_passed.rate_limited", to: "rate_limited" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "rate_limited.owner_exception_enabled.rate_limited", to: "rate_limited" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "rate_limited.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "rate_limited.owner_exception_revoked.rate_limited", to: "rate_limited" };
      }
      return null;
    case "down":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "down.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "probe_succeeded") {
        return { id: "down.probe_succeeded.recovering", to: "recovering" };
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "down.window_reset.down", to: "down" };
        return null;
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "down.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "down.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "down.cred_probe_passed.disabled", to: "disabled" };
        return { id: "down.cred_probe_passed.down", to: "down" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "down.owner_exception_enabled.down", to: "down" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "down.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "down.owner_exception_revoked.down", to: "down" };
      }
      return null;
    case "recovering":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "recovering.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "ramp_passed") {
        if (guard("window_outstanding")) return { id: "recovering.ramp_passed.rate_limited", to: "rate_limited" };
        return { id: "recovering.ramp_passed.healthy", to: "healthy" };
      }
      if (type === "probe_failed") {
        return { id: "recovering.probe_failed.down", to: "down" };
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "recovering.window_reset.recovering", to: "recovering" };
        return null;
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "recovering.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "recovering.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "recovering.cred_probe_passed.disabled", to: "disabled" };
        return { id: "recovering.cred_probe_passed.recovering", to: "recovering" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "recovering.owner_exception_enabled.recovering", to: "recovering" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "recovering.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "recovering.owner_exception_revoked.recovering", to: "recovering" };
      }
      return null;
    case "degraded_incompatible":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "degraded_incompatible.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        if (guard("probe_unprobed")) return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
        if (guard("behaviour_outstanding")) return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("outage_down")) return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.down", to: "down" };
        if (guard("outage_recovering")) return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.rate_limited", to: "rate_limited" };
        return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.healthy", to: "healthy" };
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "degraded_incompatible.window_reset.degraded_incompatible", to: "degraded_incompatible" };
        return null;
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "degraded_incompatible.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_incompatible.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "degraded_incompatible.cred_probe_passed.disabled", to: "disabled" };
        return { id: "degraded_incompatible.cred_probe_passed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "degraded_incompatible.owner_exception_enabled.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "degraded_incompatible.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "degraded_incompatible.owner_exception_revoked.degraded_incompatible", to: "degraded_incompatible" };
      }
      return null;
    case "degraded_behaviour":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "degraded_behaviour.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        if (guard("probe_unprobed")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
        if (guard("outage_down")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.down", to: "down" };
        if (guard("outage_recovering")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.rate_limited", to: "rate_limited" };
        return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy", to: "healthy" };
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "degraded_behaviour.window_reset.degraded_behaviour", to: "degraded_behaviour" };
        return null;
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "degraded_behaviour.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_behaviour.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "degraded_behaviour.cred_probe_passed.disabled", to: "disabled" };
        return { id: "degraded_behaviour.cred_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "degraded_behaviour.owner_exception_enabled.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "owner_exception_revoked") {
        if (guard("relying_on_exception")) return { id: "degraded_behaviour.owner_exception_revoked.disabled", to: "disabled" };
        return { id: "degraded_behaviour.owner_exception_revoked.degraded_behaviour", to: "degraded_behaviour" };
      }
      return null;
    case "disabled":
      if (type === "adapter_registered") {
        if (guard("new_tuple")) return { id: "disabled.adapter_registered.unverified", to: "unverified" };
        return null;
      }
      if (type === "cred_probe_failed") {
        if (guard("probe_ineligible")) return { id: "disabled.cred_probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "disabled.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "disabled.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "disabled.self_test_failed.disabled", to: "disabled" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        if (guard("self_test_outstanding_new_tuple")) return { id: "disabled.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
        if (guard("self_test_outstanding")) return { id: "disabled.adapter_or_pin_promoted_self_test_passed.disabled", to: "disabled" };
        return null;
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        if (guard("behaviour_outstanding_new_tuple_self_test_failed")) return { id: "disabled.fix_or_pin_promoted_evals_passed.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("behaviour_outstanding_new_tuple")) return { id: "disabled.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
        if (guard("behaviour_outstanding")) return { id: "disabled.fix_or_pin_promoted_evals_passed.disabled", to: "disabled" };
        return null;
      }
      if (type === "window_reset") {
        if (guard("window_outstanding")) return { id: "disabled.window_reset.disabled", to: "disabled" };
        return null;
      }
      if (type === "sustained_errors") {
        if (guard("window_outstanding")) return { id: "disabled.sustained_errors.disabled", to: "disabled" };
        return null;
      }
      if (type === "probe_succeeded") {
        if (guard("outage_down")) return { id: "disabled.probe_succeeded.disabled", to: "disabled" };
        return null;
      }
      if (type === "ramp_passed") {
        if (guard("outage_recovering")) return { id: "disabled.ramp_passed.disabled", to: "disabled" };
        return null;
      }
      if (type === "probe_failed") {
        if (guard("outage_recovering")) return { id: "disabled.probe_failed.disabled", to: "disabled" };
        return null;
      }
      if (type === "cred_probe_passed") {
        if (guard("probe_ineligible")) return { id: "disabled.cred_probe_passed.disabled", to: "disabled" };
        if (guard("self_test_failed_outstanding")) return { id: "disabled.cred_probe_passed.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("self_test_unverified")) return { id: "disabled.cred_probe_passed.unverified", to: "unverified" };
        if (guard("behaviour_outstanding")) return { id: "disabled.cred_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("outage_down")) return { id: "disabled.cred_probe_passed.down", to: "down" };
        if (guard("outage_recovering")) return { id: "disabled.cred_probe_passed.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "disabled.cred_probe_passed.rate_limited", to: "rate_limited" };
        return { id: "disabled.cred_probe_passed.healthy", to: "healthy" };
      }
      if (type === "owner_exception_enabled") {
        if (guard("probe_ineligible")) return { id: "disabled.owner_exception_enabled.disabled", to: "disabled" };
        if (guard("self_test_failed_outstanding")) return { id: "disabled.owner_exception_enabled.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("self_test_unverified")) return { id: "disabled.owner_exception_enabled.unverified", to: "unverified" };
        if (guard("behaviour_outstanding")) return { id: "disabled.owner_exception_enabled.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("outage_down")) return { id: "disabled.owner_exception_enabled.down", to: "down" };
        if (guard("outage_recovering")) return { id: "disabled.owner_exception_enabled.recovering", to: "recovering" };
        if (guard("window_outstanding")) return { id: "disabled.owner_exception_enabled.rate_limited", to: "rate_limited" };
        return { id: "disabled.owner_exception_enabled.healthy", to: "healthy" };
      }
      return null;
    default:
      return null;
  }
}
