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
  "cred_probe_started",
  "self_test_passed",
  "evaluation_passed",
  "assess",
] as const;
export const PROVIDER_HEALTH_GUARDS = [
  "probe_ineligible",
  "self_test_failed",
  "drift_open",
  "proof_missing",
  "outage_open",
  "ramping",
  "window_open",
  "all_proven",
] as const;

export type ProviderHealthTag = (typeof PROVIDER_HEALTH_STATES)[number];
export type ProviderHealthEventType = (typeof PROVIDER_HEALTH_EVENTS)[number];
export type ProviderHealthGuard = (typeof PROVIDER_HEALTH_GUARDS)[number];
export type ProviderHealthTransitionId =
  | "unregistered.adapter_registered.unverified"
  | "unverified.adapter_registered.unverified"
  | "unverified.self_test_and_probe_passed.unverified"
  | "unverified.cred_probe_failed.unverified"
  | "unverified.self_test_failed.unverified"
  | "unverified.cli_changed_self_test_failed.unverified"
  | "unverified.drift_correlated.unverified"
  | "unverified.limit_burst.unverified"
  | "unverified.circuit_open.unverified"
  | "unverified.image_promoted_probe_failed.unverified"
  | "unverified.window_reset.unverified"
  | "unverified.sustained_errors.unverified"
  | "unverified.probe_succeeded.unverified"
  | "unverified.ramp_passed.unverified"
  | "unverified.probe_failed.unverified"
  | "unverified.adapter_or_pin_promoted_self_test_passed.unverified"
  | "unverified.fix_or_pin_promoted_evals_passed.unverified"
  | "unverified.cred_probe_passed.unverified"
  | "unverified.owner_exception_enabled.unverified"
  | "unverified.owner_exception_revoked.unverified"
  | "unverified.cred_probe_started.unverified"
  | "unverified.self_test_passed.unverified"
  | "unverified.evaluation_passed.unverified"
  | "healthy.adapter_registered.unverified"
  | "healthy.self_test_and_probe_passed.unverified"
  | "healthy.cred_probe_failed.unverified"
  | "healthy.self_test_failed.unverified"
  | "healthy.cli_changed_self_test_failed.unverified"
  | "healthy.drift_correlated.unverified"
  | "healthy.limit_burst.unverified"
  | "healthy.circuit_open.unverified"
  | "healthy.image_promoted_probe_failed.unverified"
  | "healthy.window_reset.unverified"
  | "healthy.sustained_errors.unverified"
  | "healthy.probe_succeeded.unverified"
  | "healthy.ramp_passed.unverified"
  | "healthy.probe_failed.unverified"
  | "healthy.adapter_or_pin_promoted_self_test_passed.unverified"
  | "healthy.fix_or_pin_promoted_evals_passed.unverified"
  | "healthy.cred_probe_passed.unverified"
  | "healthy.owner_exception_enabled.unverified"
  | "healthy.owner_exception_revoked.unverified"
  | "healthy.cred_probe_started.unverified"
  | "healthy.self_test_passed.unverified"
  | "healthy.evaluation_passed.unverified"
  | "disabled.adapter_registered.unverified"
  | "disabled.self_test_and_probe_passed.unverified"
  | "disabled.cred_probe_failed.unverified"
  | "disabled.self_test_failed.unverified"
  | "disabled.cli_changed_self_test_failed.unverified"
  | "disabled.drift_correlated.unverified"
  | "disabled.limit_burst.unverified"
  | "disabled.circuit_open.unverified"
  | "disabled.image_promoted_probe_failed.unverified"
  | "disabled.window_reset.unverified"
  | "disabled.sustained_errors.unverified"
  | "disabled.probe_succeeded.unverified"
  | "disabled.ramp_passed.unverified"
  | "disabled.probe_failed.unverified"
  | "disabled.adapter_or_pin_promoted_self_test_passed.unverified"
  | "disabled.fix_or_pin_promoted_evals_passed.unverified"
  | "disabled.cred_probe_passed.unverified"
  | "disabled.owner_exception_enabled.unverified"
  | "disabled.owner_exception_revoked.unverified"
  | "disabled.cred_probe_started.unverified"
  | "disabled.self_test_passed.unverified"
  | "disabled.evaluation_passed.unverified"
  | "degraded_incompatible.adapter_registered.unverified"
  | "degraded_incompatible.self_test_and_probe_passed.unverified"
  | "degraded_incompatible.cred_probe_failed.unverified"
  | "degraded_incompatible.self_test_failed.unverified"
  | "degraded_incompatible.cli_changed_self_test_failed.unverified"
  | "degraded_incompatible.drift_correlated.unverified"
  | "degraded_incompatible.limit_burst.unverified"
  | "degraded_incompatible.circuit_open.unverified"
  | "degraded_incompatible.image_promoted_probe_failed.unverified"
  | "degraded_incompatible.window_reset.unverified"
  | "degraded_incompatible.sustained_errors.unverified"
  | "degraded_incompatible.probe_succeeded.unverified"
  | "degraded_incompatible.ramp_passed.unverified"
  | "degraded_incompatible.probe_failed.unverified"
  | "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.unverified"
  | "degraded_incompatible.fix_or_pin_promoted_evals_passed.unverified"
  | "degraded_incompatible.cred_probe_passed.unverified"
  | "degraded_incompatible.owner_exception_enabled.unverified"
  | "degraded_incompatible.owner_exception_revoked.unverified"
  | "degraded_incompatible.cred_probe_started.unverified"
  | "degraded_incompatible.self_test_passed.unverified"
  | "degraded_incompatible.evaluation_passed.unverified"
  | "degraded_behaviour.adapter_registered.unverified"
  | "degraded_behaviour.self_test_and_probe_passed.unverified"
  | "degraded_behaviour.cred_probe_failed.unverified"
  | "degraded_behaviour.self_test_failed.unverified"
  | "degraded_behaviour.cli_changed_self_test_failed.unverified"
  | "degraded_behaviour.drift_correlated.unverified"
  | "degraded_behaviour.limit_burst.unverified"
  | "degraded_behaviour.circuit_open.unverified"
  | "degraded_behaviour.image_promoted_probe_failed.unverified"
  | "degraded_behaviour.window_reset.unverified"
  | "degraded_behaviour.sustained_errors.unverified"
  | "degraded_behaviour.probe_succeeded.unverified"
  | "degraded_behaviour.ramp_passed.unverified"
  | "degraded_behaviour.probe_failed.unverified"
  | "degraded_behaviour.adapter_or_pin_promoted_self_test_passed.unverified"
  | "degraded_behaviour.fix_or_pin_promoted_evals_passed.unverified"
  | "degraded_behaviour.cred_probe_passed.unverified"
  | "degraded_behaviour.owner_exception_enabled.unverified"
  | "degraded_behaviour.owner_exception_revoked.unverified"
  | "degraded_behaviour.cred_probe_started.unverified"
  | "degraded_behaviour.self_test_passed.unverified"
  | "degraded_behaviour.evaluation_passed.unverified"
  | "rate_limited.adapter_registered.unverified"
  | "rate_limited.self_test_and_probe_passed.unverified"
  | "rate_limited.cred_probe_failed.unverified"
  | "rate_limited.self_test_failed.unverified"
  | "rate_limited.cli_changed_self_test_failed.unverified"
  | "rate_limited.drift_correlated.unverified"
  | "rate_limited.limit_burst.unverified"
  | "rate_limited.circuit_open.unverified"
  | "rate_limited.image_promoted_probe_failed.unverified"
  | "rate_limited.window_reset.unverified"
  | "rate_limited.sustained_errors.unverified"
  | "rate_limited.probe_succeeded.unverified"
  | "rate_limited.ramp_passed.unverified"
  | "rate_limited.probe_failed.unverified"
  | "rate_limited.adapter_or_pin_promoted_self_test_passed.unverified"
  | "rate_limited.fix_or_pin_promoted_evals_passed.unverified"
  | "rate_limited.cred_probe_passed.unverified"
  | "rate_limited.owner_exception_enabled.unverified"
  | "rate_limited.owner_exception_revoked.unverified"
  | "rate_limited.cred_probe_started.unverified"
  | "rate_limited.self_test_passed.unverified"
  | "rate_limited.evaluation_passed.unverified"
  | "down.adapter_registered.unverified"
  | "down.self_test_and_probe_passed.unverified"
  | "down.cred_probe_failed.unverified"
  | "down.self_test_failed.unverified"
  | "down.cli_changed_self_test_failed.unverified"
  | "down.drift_correlated.unverified"
  | "down.limit_burst.unverified"
  | "down.circuit_open.unverified"
  | "down.image_promoted_probe_failed.unverified"
  | "down.window_reset.unverified"
  | "down.sustained_errors.unverified"
  | "down.probe_succeeded.unverified"
  | "down.ramp_passed.unverified"
  | "down.probe_failed.unverified"
  | "down.adapter_or_pin_promoted_self_test_passed.unverified"
  | "down.fix_or_pin_promoted_evals_passed.unverified"
  | "down.cred_probe_passed.unverified"
  | "down.owner_exception_enabled.unverified"
  | "down.owner_exception_revoked.unverified"
  | "down.cred_probe_started.unverified"
  | "down.self_test_passed.unverified"
  | "down.evaluation_passed.unverified"
  | "recovering.adapter_registered.unverified"
  | "recovering.self_test_and_probe_passed.unverified"
  | "recovering.cred_probe_failed.unverified"
  | "recovering.self_test_failed.unverified"
  | "recovering.cli_changed_self_test_failed.unverified"
  | "recovering.drift_correlated.unverified"
  | "recovering.limit_burst.unverified"
  | "recovering.circuit_open.unverified"
  | "recovering.image_promoted_probe_failed.unverified"
  | "recovering.window_reset.unverified"
  | "recovering.sustained_errors.unverified"
  | "recovering.probe_succeeded.unverified"
  | "recovering.ramp_passed.unverified"
  | "recovering.probe_failed.unverified"
  | "recovering.adapter_or_pin_promoted_self_test_passed.unverified"
  | "recovering.fix_or_pin_promoted_evals_passed.unverified"
  | "recovering.cred_probe_passed.unverified"
  | "recovering.owner_exception_enabled.unverified"
  | "recovering.owner_exception_revoked.unverified"
  | "recovering.cred_probe_started.unverified"
  | "recovering.self_test_passed.unverified"
  | "recovering.evaluation_passed.unverified"
  | "unverified.assess.disabled"
  | "unverified.assess.degraded_incompatible"
  | "unverified.assess.degraded_behaviour"
  | "unverified.assess.unverified"
  | "unverified.assess.down"
  | "unverified.assess.recovering"
  | "unverified.assess.rate_limited"
  | "unverified.assess.healthy";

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
        return { id: "unverified.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "unverified.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "unverified.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "unverified.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "unverified.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "unverified.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "unverified.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "unverified.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "unverified.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "unverified.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "unverified.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "unverified.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "unverified.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "unverified.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "unverified.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "unverified.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "unverified.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "unverified.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "unverified.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "unverified.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "unverified.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "unverified.evaluation_passed.unverified", to: "unverified" };
      }
      if (type === "assess") {
        if (guard("probe_ineligible")) return { id: "unverified.assess.disabled", to: "disabled" };
        if (guard("self_test_failed")) return { id: "unverified.assess.degraded_incompatible", to: "degraded_incompatible" };
        if (guard("drift_open")) return { id: "unverified.assess.degraded_behaviour", to: "degraded_behaviour" };
        if (guard("proof_missing")) return { id: "unverified.assess.unverified", to: "unverified" };
        if (guard("outage_open")) return { id: "unverified.assess.down", to: "down" };
        if (guard("ramping")) return { id: "unverified.assess.recovering", to: "recovering" };
        if (guard("window_open")) return { id: "unverified.assess.rate_limited", to: "rate_limited" };
        if (guard("all_proven")) return { id: "unverified.assess.healthy", to: "healthy" };
        return null;
      }
      return null;
    case "healthy":
      if (type === "adapter_registered") {
        return { id: "healthy.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "healthy.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "healthy.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "healthy.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "healthy.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "healthy.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "healthy.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "healthy.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "healthy.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "healthy.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "healthy.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "healthy.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "healthy.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "healthy.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "healthy.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "healthy.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "healthy.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "healthy.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "healthy.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "healthy.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "healthy.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "healthy.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "disabled":
      if (type === "adapter_registered") {
        return { id: "disabled.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "disabled.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "disabled.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "disabled.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "disabled.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "disabled.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "disabled.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "disabled.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "disabled.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "disabled.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "disabled.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "disabled.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "disabled.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "disabled.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "disabled.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "disabled.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "disabled.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "disabled.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "disabled.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "disabled.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "disabled.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "disabled.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "degraded_incompatible":
      if (type === "adapter_registered") {
        return { id: "degraded_incompatible.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "degraded_incompatible.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "degraded_incompatible.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "degraded_incompatible.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "degraded_incompatible.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "degraded_incompatible.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "degraded_incompatible.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "degraded_incompatible.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_incompatible.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "degraded_incompatible.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "degraded_incompatible.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "degraded_incompatible.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "degraded_incompatible.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "degraded_incompatible.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "degraded_incompatible.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "degraded_incompatible.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "degraded_incompatible.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "degraded_incompatible.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "degraded_incompatible.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "degraded_incompatible.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "degraded_incompatible.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "degraded_behaviour":
      if (type === "adapter_registered") {
        return { id: "degraded_behaviour.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "degraded_behaviour.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "degraded_behaviour.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "degraded_behaviour.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "degraded_behaviour.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "degraded_behaviour.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "degraded_behaviour.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "degraded_behaviour.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "degraded_behaviour.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "degraded_behaviour.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "degraded_behaviour.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "degraded_behaviour.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "degraded_behaviour.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "degraded_behaviour.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "degraded_behaviour.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "degraded_behaviour.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "degraded_behaviour.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "degraded_behaviour.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "degraded_behaviour.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "degraded_behaviour.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "degraded_behaviour.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "degraded_behaviour.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "rate_limited":
      if (type === "adapter_registered") {
        return { id: "rate_limited.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "rate_limited.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "rate_limited.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "rate_limited.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "rate_limited.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "rate_limited.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "rate_limited.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "rate_limited.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "rate_limited.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "rate_limited.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "rate_limited.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "rate_limited.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "rate_limited.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "rate_limited.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "rate_limited.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "rate_limited.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "rate_limited.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "rate_limited.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "rate_limited.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "rate_limited.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "rate_limited.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "rate_limited.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "down":
      if (type === "adapter_registered") {
        return { id: "down.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "down.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "down.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "down.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "down.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "down.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "down.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "down.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "down.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "down.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "down.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "down.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "down.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "down.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "down.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "down.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "down.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "down.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "down.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "down.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "down.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "down.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    case "recovering":
      if (type === "adapter_registered") {
        return { id: "recovering.adapter_registered.unverified", to: "unverified" };
      }
      if (type === "self_test_and_probe_passed") {
        return { id: "recovering.self_test_and_probe_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_failed") {
        return { id: "recovering.cred_probe_failed.unverified", to: "unverified" };
      }
      if (type === "self_test_failed") {
        return { id: "recovering.self_test_failed.unverified", to: "unverified" };
      }
      if (type === "cli_changed_self_test_failed") {
        return { id: "recovering.cli_changed_self_test_failed.unverified", to: "unverified" };
      }
      if (type === "drift_correlated") {
        return { id: "recovering.drift_correlated.unverified", to: "unverified" };
      }
      if (type === "limit_burst") {
        return { id: "recovering.limit_burst.unverified", to: "unverified" };
      }
      if (type === "circuit_open") {
        return { id: "recovering.circuit_open.unverified", to: "unverified" };
      }
      if (type === "image_promoted_probe_failed") {
        return { id: "recovering.image_promoted_probe_failed.unverified", to: "unverified" };
      }
      if (type === "window_reset") {
        return { id: "recovering.window_reset.unverified", to: "unverified" };
      }
      if (type === "sustained_errors") {
        return { id: "recovering.sustained_errors.unverified", to: "unverified" };
      }
      if (type === "probe_succeeded") {
        return { id: "recovering.probe_succeeded.unverified", to: "unverified" };
      }
      if (type === "ramp_passed") {
        return { id: "recovering.ramp_passed.unverified", to: "unverified" };
      }
      if (type === "probe_failed") {
        return { id: "recovering.probe_failed.unverified", to: "unverified" };
      }
      if (type === "adapter_or_pin_promoted_self_test_passed") {
        return { id: "recovering.adapter_or_pin_promoted_self_test_passed.unverified", to: "unverified" };
      }
      if (type === "fix_or_pin_promoted_evals_passed") {
        return { id: "recovering.fix_or_pin_promoted_evals_passed.unverified", to: "unverified" };
      }
      if (type === "cred_probe_passed") {
        return { id: "recovering.cred_probe_passed.unverified", to: "unverified" };
      }
      if (type === "owner_exception_enabled") {
        return { id: "recovering.owner_exception_enabled.unverified", to: "unverified" };
      }
      if (type === "owner_exception_revoked") {
        return { id: "recovering.owner_exception_revoked.unverified", to: "unverified" };
      }
      if (type === "cred_probe_started") {
        return { id: "recovering.cred_probe_started.unverified", to: "unverified" };
      }
      if (type === "self_test_passed") {
        return { id: "recovering.self_test_passed.unverified", to: "unverified" };
      }
      if (type === "evaluation_passed") {
        return { id: "recovering.evaluation_passed.unverified", to: "unverified" };
      }
      return null;
    default:
      return null;
  }
}
