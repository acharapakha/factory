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
] as const;
export const PROVIDER_HEALTH_GUARDS = [
  "probe_readable_compensated",
] as const;

export type ProviderHealthTag = (typeof PROVIDER_HEALTH_STATES)[number];
export type ProviderHealthEventType = (typeof PROVIDER_HEALTH_EVENTS)[number];
export type ProviderHealthGuard = (typeof PROVIDER_HEALTH_GUARDS)[number];
export type ProviderHealthTransitionId =
  | "unregistered.adapter_registered.unverified"
  | "unverified.self_test_and_probe_passed.healthy"
  | "unverified.cred_probe_failed.disabled"
  | "unverified.self_test_failed.degraded_incompatible"
  | "healthy.cli_changed_self_test_failed.degraded_incompatible"
  | "healthy.drift_correlated.degraded_behaviour"
  | "healthy.limit_burst.rate_limited"
  | "healthy.circuit_open.down"
  | "healthy.image_promoted_probe_failed.disabled"
  | "rate_limited.window_reset.healthy"
  | "rate_limited.sustained_errors.down"
  | "down.probe_succeeded.recovering"
  | "recovering.ramp_passed.healthy"
  | "recovering.probe_failed.down"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.healthy"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy"
  | "disabled.cred_probe_passed.healthy"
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
      if (type === "self_test_and_probe_passed") {
        return { id: "unverified.self_test_and_probe_passed.healthy", to: "healthy" };
      }
      if (type === "cred_probe_failed") {
        return { id: "unverified.cred_probe_failed.disabled", to: "disabled" };
      }
      if (type === "self_test_failed") {
        return { id: "unverified.self_test_failed.degraded_incompatible", to: "degraded_incompatible" };
      }
      return null;
    case "healthy":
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
      if (type === "image_promoted_probe_failed") {
        return { id: "healthy.image_promoted_probe_failed.disabled", to: "disabled" };
      }
      return null;
    case "rate_limited":
      if (type === "window_reset") {
        return { id: "rate_limited.window_reset.healthy", to: "healthy" };
      }
      if (type === "sustained_errors") {
        return { id: "rate_limited.sustained_errors.down", to: "down" };
      }
      return null;
    case "down":
      if (type === "probe_succeeded") {
        return { id: "down.probe_succeeded.recovering", to: "recovering" };
      }
      return null;
    case "recovering":
      if (type === "ramp_passed") {
        return { id: "recovering.ramp_passed.healthy", to: "healthy" };
      }
      if (type === "probe_failed") {
        return { id: "recovering.probe_failed.down", to: "down" };
      }
      return null;
    case "degraded_incompatible":
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.healthy", to: "healthy" };
      }
      return null;
    case "degraded_behaviour":
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy", to: "healthy" };
      }
      return null;
    case "disabled":
      if (type === "cred_probe_passed") {
        return { id: "disabled.cred_probe_passed.healthy", to: "healthy" };
      }
      if (type === "owner_exception_enabled") {
        if (guard("probe_readable_compensated")) return { id: "disabled.owner_exception_enabled.healthy", to: "healthy" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
