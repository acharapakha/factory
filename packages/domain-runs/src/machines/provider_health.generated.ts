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
  "fix_or_pin_promoted_evals_passed",
  "cred_probe_passed",
  "owner_exception_enabled",
  "owner_exception_revoked",
  "cred_probe_started",
  "self_test_passed",
] as const;
export const PROVIDER_HEALTH_GUARDS = [
  "disabled",
  "degraded_incompatible",
  "degraded_behaviour",
  "down",
  "recovering",
  "rate_limited",
  "healthy",
  "unverified",
] as const;

export type ProviderHealthTag = (typeof PROVIDER_HEALTH_STATES)[number];
export type ProviderHealthEventType = (typeof PROVIDER_HEALTH_EVENTS)[number];
export type ProviderHealthGuard = (typeof PROVIDER_HEALTH_GUARDS)[number];
export type ProviderHealthTransitionId =
  | "unregistered.adapter_registered.unverified"
  | "unverified.cred_probe_failed.disabled"
  | "unverified.image_promoted_probe_failed.disabled"
  | "unverified.owner_exception_revoked.disabled"
  | "unverified.self_test_failed.degraded_incompatible"
  | "unverified.cli_changed_self_test_failed.degraded_incompatible"
  | "unverified.self_test_and_probe_passed.disabled"
  | "unverified.self_test_and_probe_passed.degraded_incompatible"
  | "unverified.self_test_and_probe_passed.degraded_behaviour"
  | "unverified.self_test_and_probe_passed.down"
  | "unverified.self_test_and_probe_passed.recovering"
  | "unverified.self_test_and_probe_passed.rate_limited"
  | "unverified.self_test_and_probe_passed.healthy"
  | "unverified.cred_probe_passed.disabled"
  | "unverified.cred_probe_passed.degraded_behaviour"
  | "unverified.cred_probe_passed.down"
  | "unverified.cred_probe_passed.recovering"
  | "unverified.cred_probe_passed.rate_limited"
  | "unverified.cred_probe_passed.healthy"
  | "unverified.self_test_passed.degraded_incompatible"
  | "unverified.self_test_passed.unverified"
  | "unverified.self_test_passed.degraded_behaviour"
  | "unverified.self_test_passed.down"
  | "unverified.self_test_passed.recovering"
  | "unverified.self_test_passed.rate_limited"
  | "unverified.self_test_passed.healthy"
  | "healthy.adapter_registered.unverified"
  | "healthy.cred_probe_started.unverified"
  | "healthy.cred_probe_failed.disabled"
  | "healthy.image_promoted_probe_failed.disabled"
  | "healthy.owner_exception_revoked.disabled"
  | "healthy.self_test_failed.degraded_incompatible"
  | "healthy.cli_changed_self_test_failed.degraded_incompatible"
  | "healthy.drift_correlated.degraded_behaviour"
  | "healthy.circuit_open.down"
  | "healthy.sustained_errors.down"
  | "healthy.limit_burst.rate_limited"
  | "disabled.adapter_registered.unverified"
  | "disabled.cred_probe_started.degraded_incompatible"
  | "disabled.cred_probe_started.unverified"
  | "disabled.owner_exception_enabled.degraded_incompatible"
  | "disabled.owner_exception_enabled.unverified"
  | "disabled.owner_exception_enabled.degraded_behaviour"
  | "disabled.owner_exception_enabled.down"
  | "disabled.owner_exception_enabled.recovering"
  | "disabled.owner_exception_enabled.rate_limited"
  | "disabled.owner_exception_enabled.healthy"
  | "degraded_incompatible.adapter_registered.unverified"
  | "degraded_incompatible.cred_probe_failed.disabled"
  | "degraded_incompatible.image_promoted_probe_failed.disabled"
  | "degraded_incompatible.owner_exception_revoked.disabled"
  | "degraded_incompatible.cred_probe_passed.disabled"
  | "degraded_incompatible.self_test_and_probe_passed.disabled"
  | "degraded_incompatible.self_test_passed.unverified"
  | "degraded_incompatible.self_test_passed.degraded_behaviour"
  | "degraded_incompatible.self_test_passed.down"
  | "degraded_incompatible.self_test_passed.recovering"
  | "degraded_incompatible.self_test_passed.rate_limited"
  | "degraded_incompatible.self_test_passed.healthy"
  | "degraded_behaviour.adapter_registered.unverified"
  | "degraded_behaviour.cred_probe_started.unverified"
  | "degraded_behaviour.cred_probe_failed.disabled"
  | "degraded_behaviour.image_promoted_probe_failed.disabled"
  | "degraded_behaviour.owner_exception_revoked.disabled"
  | "degraded_behaviour.self_test_failed.degraded_incompatible"
  | "degraded_behaviour.cli_changed_self_test_failed.degraded_incompatible"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.down"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.recovering"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.rate_limited"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy"
  | "rate_limited.adapter_registered.unverified"
  | "rate_limited.cred_probe_started.unverified"
  | "rate_limited.cred_probe_failed.disabled"
  | "rate_limited.image_promoted_probe_failed.disabled"
  | "rate_limited.owner_exception_revoked.disabled"
  | "rate_limited.self_test_failed.degraded_incompatible"
  | "rate_limited.cli_changed_self_test_failed.degraded_incompatible"
  | "rate_limited.drift_correlated.degraded_behaviour"
  | "rate_limited.circuit_open.down"
  | "rate_limited.sustained_errors.down"
  | "rate_limited.window_reset.healthy"
  | "down.adapter_registered.unverified"
  | "down.cred_probe_started.unverified"
  | "down.cred_probe_failed.disabled"
  | "down.image_promoted_probe_failed.disabled"
  | "down.owner_exception_revoked.disabled"
  | "down.self_test_failed.degraded_incompatible"
  | "down.cli_changed_self_test_failed.degraded_incompatible"
  | "down.drift_correlated.degraded_behaviour"
  | "down.probe_succeeded.recovering"
  | "recovering.adapter_registered.unverified"
  | "recovering.cred_probe_started.unverified"
  | "recovering.cred_probe_failed.disabled"
  | "recovering.image_promoted_probe_failed.disabled"
  | "recovering.owner_exception_revoked.disabled"
  | "recovering.self_test_failed.degraded_incompatible"
  | "recovering.cli_changed_self_test_failed.degraded_incompatible"
  | "recovering.drift_correlated.degraded_behaviour"
  | "recovering.circuit_open.down"
  | "recovering.sustained_errors.down"
  | "recovering.probe_failed.down"
  | "recovering.ramp_passed.rate_limited"
  | "recovering.ramp_passed.healthy";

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
      if (type === "cred_probe_failed") {
        return { id: "unverified.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "unverified.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "unverified.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "unverified.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "unverified.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "self_test_and_probe_passed") {
        if (guard("disabled")) return { id: "unverified.self_test_and_probe_passed.disabled", to: "disabled" };
        if (guard("degraded_incompatible")) return { id: "unverified.self_test_and_probe_passed.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("degraded_behaviour")) return { id: "unverified.self_test_and_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("down")) return { id: "unverified.self_test_and_probe_passed.down", to: "down" };
        if (guard("recovering")) return { id: "unverified.self_test_and_probe_passed.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "unverified.self_test_and_probe_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "unverified.self_test_and_probe_passed.healthy", to: "healthy" };
        return null;
      }
      if (type === "cred_probe_passed") {
        if (guard("disabled")) return { id: "unverified.cred_probe_passed.disabled", to: "disabled" };
        if (guard("degraded_behaviour")) return { id: "unverified.cred_probe_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("down")) return { id: "unverified.cred_probe_passed.down", to: "down" };
        if (guard("recovering")) return { id: "unverified.cred_probe_passed.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "unverified.cred_probe_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "unverified.cred_probe_passed.healthy", to: "healthy" };
        return null;
      }
      if (type === "self_test_passed") {
        if (guard("degraded_incompatible")) return { id: "unverified.self_test_passed.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("unverified")) return { id: "unverified.self_test_passed.unverified", to: "unverified" };
        if (guard("degraded_behaviour")) return { id: "unverified.self_test_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("down")) return { id: "unverified.self_test_passed.down", to: "down" };
        if (guard("recovering")) return { id: "unverified.self_test_passed.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "unverified.self_test_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "unverified.self_test_passed.healthy", to: "healthy" };
        return null;
      }
      return null;
    case "healthy":
      if (type === "adapter_registered") {
        return { id: "healthy.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "healthy.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "healthy.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "healthy.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "healthy.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "healthy.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "healthy.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "drift_correlated") {
        return { id: "healthy.drift_correlated.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "circuit_open") {
        return { id: "healthy.circuit_open.down", to: "down" };
      }
      if (type === "sustained_errors") {
        return { id: "healthy.sustained_errors.down", to: "down" };
      }
      if (type === "limit_burst") {
        return { id: "healthy.limit_burst.rate_limited", to: "rate_limited" };
      }
      return null;
    case "disabled":
      if (type === "adapter_registered") {
        return { id: "disabled.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        if (guard("degraded_incompatible")) return { id: "disabled.cred_probe_started.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("unverified")) return { id: "disabled.cred_probe_started.unverified", to: "unverified" };
        return null;
      }
      if (type === "owner_exception_enabled") {
        if (guard("degraded_incompatible")) return { id: "disabled.owner_exception_enabled.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("unverified")) return { id: "disabled.owner_exception_enabled.unverified", to: "unverified" };
        if (guard("degraded_behaviour")) return { id: "disabled.owner_exception_enabled.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("down")) return { id: "disabled.owner_exception_enabled.down", to: "down" };
        if (guard("recovering")) return { id: "disabled.owner_exception_enabled.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "disabled.owner_exception_enabled.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "disabled.owner_exception_enabled.healthy", to: "healthy" };
        return null;
      }
      return null;
    case "degraded_incompatible":
      if (type === "adapter_registered") {
        return { id: "degraded_incompatible.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "degraded_incompatible.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_incompatible.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "degraded_incompatible.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "cred_probe_passed") {
        return { id: "degraded_incompatible.cred_probe_passed.disabled", to: "disabled" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "degraded_incompatible.self_test_and_probe_passed.disabled", to: "disabled" };
      }
      if (type === "self_test_passed") {
        if (guard("unverified")) return { id: "degraded_incompatible.self_test_passed.unverified", to: "unverified" };
        if (guard("degraded_behaviour")) return { id: "degraded_incompatible.self_test_passed.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("down")) return { id: "degraded_incompatible.self_test_passed.down", to: "down" };
        if (guard("recovering")) return { id: "degraded_incompatible.self_test_passed.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "degraded_incompatible.self_test_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "degraded_incompatible.self_test_passed.healthy", to: "healthy" };
        return null;
      }
      return null;
    case "degraded_behaviour":
      if (type === "adapter_registered") {
        return { id: "degraded_behaviour.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "degraded_behaviour.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "degraded_behaviour.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_behaviour.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "degraded_behaviour.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "degraded_behaviour.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "degraded_behaviour.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        if (guard("down")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.down", to: "down" };
        if (guard("recovering")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.recovering", to: "recovering" };
        if (guard("rate_limited")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy", to: "healthy" };
        return null;
      }
      return null;
    case "rate_limited":
      if (type === "adapter_registered") {
        return { id: "rate_limited.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "rate_limited.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "rate_limited.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "rate_limited.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "rate_limited.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "rate_limited.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "rate_limited.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "drift_correlated") {
        return { id: "rate_limited.drift_correlated.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "circuit_open") {
        return { id: "rate_limited.circuit_open.down", to: "down" };
      }
      if (type === "sustained_errors") {
        return { id: "rate_limited.sustained_errors.down", to: "down" };
      }
      if (type === "window_reset") {
        return { id: "rate_limited.window_reset.healthy", to: "healthy" };
      }
      return null;
    case "down":
      if (type === "adapter_registered") {
        return { id: "down.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "down.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "down.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "down.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "down.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "down.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "down.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "drift_correlated") {
        return { id: "down.drift_correlated.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "probe_succeeded") {
        return { id: "down.probe_succeeded.recovering", to: "recovering" };
      }
      return null;
    case "recovering":
      if (type === "adapter_registered") {
        return { id: "recovering.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "recovering.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "recovering.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "recovering.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "recovering.owner_exception_revoked.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "recovering.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "recovering.cli_changed_self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      if (type === "drift_correlated") {
        return { id: "recovering.drift_correlated.degraded_behaviour", to: "degraded_behaviour" };
      }
      if (type === "circuit_open") {
        return { id: "recovering.circuit_open.down", to: "down" };
      }
      if (type === "sustained_errors") {
        return { id: "recovering.sustained_errors.down", to: "down" };
      }
      if (type === "probe_failed") {
        return { id: "recovering.probe_failed.down", to: "down" };
      }
      if (type === "ramp_passed") {
        if (guard("rate_limited")) return { id: "recovering.ramp_passed.rate_limited", to: "rate_limited" };
        if (guard("healthy")) return { id: "recovering.ramp_passed.healthy", to: "healthy" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
