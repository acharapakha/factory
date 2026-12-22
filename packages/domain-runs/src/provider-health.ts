// Provider adapter health per provider and machine, derived from orthogonal facts with event freshness.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result, type Transition } from "@acharapakha/factory-kernel";
import { type CredentialProbeVerdict, isProbeTuple, type ProbeTuple, sameProbeTuple } from "./credential-probe.ts";
import type { Each, Step } from "./machine.ts";
import {
  type ProviderHealthGuard,
  type ProviderHealthTag,
  providerHealthStep,
} from "./machines/provider_health.generated.ts";

/** Independent health, freshness, authorization, containment, fencing, outage and limit facts. */
export interface ProviderHealthFacts {
  readonly selfTest: "unverified" | "passed" | "failed";
  readonly behaviour: "ok" | "degraded";
  readonly probe: "unprobed" | CredentialProbeVerdict;
  readonly probeGeneration: number;
  readonly exceptionEnabled: boolean;
  readonly authRevision: number;
  readonly authRevokedLive: boolean;
  readonly rateLimited: boolean;
  readonly windowGeneration: number;
  readonly outage: "none" | "down" | "recovering";
  readonly contained: boolean;
  readonly fenced: boolean;
  readonly liveExceptionSession: boolean;
}

interface RegisteredBase extends ProviderHealthFacts {
  readonly provider: Id;
  readonly machineId: Id;
  readonly tuple: ProbeTuple;
}

type RegisteredTag = Exclude<ProviderHealthTag, "unregistered">;
type RegisteredHealthState = Each<RegisteredTag, RegisteredBase>;

export type ProviderHealthState =
  { readonly tag: "unregistered"; readonly provider: Id; readonly machineId: Id } | RegisteredHealthState;

export type ProviderHealthEvent =
  | {
      readonly type: "adapter_registered";
      readonly tuple: ProbeTuple;
      readonly exceptionEnabled?: boolean;
      readonly authRevision?: number;
    }
  | {
      readonly type: "self_test_and_probe_passed";
      readonly tuple: ProbeTuple;
      readonly probe: CredentialProbeVerdict;
      readonly probeGeneration: number;
      readonly exceptionEnabled?: boolean;
    }
  | { readonly type: "self_test_failed"; readonly tuple: ProbeTuple }
  | { readonly type: "cli_changed_self_test_failed"; readonly tuple: ProbeTuple }
  | { readonly type: "drift_correlated"; readonly tuple: ProbeTuple }
  | {
      readonly type: "cred_probe_failed";
      readonly tuple: ProbeTuple;
      readonly probeGeneration: number;
      readonly probe?: "failed" | "readable_compensated";
    }
  | { readonly type: "image_promoted_probe_failed"; readonly tuple: ProbeTuple; readonly probeGeneration: number }
  | {
      readonly type: "cred_probe_passed";
      readonly tuple: ProbeTuple;
      readonly probe: CredentialProbeVerdict;
      readonly probeGeneration: number;
    }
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
  | { readonly type: "limit_burst"; readonly windowGeneration: number; readonly tuple?: ProbeTuple }
  | { readonly type: "circuit_open"; readonly tuple?: ProbeTuple }
  | { readonly type: "window_reset"; readonly windowGeneration: number; readonly tuple?: ProbeTuple }
  | { readonly type: "sustained_errors"; readonly tuple?: ProbeTuple }
  | { readonly type: "probe_succeeded"; readonly tuple?: ProbeTuple }
  | { readonly type: "ramp_passed"; readonly tuple?: ProbeTuple }
  | { readonly type: "probe_failed"; readonly tuple?: ProbeTuple }
  | { readonly type: "owner_exception_enabled"; readonly authRevision: number }
  | { readonly type: "owner_exception_revoked"; readonly authRevision: number; readonly live?: boolean };

export type ProviderHealthEffect =
  | { readonly type: "withdraw_selection"; readonly provider: Id; readonly machineId: Id }
  | { readonly type: "contain_provider"; readonly provider: Id; readonly machineId: Id; readonly reason: "contained" }
  | { readonly type: "fence_affected_runs"; readonly provider: Id; readonly machineId: Id; readonly reason: "revoked" };

/** `late_completion`: an event for an older tuple, probe generation, auth revision or window generation. */
export type ProviderHealthRejection = "invalid_transition" | "late_completion";

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
const isNonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isPosInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const isVerdict = (v: unknown): v is CredentialProbeVerdict =>
  v === "isolated" || v === "readable_compensated" || v === "failed";

/** Opens provider health tracking in `unregistered` for `(provider, machineId)`. */
export function createProviderHealth(provider: Id, machineId: Id): ProviderHealthState {
  if (!isText(provider) || !isText(machineId)) {
    throw new RangeError("provider health requires non-empty provider and machineId");
  }
  return { tag: "unregistered", provider, machineId };
}

/** Whether probe evidence is explicitly ineligible (failed or readable without a live owner exception). */
function isProbeIneligible(facts: ProviderHealthFacts): boolean {
  return facts.probe === "failed" || (facts.probe === "readable_compensated" && !facts.exceptionEnabled);
}

/** Derives the registered provider health tag from all independent facts. */
export function deriveProviderHealthTag(facts: ProviderHealthFacts): RegisteredTag {
  if (isProbeIneligible(facts)) return "disabled";
  if (facts.selfTest === "failed") return "degraded_incompatible";
  if (facts.selfTest === "unverified" || facts.probe === "unprobed") return "unverified";
  if (facts.behaviour === "degraded") return "degraded_behaviour";
  if (facts.outage === "down") return "down";
  if (facts.outage === "recovering") return "recovering";
  if (facts.rateLimited) return "rate_limited";
  return "healthy";
}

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

function factsOf(s: RegisteredBase): ProviderHealthFacts {
  return {
    selfTest: s.selfTest,
    behaviour: s.behaviour,
    probe: s.probe,
    probeGeneration: s.probeGeneration,
    exceptionEnabled: s.exceptionEnabled,
    authRevision: s.authRevision,
    authRevokedLive: s.authRevokedLive,
    rateLimited: s.rateLimited,
    windowGeneration: s.windowGeneration,
    outage: s.outage,
    contained: s.contained,
    fenced: s.fenced,
    liveExceptionSession: s.liveExceptionSession,
  };
}

/** Marks live exception sessions open whenever a transition enters healthy under readable_compensated. */
function withLiveSession(facts: ProviderHealthFacts): ProviderHealthFacts {
  return deriveProviderHealthTag(facts) === "healthy" && facts.probe === "readable_compensated"
    ? { ...facts, fenced: false, liveExceptionSession: true }
    : facts;
}

interface ComputedNext {
  readonly tuple: ProbeTuple;
  readonly facts: ProviderHealthFacts;
  readonly effects: readonly ProviderHealthEffect[];
}

/** Computes the next orthogonal facts and effects for an event accepted by `state`. */
function computeNext(state: ProviderHealthState, event: ProviderHealthEvent): ComputedNext {
  if (event.type === "adapter_registered") {
    const initial = state.tag === "unregistered";
    const updatesAuth = !initial && event.authRevision !== undefined && event.authRevision > state.authRevision;
    return {
      tuple: copyTuple(event.tuple),
      facts: {
        selfTest: "unverified",
        behaviour: "ok",
        probe: "unprobed",
        probeGeneration: initial ? 0 : state.probeGeneration,
        exceptionEnabled: initial || updatesAuth ? event.exceptionEnabled === true : state.exceptionEnabled,
        authRevision: initial
          ? (event.authRevision ?? 0)
          : updatesAuth && event.authRevision !== undefined
            ? event.authRevision
            : state.authRevision,
        authRevokedLive: initial || updatesAuth ? false : state.authRevokedLive,
        rateLimited: initial ? false : state.rateLimited,
        windowGeneration: initial ? 0 : state.windowGeneration,
        outage: "none",
        contained: false,
        fenced: initial ? false : state.fenced,
        liveExceptionSession: initial ? false : state.liveExceptionSession,
      },
      effects: state.tag === "healthy" ? [withdraw(state)] : [],
    };
  }
  if (state.tag === "unregistered") throw new Error(`event ${event.type} cannot apply in unregistered`);

  const prev = factsOf(state);
  const tuple = state.tuple;
  const withdrawIfHealthy = state.tag === "healthy" ? [withdraw(state)] : [];

  switch (event.type) {
    case "self_test_and_probe_passed": {
      const isFailed = event.probe === "failed";
      const facts = withLiveSession({
        ...prev,
        selfTest: "passed",
        probe: event.probe,
        probeGeneration: event.probeGeneration,
        contained: isFailed,
        liveExceptionSession: isFailed ? false : prev.liveExceptionSession,
      });
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled" && deriveProviderHealthTag(facts) === "disabled") effects.push(withdraw(state));
      if (isFailed && !prev.contained) effects.push(contain(state));
      return { tuple, facts, effects };
    }
    case "self_test_failed":
      return { tuple, facts: { ...prev, selfTest: "failed" }, effects: [] };
    case "cli_changed_self_test_failed":
      return { tuple, facts: { ...prev, selfTest: "failed" }, effects: withdrawIfHealthy };
    case "drift_correlated":
      return { tuple, facts: { ...prev, behaviour: "degraded" }, effects: withdrawIfHealthy };
    case "limit_burst":
      return {
        tuple,
        facts: { ...prev, rateLimited: true, windowGeneration: event.windowGeneration },
        effects: withdrawIfHealthy,
      };
    case "circuit_open":
      return { tuple, facts: { ...prev, outage: "down" }, effects: withdrawIfHealthy };
    case "window_reset":
      return { tuple, facts: withLiveSession({ ...prev, rateLimited: false }), effects: [] };
    case "sustained_errors":
    case "probe_failed":
      return { tuple, facts: { ...prev, outage: "down" }, effects: [] };
    case "probe_succeeded":
      return { tuple, facts: { ...prev, outage: "recovering" }, effects: [] };
    case "ramp_passed":
      return { tuple, facts: withLiveSession({ ...prev, outage: "none" }), effects: [] };
    case "adapter_or_pin_promoted_self_test_passed":
    case "fix_or_pin_promoted_evals_passed": {
      const changed = !sameProbeTuple(state.tuple, event.tuple);
      const cleared =
        event.type === "adapter_or_pin_promoted_self_test_passed"
          ? { selfTest: "passed" as const }
          : { behaviour: "ok" as const };
      return {
        tuple: copyTuple(event.tuple),
        facts: withLiveSession({
          ...prev,
          ...cleared,
          probe: changed ? "unprobed" : prev.probe,
          contained: changed ? false : prev.contained,
        }),
        effects: [],
      };
    }
    case "cred_probe_failed":
    case "image_promoted_probe_failed": {
      const incoming = event.type === "image_promoted_probe_failed" ? "failed" : (event.probe ?? "failed");
      const isGenuineFailure = incoming === "failed";
      const nextProbe: ProviderHealthFacts["probe"] = isGenuineFailure
        ? "failed"
        : prev.probe === "failed"
          ? "failed"
          : "readable_compensated";
      const facts: ProviderHealthFacts = {
        ...prev,
        probe: nextProbe,
        probeGeneration: event.probeGeneration,
        contained: prev.contained || isGenuineFailure,
        liveExceptionSession: isGenuineFailure ? false : prev.liveExceptionSession,
      };
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled") effects.push(withdraw(state));
      if (isGenuineFailure && !prev.contained) effects.push(contain(state));
      return { tuple, facts, effects };
    }
    case "cred_probe_passed": {
      const facts = withLiveSession({
        ...prev,
        probe: event.probe,
        probeGeneration: event.probeGeneration,
        contained: false,
      });
      const effects =
        state.tag !== "disabled" && deriveProviderHealthTag(facts) === "disabled" ? [withdraw(state)] : [];
      return { tuple, facts, effects };
    }
    case "owner_exception_enabled":
      return {
        tuple,
        facts: withLiveSession({
          ...prev,
          exceptionEnabled: true,
          authRevision: event.authRevision,
          authRevokedLive: false,
          fenced: false,
        }),
        effects: [],
      };
    case "owner_exception_revoked": {
      const wasRelying = prev.probe === "readable_compensated" || prev.liveExceptionSession;
      const needsFence = wasRelying && event.live === true && !prev.fenced;
      const facts: ProviderHealthFacts = {
        ...prev,
        exceptionEnabled: false,
        authRevision: event.authRevision,
        authRevokedLive: event.live === true,
        fenced: prev.fenced || (wasRelying && event.live === true),
        liveExceptionSession: needsFence ? false : prev.liveExceptionSession,
      };
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled" && deriveProviderHealthTag(facts) === "disabled") effects.push(withdraw(state));
      if (needsFence) effects.push(fenceLive(state));
      return { tuple, facts, effects };
    }
  }
}

function guards(
  state: ProviderHealthState,
  event: ProviderHealthEvent,
  next: ComputedNext,
): (g: ProviderHealthGuard) => boolean {
  return (g) => {
    if (state.tag === "unregistered") return false;
    switch (g) {
      case "new_tuple":
        return event.type === "adapter_registered" && !sameProbeTuple(state.tuple, event.tuple);
      case "probe_ineligible":
        return isProbeIneligible(next.facts);
      case "probe_unprobed":
        return next.facts.probe === "unprobed";
      case "relying_on_exception":
        return state.probe === "readable_compensated";
      case "self_test_outstanding":
        return state.selfTest !== "passed";
      case "self_test_outstanding_new_tuple":
        return (
          state.selfTest !== "passed" &&
          event.type === "adapter_or_pin_promoted_self_test_passed" &&
          !sameProbeTuple(state.tuple, event.tuple)
        );
      case "self_test_failed_outstanding":
        return next.facts.selfTest === "failed";
      case "self_test_unverified":
        return next.facts.selfTest === "unverified";
      case "behaviour_outstanding":
        return next.facts.behaviour === "degraded" || (state.tag === "disabled" && state.behaviour === "degraded");
      case "behaviour_outstanding_new_tuple_self_test_failed":
        return (
          state.behaviour === "degraded" &&
          state.selfTest === "failed" &&
          event.type === "fix_or_pin_promoted_evals_passed" &&
          !sameProbeTuple(state.tuple, event.tuple)
        );
      case "behaviour_outstanding_new_tuple":
        return (
          state.behaviour === "degraded" &&
          event.type === "fix_or_pin_promoted_evals_passed" &&
          !sameProbeTuple(state.tuple, event.tuple)
        );
      case "window_outstanding":
        return next.facts.rateLimited || (event.type === "window_reset" && state.rateLimited);
      case "outage_down":
        return next.facts.outage === "down" || (event.type === "probe_succeeded" && state.outage === "down");
      case "outage_recovering":
        return (
          next.facts.outage === "recovering" ||
          ((event.type === "ramp_passed" || event.type === "probe_failed") && state.outage === "recovering")
        );
    }
  };
}

type FreshnessVerdict = "fresh" | "repeat" | "late_completion" | "invalid_transition";

/** Compares a positive monotonic counter against `current` with a predicate for exact repeats at equality. */
function checkMonotonic(incoming: unknown, current: number, onEqual: () => FreshnessVerdict): FreshnessVerdict {
  if (!isPosInt(incoming)) return "invalid_transition";
  if (incoming < current) return "late_completion";
  return incoming === current ? onEqual() : "fresh";
}

/** Validates arguments and classifies every event as fresh, exact repeat, stale (`late_completion`), or invalid. */
function classifyFreshness(state: ProviderHealthState, event: ProviderHealthEvent): FreshnessVerdict {
  if (event.type === "adapter_registered") {
    if (!isProbeTuple(event.tuple) || (event.authRevision !== undefined && !isNonNegInt(event.authRevision))) {
      return "invalid_transition";
    }
    if (state.tag === "unregistered") return "fresh";
    if (event.authRevision !== undefined && event.authRevision < state.authRevision) return "late_completion";
    if (
      event.authRevision !== undefined &&
      event.authRevision === state.authRevision &&
      event.exceptionEnabled !== undefined &&
      event.exceptionEnabled !== state.exceptionEnabled
    ) {
      return "invalid_transition";
    }
    return "fresh";
  }
  if (state.tag === "unregistered") return "invalid_transition";

  switch (event.type) {
    case "owner_exception_enabled":
      return checkMonotonic(event.authRevision, state.authRevision, () =>
        state.exceptionEnabled ? "repeat" : "invalid_transition",
      );
    case "owner_exception_revoked":
      return checkMonotonic(event.authRevision, state.authRevision, () =>
        !state.exceptionEnabled && Boolean(event.live) === state.authRevokedLive ? "repeat" : "invalid_transition",
      );
    case "limit_burst":
      if (event.tuple !== undefined && !isProbeTuple(event.tuple)) return "invalid_transition";
      return checkMonotonic(event.windowGeneration, state.windowGeneration, () =>
        state.rateLimited ? "repeat" : "late_completion",
      );
    case "window_reset":
      if ((event.tuple !== undefined && !isProbeTuple(event.tuple)) || !isPosInt(event.windowGeneration)) {
        return "invalid_transition";
      }
      if (event.windowGeneration < state.windowGeneration) return "late_completion";
      if (event.windowGeneration > state.windowGeneration) return "invalid_transition";
      return state.rateLimited ? "fresh" : "repeat";
    case "self_test_and_probe_passed":
    case "cred_probe_passed":
    case "cred_probe_failed":
    case "image_promoted_probe_failed": {
      if (!isProbeTuple(event.tuple)) return "invalid_transition";
      if (event.type === "self_test_and_probe_passed" && !isVerdict(event.probe)) return "invalid_transition";
      if (event.type === "cred_probe_passed" && event.probe !== "isolated" && event.probe !== "readable_compensated") {
        return "invalid_transition";
      }
      if (
        event.type === "cred_probe_failed" &&
        event.probe !== undefined &&
        event.probe !== "failed" &&
        event.probe !== "readable_compensated"
      ) {
        return "invalid_transition";
      }
      if (!sameProbeTuple(state.tuple, event.tuple))
        return isPosInt(event.probeGeneration) ? "late_completion" : "invalid_transition";
      return checkMonotonic(event.probeGeneration, state.probeGeneration, () => {
        if (state.probe === "unprobed") return "late_completion";
        if (event.type === "self_test_and_probe_passed") {
          if (state.probe !== event.probe) return "invalid_transition";
          return state.selfTest === "passed" ? "repeat" : state.selfTest === "unverified" ? "fresh" : "late_completion";
        }
        if (event.type === "cred_probe_passed") return state.probe === event.probe ? "repeat" : "invalid_transition";
        const incoming = event.type === "image_promoted_probe_failed" ? "failed" : (event.probe ?? "failed");
        if (incoming === "failed") return state.probe === "failed" ? "repeat" : "invalid_transition";
        return (state.probe === "readable_compensated" || state.probe === "failed") && !state.exceptionEnabled
          ? "repeat"
          : "invalid_transition";
      });
    }
    case "self_test_failed":
    case "cli_changed_self_test_failed":
    case "drift_correlated":
      return !isProbeTuple(event.tuple)
        ? "invalid_transition"
        : sameProbeTuple(state.tuple, event.tuple)
          ? "fresh"
          : "late_completion";
    case "adapter_or_pin_promoted_self_test_passed":
    case "fix_or_pin_promoted_evals_passed":
      if (!isProbeTuple(event.tuple)) return "invalid_transition";
      if (event.expectedPriorTuple === undefined) return "fresh";
      return !isProbeTuple(event.expectedPriorTuple)
        ? "invalid_transition"
        : sameProbeTuple(state.tuple, event.expectedPriorTuple)
          ? "fresh"
          : "late_completion";
    case "circuit_open":
    case "sustained_errors":
    case "probe_succeeded":
    case "ramp_passed":
    case "probe_failed":
      if (event.tuple === undefined) return "fresh";
      return !isProbeTuple(event.tuple)
        ? "invalid_transition"
        : sameProbeTuple(state.tuple, event.tuple)
          ? "fresh"
          : "late_completion";
  }
}

function isValidHealthState(state: ProviderHealthState): boolean {
  if (!isRecord(state) || !isText(state.provider) || !isText(state.machineId)) return false;
  if (state.tag === "unregistered") return true;
  if (
    !isProbeTuple(state.tuple) ||
    (state.selfTest !== "unverified" && state.selfTest !== "passed" && state.selfTest !== "failed") ||
    (state.behaviour !== "ok" && state.behaviour !== "degraded") ||
    (state.probe !== "unprobed" && !isVerdict(state.probe)) ||
    !isNonNegInt(state.probeGeneration) ||
    typeof state.exceptionEnabled !== "boolean" ||
    !isNonNegInt(state.authRevision) ||
    typeof state.authRevokedLive !== "boolean" ||
    typeof state.rateLimited !== "boolean" ||
    !isNonNegInt(state.windowGeneration) ||
    (state.outage !== "none" && state.outage !== "down" && state.outage !== "recovering") ||
    typeof state.contained !== "boolean" ||
    typeof state.fenced !== "boolean" ||
    typeof state.liveExceptionSession !== "boolean"
  ) {
    return false;
  }
  return state.tag === deriveProviderHealthTag(state);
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
  const freshness = classifyFreshness(state, event);
  if (freshness === "repeat") return ok({ state, effects: [] });
  if (freshness !== "fresh") return err({ rejected: freshness, state, event });

  const next = computeNext(state, event);
  const hit = providerHealthStep(state.tag, event.type, guards(state, event, next));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });

  const nextState: RegisteredHealthState = {
    tag: deriveProviderHealthTag(next.facts),
    provider: state.provider,
    machineId: state.machineId,
    tuple: next.tuple,
    ...next.facts,
  };
  if (nextState.tag !== hit.to) {
    throw new Error(`provider_health table expected ${hit.to} on ${hit.id}, derived ${nextState.tag}`);
  }
  const step: Step<ProviderHealthState, ProviderHealthEffect> = { state: nextState, effects: next.effects };
  return ok(step);
};

const REVOCATION_OR_DISABLE_FIRST: ReadonlySet<ProviderHealthEvent["type"]> = new Set([
  "cred_probe_failed",
  "image_promoted_probe_failed",
  "owner_exception_revoked",
]);

/** Authority-granting or tuple-changing events that later revocations/failures in a batch must never jump behind. */
const AUTHORITY_BARRIER: ReadonlySet<ProviderHealthEvent["type"]> = new Set([
  "adapter_registered",
  "owner_exception_enabled",
  "cred_probe_passed",
]);

/** Orders a batch so revocations and probe failures precede reset, ramp or completion events within each segment. */
function orderBatch(events: readonly ProviderHealthEvent[]): ProviderHealthEvent[] {
  const ordered: ProviderHealthEvent[] = [];
  let i = 0;
  while (i < events.length) {
    const first = events[i];
    if (first === undefined) break;
    if (AUTHORITY_BARRIER.has(first.type)) {
      ordered.push(first);
      i++;
    }
    const segment: ProviderHealthEvent[] = [];
    while (i < events.length) {
      const current = events[i];
      if (current === undefined || AUTHORITY_BARRIER.has(current.type)) break;
      segment.push(current);
      i++;
    }
    for (const e of segment) if (REVOCATION_OR_DISABLE_FIRST.has(e.type)) ordered.push(e);
    for (const e of segment) if (!REVOCATION_OR_DISABLE_FIRST.has(e.type)) ordered.push(e);
  }
  return ordered;
}

/**
 * Applies a batch of provider health events atomically: stale events are dropped first, then remaining events
 * run in safety order; either all apply with all their effects, or none applies and the original state is returned.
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
  if (!isValidHealthState(state)) {
    const first = events[0];
    if (first !== undefined) return err({ rejected: "invalid_transition", state, event: first });
  }
  const fresh: ProviderHealthEvent[] = [];
  for (const event of events) {
    if (isRecord(event) && classifyFreshness(state, event) === "late_completion") continue;
    fresh.push(event);
  }
  let current = state;
  const effects: ProviderHealthEffect[] = [];
  for (const event of orderBatch(fresh)) {
    const step = providerHealthTransition(current, event);
    if (!step.ok) {
      if (step.error.rejected === "late_completion") continue;
      return err({ rejected: step.error.rejected, state, event });
    }
    current = step.value.state;
    effects.push(...step.value.effects);
  }
  return ok({ state: current, effects });
}
