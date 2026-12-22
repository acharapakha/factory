// Provider adapter health per provider and machine.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result, type Transition } from "@acharapakha/factory-kernel";
import { type CredentialProbeVerdict, isProbeTuple, type ProbeTuple, sameProbeTuple } from "./credential-probe.ts";
import type { Builders, Each, Step } from "./machine.ts";
import {
  type ProviderHealthGuard,
  type ProviderHealthTag,
  type ProviderHealthTransitionId,
  providerHealthStep,
} from "./machines/provider_health.generated.ts";

export interface ProviderHealthChecks {
  readonly selfTest: "unverified" | "passed" | "failed";
  readonly behaviour: "ok" | "degraded";
  readonly rateLimited: boolean;
  readonly outage: "none" | "down" | "recovering";
}

interface RegisteredBase {
  readonly provider: Id;
  readonly machineId: Id;
  readonly tuple: ProbeTuple;
  readonly probe: "unprobed" | CredentialProbeVerdict;
  readonly exceptionEnabled: boolean;
}

type ActiveHealthTag = Exclude<ProviderHealthTag, "unregistered" | "disabled">;

export type ProviderHealthState =
  | { readonly tag: "unregistered"; readonly provider: Id; readonly machineId: Id }
  | Each<ActiveHealthTag, RegisteredBase>
  | (RegisteredBase & { readonly tag: "disabled"; readonly checks: ProviderHealthChecks });

export type ProviderHealthEvent =
  | { readonly type: "adapter_registered"; readonly tuple: ProbeTuple; readonly exceptionEnabled?: boolean }
  | {
      readonly type: "self_test_and_probe_passed";
      readonly tuple: ProbeTuple;
      readonly probe: CredentialProbeVerdict;
      readonly exceptionEnabled?: boolean;
    }
  | { readonly type: "self_test_failed"; readonly tuple: ProbeTuple }
  | { readonly type: "cli_changed_self_test_failed"; readonly tuple: ProbeTuple }
  | { readonly type: "drift_correlated"; readonly tuple: ProbeTuple }
  | {
      readonly type: "cred_probe_failed";
      readonly tuple: ProbeTuple;
      readonly probe?: "failed" | "readable_compensated";
    }
  | { readonly type: "image_promoted_probe_failed"; readonly tuple: ProbeTuple }
  | { readonly type: "cred_probe_passed"; readonly tuple: ProbeTuple; readonly probe: CredentialProbeVerdict }
  | {
      readonly type: "adapter_or_pin_promoted_self_test_passed";
      readonly tuple: ProbeTuple;
      readonly expectedPriorTuple?: ProbeTuple;
    }
  | {
      readonly type: "fix_or_pin_promoted_evals_passed";
      readonly tuple: ProbeTuple;
      readonly expectedPriorTuple?: ProbeTuple;
    }
  | { readonly type: "limit_burst"; readonly tuple?: ProbeTuple }
  | { readonly type: "circuit_open"; readonly tuple?: ProbeTuple }
  | { readonly type: "window_reset"; readonly tuple?: ProbeTuple }
  | { readonly type: "sustained_errors"; readonly tuple?: ProbeTuple }
  | { readonly type: "probe_succeeded"; readonly tuple?: ProbeTuple }
  | { readonly type: "ramp_passed"; readonly tuple?: ProbeTuple }
  | { readonly type: "probe_failed"; readonly tuple?: ProbeTuple }
  | { readonly type: "owner_exception_enabled" }
  | { readonly type: "owner_exception_revoked"; readonly live?: boolean };

export type ProviderHealthEffect =
  | { readonly type: "withdraw_selection"; readonly provider: Id; readonly machineId: Id }
  | { readonly type: "contain_provider"; readonly provider: Id; readonly machineId: Id; readonly reason: "contained" }
  | { readonly type: "fence_affected_runs"; readonly provider: Id; readonly machineId: Id; readonly reason: "revoked" };

/** `late_completion`: a test, probe or ramp completion for an older tuple, ignored for the active tuple. */
export type ProviderHealthRejection = "invalid_transition" | "late_completion";

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
const isVerdict = (v: unknown): v is CredentialProbeVerdict =>
  v === "isolated" || v === "readable_compensated" || v === "failed";

/** Opens provider health tracking in `unregistered` for `(provider, machineId)`. */
export function createProviderHealth(provider: Id, machineId: Id): ProviderHealthState {
  if (!isText(provider) || !isText(machineId)) {
    throw new RangeError("provider health requires non-empty provider and machineId");
  }
  return { tag: "unregistered", provider, machineId };
}

const ALL_CLEAR: ProviderHealthChecks = {
  selfTest: "passed",
  behaviour: "ok",
  rateLimited: false,
  outage: "none",
};

function checksClear(checks: ProviderHealthChecks): boolean {
  return (
    checks.selfTest === "passed" &&
    checks.behaviour === "ok" &&
    checks.rateLimited === false &&
    checks.outage === "none"
  );
}

/** Extracts the outstanding health facts of any registered state so disablement preserves them. */
function checksOf(state: Exclude<ProviderHealthState, { readonly tag: "unregistered" }>): ProviderHealthChecks {
  switch (state.tag) {
    case "disabled":
      return state.checks;
    case "unverified":
      return { ...ALL_CLEAR, selfTest: "unverified" };
    case "healthy":
      return ALL_CLEAR;
    case "degraded_incompatible":
      return { ...ALL_CLEAR, selfTest: "failed" };
    case "degraded_behaviour":
      return { ...ALL_CLEAR, behaviour: "degraded" };
    case "rate_limited":
      return { ...ALL_CLEAR, rateLimited: true };
    case "down":
      return { ...ALL_CLEAR, outage: "down" };
    case "recovering":
      return { ...ALL_CLEAR, outage: "recovering" };
  }
}

type StateAt<T extends ProviderHealthTag> = Extract<ProviderHealthState, { readonly tag: T }>;
type EventFor<T extends ProviderHealthEvent["type"]> = Extract<ProviderHealthEvent, { readonly type: T }>;

const withdraw = (s: { readonly provider: Id; readonly machineId: Id }): ProviderHealthEffect => ({
  type: "withdraw_selection",
  provider: s.provider,
  machineId: s.machineId,
});
const contain = (s: { readonly provider: Id; readonly machineId: Id }): ProviderHealthEffect => ({
  type: "contain_provider",
  provider: s.provider,
  machineId: s.machineId,
  reason: "contained",
});
const fenceLive = (s: { readonly provider: Id; readonly machineId: Id }): ProviderHealthEffect => ({
  type: "fence_affected_runs",
  provider: s.provider,
  machineId: s.machineId,
  reason: "revoked",
});

const copyTuple = (t: ProbeTuple): ProbeTuple => ({ adapter: t.adapter, image: t.image, config: t.config });

function registerNewTuple(
  s: ProviderHealthState,
  e: EventFor<"adapter_registered">,
): Step<StateAt<"unverified">, ProviderHealthEffect> {
  const effects: ProviderHealthEffect[] = s.tag === "healthy" ? [withdraw(s)] : [];
  return {
    state: {
      tag: "unverified",
      provider: s.provider,
      machineId: s.machineId,
      tuple: copyTuple(e.tuple),
      probe: "unprobed",
      exceptionEnabled: e.exceptionEnabled === true,
    },
    effects,
  };
}

function baseOf(s: RegisteredBase): RegisteredBase {
  return {
    provider: s.provider,
    machineId: s.machineId,
    tuple: s.tuple,
    probe: s.probe,
    exceptionEnabled: s.exceptionEnabled,
  };
}

function disableOnProbeFailure(
  s: Exclude<ProviderHealthState, { readonly tag: "unregistered" | "disabled" }>,
  probe: "failed" | "readable_compensated",
): Step<StateAt<"disabled">, ProviderHealthEffect> {
  const effects: ProviderHealthEffect[] = probe === "failed" ? [withdraw(s), contain(s)] : [withdraw(s)];
  return {
    state: { tag: "disabled", ...baseOf(s), probe, checks: checksOf(s) },
    effects,
  };
}

function disableOnRevocation(
  s: Exclude<ProviderHealthState, { readonly tag: "unregistered" | "disabled" }>,
  e: EventFor<"owner_exception_revoked">,
): Step<StateAt<"disabled">, ProviderHealthEffect> {
  const effects: ProviderHealthEffect[] = e.live === true ? [withdraw(s), fenceLive(s)] : [withdraw(s)];
  return {
    state: { tag: "disabled", ...baseOf(s), exceptionEnabled: false, checks: checksOf(s) },
    effects,
  };
}

function promotedTupleBase(s: RegisteredBase, nextTuple: ProbeTuple): RegisteredBase {
  const changed = !sameProbeTuple(s.tuple, nextTuple);
  return {
    ...baseOf(s),
    tuple: copyTuple(nextTuple),
    probe: changed ? "unprobed" : s.probe,
  };
}

const build: Builders<ProviderHealthState, ProviderHealthEvent, ProviderHealthEffect, ProviderHealthTransitionId> = {
  "unregistered.adapter_registered.unverified": registerNewTuple,
  "unverified.adapter_registered.unverified": registerNewTuple,
  "healthy.adapter_registered.unverified": registerNewTuple,
  "rate_limited.adapter_registered.unverified": registerNewTuple,
  "down.adapter_registered.unverified": registerNewTuple,
  "recovering.adapter_registered.unverified": registerNewTuple,
  "degraded_incompatible.adapter_registered.unverified": registerNewTuple,
  "degraded_behaviour.adapter_registered.unverified": registerNewTuple,
  "disabled.adapter_registered.unverified": registerNewTuple,

  "unverified.self_test_and_probe_passed.healthy": (s, e) => ({
    state: {
      tag: "healthy",
      ...baseOf(s),
      probe: e.probe,
      exceptionEnabled: (e.exceptionEnabled ?? s.exceptionEnabled) === true,
    },
    effects: [],
  }),
  "unverified.self_test_and_probe_passed.disabled": (s, e) => {
    const effects: ProviderHealthEffect[] = e.probe === "failed" ? [withdraw(s), contain(s)] : [withdraw(s)];
    return {
      state: {
        tag: "disabled",
        ...baseOf(s),
        probe: e.probe,
        exceptionEnabled: (e.exceptionEnabled ?? s.exceptionEnabled) === true,
        checks: ALL_CLEAR,
      },
      effects,
    };
  },
  "unverified.self_test_failed.degraded_incompatible": (s) => ({
    state: { tag: "degraded_incompatible", ...baseOf(s) },
    effects: [],
  }),
  "unverified.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "unverified.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "unverified.owner_exception_revoked.disabled": disableOnRevocation,
  "unverified.owner_exception_revoked.unverified": (s) => ({ state: { ...s, exceptionEnabled: false }, effects: [] }),

  "healthy.cli_changed_self_test_failed.degraded_incompatible": (s) => ({
    state: { tag: "degraded_incompatible", ...baseOf(s) },
    effects: [withdraw(s)],
  }),
  "healthy.drift_correlated.degraded_behaviour": (s) => ({
    state: { tag: "degraded_behaviour", ...baseOf(s) },
    effects: [withdraw(s)],
  }),
  "healthy.limit_burst.rate_limited": (s) => ({
    state: { tag: "rate_limited", ...baseOf(s) },
    effects: [withdraw(s)],
  }),
  "healthy.circuit_open.down": (s) => ({
    state: { tag: "down", ...baseOf(s) },
    effects: [withdraw(s)],
  }),
  "healthy.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "healthy.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "healthy.owner_exception_revoked.disabled": disableOnRevocation,
  "healthy.owner_exception_revoked.healthy": (s) => ({ state: { ...s, exceptionEnabled: false }, effects: [] }),

  "rate_limited.window_reset.healthy": (s) => ({ state: { tag: "healthy", ...baseOf(s) }, effects: [] }),
  "rate_limited.sustained_errors.down": (s) => ({ state: { tag: "down", ...baseOf(s) }, effects: [] }),
  "rate_limited.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "rate_limited.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "rate_limited.owner_exception_revoked.disabled": disableOnRevocation,
  "rate_limited.owner_exception_revoked.rate_limited": (s) => ({
    state: { ...s, exceptionEnabled: false },
    effects: [],
  }),

  "down.probe_succeeded.recovering": (s) => ({ state: { tag: "recovering", ...baseOf(s) }, effects: [] }),
  "down.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "down.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "down.owner_exception_revoked.disabled": disableOnRevocation,
  "down.owner_exception_revoked.down": (s) => ({ state: { ...s, exceptionEnabled: false }, effects: [] }),

  "recovering.ramp_passed.healthy": (s) => ({ state: { tag: "healthy", ...baseOf(s) }, effects: [] }),
  "recovering.probe_failed.down": (s) => ({ state: { tag: "down", ...baseOf(s) }, effects: [] }),
  "recovering.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "recovering.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "recovering.owner_exception_revoked.disabled": disableOnRevocation,
  "recovering.owner_exception_revoked.recovering": (s) => ({ state: { ...s, exceptionEnabled: false }, effects: [] }),

  "degraded_incompatible.adapter_or_pin_promoted_self_test_passed.healthy": (s, e) => ({
    state: { tag: "healthy", ...promotedTupleBase(s, e.tuple) },
    effects: [],
  }),
  "degraded_incompatible.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "degraded_incompatible.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "degraded_incompatible.owner_exception_revoked.disabled": disableOnRevocation,
  "degraded_incompatible.owner_exception_revoked.degraded_incompatible": (s) => ({
    state: { ...s, exceptionEnabled: false },
    effects: [],
  }),

  "degraded_behaviour.fix_or_pin_promoted_evals_passed.healthy": (s, e) => ({
    state: { tag: "healthy", ...promotedTupleBase(s, e.tuple) },
    effects: [],
  }),
  "degraded_behaviour.cred_probe_failed.disabled": (s, e) => disableOnProbeFailure(s, e.probe ?? "failed"),
  "degraded_behaviour.image_promoted_probe_failed.disabled": (s) => disableOnProbeFailure(s, "failed"),
  "degraded_behaviour.owner_exception_revoked.disabled": disableOnRevocation,
  "degraded_behaviour.owner_exception_revoked.degraded_behaviour": (s) => ({
    state: { ...s, exceptionEnabled: false },
    effects: [],
  }),

  "disabled.cred_probe_failed.disabled": (s, e) => ({
    state: { ...s, probe: e.probe ?? "failed" },
    effects: [],
  }),
  "disabled.image_promoted_probe_failed.disabled": (s) => ({
    state: { ...s, probe: "failed" },
    effects: [],
  }),
  "disabled.owner_exception_revoked.disabled": (s) => ({
    state: { ...s, exceptionEnabled: false },
    effects: [],
  }),
  "disabled.self_test_failed.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, selfTest: "failed" } },
    effects: [],
  }),
  "disabled.adapter_or_pin_promoted_self_test_passed.disabled": (s, e) => ({
    state: {
      ...s,
      ...promotedTupleBase(s, e.tuple),
      checks: { ...s.checks, selfTest: "passed" },
    },
    effects: [],
  }),
  "disabled.fix_or_pin_promoted_evals_passed.disabled": (s, e) => ({
    state: {
      ...s,
      ...promotedTupleBase(s, e.tuple),
      checks: { ...s.checks, behaviour: "ok" },
    },
    effects: [],
  }),
  "disabled.window_reset.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, rateLimited: false } },
    effects: [],
  }),
  "disabled.sustained_errors.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, rateLimited: false, outage: "down" } },
    effects: [],
  }),
  "disabled.probe_succeeded.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, outage: "recovering" } },
    effects: [],
  }),
  "disabled.ramp_passed.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, outage: "none" } },
    effects: [],
  }),
  "disabled.probe_failed.disabled": (s) => ({
    state: { ...s, checks: { ...s.checks, outage: "down" } },
    effects: [],
  }),
  "disabled.cred_probe_passed.healthy": (s) => ({
    state: { tag: "healthy", ...baseOf(s), probe: "isolated" },
    effects: [],
  }),
  "disabled.owner_exception_enabled.healthy": (s) => ({
    state: { tag: "healthy", ...baseOf(s), exceptionEnabled: true },
    effects: [],
  }),
};

const leaves = <K extends ProviderHealthTransitionId>(
  id: K,
  state: ProviderHealthState,
): state is Extract<ProviderHealthState, { readonly tag: K extends `${infer F}.${string}.${string}` ? F : never }> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends ProviderHealthTransitionId>(
  id: K,
  event: ProviderHealthEvent,
): event is Extract<ProviderHealthEvent, { readonly type: K extends `${string}.${infer E}.${string}` ? E : never }> =>
  id.split(".")[1] === event.type;

function fire<K extends ProviderHealthTransitionId>(
  id: K,
  state: ProviderHealthState,
  event: ProviderHealthEvent,
): Step<ProviderHealthState, ProviderHealthEffect> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

function guards(state: ProviderHealthState, event: ProviderHealthEvent): (g: ProviderHealthGuard) => boolean {
  return (g) => {
    switch (g) {
      case "new_tuple":
        return (
          state.tag !== "unregistered" &&
          event.type === "adapter_registered" &&
          !sameProbeTuple(state.tuple, event.tuple)
        );
      case "probe_eligible": {
        if (state.tag !== "unverified" || event.type !== "self_test_and_probe_passed") return false;
        const exception = (event.exceptionEnabled ?? state.exceptionEnabled) === true;
        return event.probe === "isolated" || (event.probe === "readable_compensated" && exception);
      }
      case "relying_on_exception":
        return state.tag !== "unregistered" && state.tag !== "disabled" && state.probe === "readable_compensated";
      case "self_test_outstanding":
        return state.tag === "disabled" && state.checks.selfTest !== "passed";
      case "behaviour_outstanding":
        return state.tag === "disabled" && state.checks.behaviour === "degraded";
      case "window_outstanding":
        return state.tag === "disabled" && state.checks.rateLimited;
      case "outage_down":
        return state.tag === "disabled" && state.checks.outage === "down";
      case "outage_recovering":
        return state.tag === "disabled" && state.checks.outage === "recovering";
      case "probe_isolated_and_checks_clear":
        return (
          state.tag === "disabled" &&
          event.type === "cred_probe_passed" &&
          event.probe === "isolated" &&
          checksClear(state.checks)
        );
      case "probe_readable_compensated_and_checks_clear":
        return (
          state.tag === "disabled" &&
          event.type === "owner_exception_enabled" &&
          state.probe === "readable_compensated" &&
          checksClear(state.checks)
        );
    }
  };
}

/** Validates the event's tuple arguments and detects completions belonging to a superseded tuple. */
function checkEventTuple(
  state: ProviderHealthState,
  event: ProviderHealthEvent,
): "ok" | "invalid_transition" | "late_completion" {
  switch (event.type) {
    case "adapter_registered":
      return isProbeTuple(event.tuple) ? "ok" : "invalid_transition";
    case "owner_exception_enabled":
    case "owner_exception_revoked":
      return "ok";
    case "self_test_and_probe_passed":
    case "cred_probe_passed":
      if (!isProbeTuple(event.tuple) || !isVerdict(event.probe)) return "invalid_transition";
      return state.tag !== "unregistered" && !sameProbeTuple(state.tuple, event.tuple) ? "late_completion" : "ok";
    case "self_test_failed":
    case "cli_changed_self_test_failed":
    case "drift_correlated":
    case "cred_probe_failed":
    case "image_promoted_probe_failed":
      if (!isProbeTuple(event.tuple)) return "invalid_transition";
      if (
        event.type === "cred_probe_failed" &&
        event.probe !== undefined &&
        event.probe !== "failed" &&
        event.probe !== "readable_compensated"
      ) {
        return "invalid_transition";
      }
      return state.tag !== "unregistered" && !sameProbeTuple(state.tuple, event.tuple) ? "late_completion" : "ok";
    case "adapter_or_pin_promoted_self_test_passed":
    case "fix_or_pin_promoted_evals_passed":
      if (!isProbeTuple(event.tuple)) return "invalid_transition";
      if (event.expectedPriorTuple !== undefined) {
        if (!isProbeTuple(event.expectedPriorTuple)) return "invalid_transition";
        if (state.tag !== "unregistered" && !sameProbeTuple(state.tuple, event.expectedPriorTuple)) {
          return "late_completion";
        }
      }
      return "ok";
    case "limit_burst":
    case "circuit_open":
    case "window_reset":
    case "sustained_errors":
    case "probe_succeeded":
    case "ramp_passed":
    case "probe_failed":
      if (event.tuple === undefined) return "ok";
      if (!isProbeTuple(event.tuple)) return "invalid_transition";
      return state.tag !== "unregistered" && !sameProbeTuple(state.tuple, event.tuple) ? "late_completion" : "ok";
  }
}

function isValidChecks(checks: unknown): checks is ProviderHealthChecks {
  if (!isRecord(checks)) return false;
  return (
    "selfTest" in checks &&
    (checks.selfTest === "unverified" || checks.selfTest === "passed" || checks.selfTest === "failed") &&
    "behaviour" in checks &&
    (checks.behaviour === "ok" || checks.behaviour === "degraded") &&
    "rateLimited" in checks &&
    typeof checks.rateLimited === "boolean" &&
    "outage" in checks &&
    (checks.outage === "none" || checks.outage === "down" || checks.outage === "recovering")
  );
}

function isValidHealthState(state: ProviderHealthState): boolean {
  if (!isRecord(state) || !isText(state.provider) || !isText(state.machineId)) return false;
  if (state.tag === "unregistered") return true;
  if (
    !isProbeTuple(state.tuple) ||
    typeof state.exceptionEnabled !== "boolean" ||
    (state.probe !== "unprobed" && !isVerdict(state.probe))
  ) {
    return false;
  }
  return state.tag !== "disabled" || isValidChecks(state.checks);
}

export const providerHealthTransition: Transition<
  ProviderHealthState,
  ProviderHealthEvent,
  ProviderHealthEffect,
  ProviderHealthRejection
> = (state, event) => {
  if (!isValidHealthState(state) || !isRecord(event)) {
    return err({ rejected: "invalid_transition", state, event });
  }
  const tupleStatus = checkEventTuple(state, event);
  if (tupleStatus !== "ok") return err({ rejected: tupleStatus, state, event });

  const hit = providerHealthStep(state.tag, event.type, guards(state, event));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok(fire(hit.id, state, event));
};

const REVOCATION_OR_DISABLE_FIRST: ReadonlySet<ProviderHealthEvent["type"]> = new Set([
  "cred_probe_failed",
  "image_promoted_probe_failed",
  "owner_exception_revoked",
]);

/**
 * Applies a batch of provider health events in deterministic safety order: effective revocations and probe
 * failures always run before any window reset, ramp or promotion pass in the same batch.
 */
export function applyProviderHealthEvents(
  state: ProviderHealthState,
  events: readonly ProviderHealthEvent[],
): Result<
  { readonly state: ProviderHealthState; readonly effects: readonly ProviderHealthEffect[] },
  {
    readonly rejected: ProviderHealthRejection;
    readonly state: ProviderHealthState;
    readonly event: ProviderHealthEvent;
  }
> {
  const ordered = [
    ...events.filter((e) => REVOCATION_OR_DISABLE_FIRST.has(e.type)),
    ...events.filter((e) => !REVOCATION_OR_DISABLE_FIRST.has(e.type)),
  ];
  let current = state;
  const effects: ProviderHealthEffect[] = [];
  for (const event of ordered) {
    const step = providerHealthTransition(current, event);
    if (!step.ok) return step;
    current = step.value.state;
    effects.push(...step.value.effects);
  }
  return ok({ state: current, effects });
}
