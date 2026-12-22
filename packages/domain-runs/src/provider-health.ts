// Provider adapter health per provider and machine, derived from orthogonal facts.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result, type Transition } from "@acharapakha/factory-kernel";
import { type CredentialProbeVerdict, isProbeTuple, type ProbeTuple, sameProbeTuple } from "./credential-probe.ts";
import type { Each, Step } from "./machine.ts";
import {
  type ProviderHealthGuard,
  type ProviderHealthTag,
  providerHealthStep,
} from "./machines/provider_health.generated.ts";

/** Independent health, authorization, containment, fencing, outage and limit facts for one registered tuple. */
export interface ProviderHealthFacts {
  readonly selfTest: "unverified" | "passed" | "failed";
  readonly behaviour: "ok" | "degraded";
  readonly probe: "unprobed" | CredentialProbeVerdict;
  readonly exceptionEnabled: boolean;
  readonly rateLimited: boolean;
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
    exceptionEnabled: s.exceptionEnabled,
    rateLimited: s.rateLimited,
    outage: s.outage,
    contained: s.contained,
    fenced: s.fenced,
    liveExceptionSession: s.liveExceptionSession,
  };
}

/** Marks live exception sessions open whenever a transition enters healthy under readable_compensated. */
function withLiveSession(facts: ProviderHealthFacts): ProviderHealthFacts {
  if (deriveProviderHealthTag(facts) === "healthy" && facts.probe === "readable_compensated") {
    return { ...facts, fenced: false, liveExceptionSession: true };
  }
  return facts;
}

function makeRegistered(
  provider: Id,
  machineId: Id,
  tuple: ProbeTuple,
  facts: ProviderHealthFacts,
): RegisteredHealthState {
  return { tag: deriveProviderHealthTag(facts), provider, machineId, tuple, ...facts };
}

interface ComputedNext {
  readonly tuple: ProbeTuple;
  readonly facts: ProviderHealthFacts;
  readonly effects: readonly ProviderHealthEffect[];
}

/** Computes the next orthogonal facts and effects for an event accepted by `state`. */
function computeNext(state: ProviderHealthState, event: ProviderHealthEvent): ComputedNext {
  if (event.type === "adapter_registered") {
    return {
      tuple: copyTuple(event.tuple),
      facts: {
        selfTest: "unverified",
        behaviour: "ok",
        probe: "unprobed",
        exceptionEnabled: event.exceptionEnabled === true,
        rateLimited: false,
        outage: "none",
        contained: false,
        fenced: false,
        liveExceptionSession: false,
      },
      effects: state.tag === "healthy" ? [withdraw(state)] : [],
    };
  }
  if (state.tag === "unregistered") {
    throw new Error(`event ${event.type} cannot apply in unregistered`);
  }

  const prev = factsOf(state);
  const tuple = state.tuple;

  switch (event.type) {
    case "self_test_and_probe_passed": {
      // Current state authorization is authoritative over any completion snapshot.
      const isFailed = event.probe === "failed";
      const needsContain = isFailed && !prev.contained;
      const facts = withLiveSession({
        ...prev,
        selfTest: "passed",
        probe: event.probe,
        contained: isFailed,
        liveExceptionSession: isFailed ? false : prev.liveExceptionSession,
      });
      const nextTag = deriveProviderHealthTag(facts);
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled" && nextTag === "disabled") effects.push(withdraw(state));
      if (needsContain) effects.push(contain(state));
      return { tuple, facts, effects };
    }
    case "self_test_failed":
      return { tuple, facts: { ...prev, selfTest: "failed" }, effects: [] };
    case "cli_changed_self_test_failed":
      return {
        tuple,
        facts: { ...prev, selfTest: "failed" },
        effects: state.tag === "healthy" ? [withdraw(state)] : [],
      };
    case "drift_correlated":
      return {
        tuple,
        facts: { ...prev, behaviour: "degraded" },
        effects: state.tag === "healthy" ? [withdraw(state)] : [],
      };
    case "limit_burst":
      return {
        tuple,
        facts: { ...prev, rateLimited: true },
        effects: state.tag === "healthy" ? [withdraw(state)] : [],
      };
    case "circuit_open":
      return {
        tuple,
        facts: { ...prev, outage: "down" },
        effects: state.tag === "healthy" ? [withdraw(state)] : [],
      };
    case "window_reset":
      return { tuple, facts: withLiveSession({ ...prev, rateLimited: false }), effects: [] };
    case "sustained_errors":
      // Outage is recorded independently without clearing an open rate limit.
      return { tuple, facts: { ...prev, outage: "down" }, effects: [] };
    case "probe_succeeded":
      return { tuple, facts: { ...prev, outage: "recovering" }, effects: [] };
    case "probe_failed":
      return { tuple, facts: { ...prev, outage: "down" }, effects: [] };
    case "ramp_passed":
      return { tuple, facts: withLiveSession({ ...prev, outage: "none" }), effects: [] };
    case "adapter_or_pin_promoted_self_test_passed": {
      const changed = !sameProbeTuple(state.tuple, event.tuple);
      return {
        tuple: copyTuple(event.tuple),
        facts: withLiveSession({
          ...prev,
          selfTest: "passed",
          probe: changed ? "unprobed" : prev.probe,
          contained: changed ? false : prev.contained,
          fenced: changed ? false : prev.fenced,
          liveExceptionSession: changed ? false : prev.liveExceptionSession,
        }),
        effects: [],
      };
    }
    case "fix_or_pin_promoted_evals_passed": {
      const changed = !sameProbeTuple(state.tuple, event.tuple);
      return {
        tuple: copyTuple(event.tuple),
        facts: withLiveSession({
          ...prev,
          behaviour: "ok",
          probe: changed ? "unprobed" : prev.probe,
          contained: changed ? false : prev.contained,
          fenced: changed ? false : prev.fenced,
          liveExceptionSession: changed ? false : prev.liveExceptionSession,
        }),
        effects: [],
      };
    }
    case "cred_probe_failed": {
      const incoming = event.probe ?? "failed";
      const isGenuineFailure = incoming === "failed";
      // Failed probe evidence is never overwritten by a readable-without-grant check; only a later successful probe clears it.
      const nextProbe: ProviderHealthFacts["probe"] = isGenuineFailure
        ? "failed"
        : prev.probe === "failed"
          ? "failed"
          : "readable_compensated";
      const nextException = isGenuineFailure ? prev.exceptionEnabled : false;
      const needsContain = isGenuineFailure && !prev.contained;
      const facts: ProviderHealthFacts = {
        ...prev,
        probe: nextProbe,
        exceptionEnabled: nextException,
        contained: prev.contained || isGenuineFailure,
        liveExceptionSession: isGenuineFailure ? false : prev.liveExceptionSession,
      };
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled") effects.push(withdraw(state));
      if (needsContain) effects.push(contain(state));
      return { tuple, facts, effects };
    }
    case "image_promoted_probe_failed": {
      const needsContain = !prev.contained;
      const facts: ProviderHealthFacts = {
        ...prev,
        probe: "failed",
        contained: true,
        liveExceptionSession: false,
      };
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled") effects.push(withdraw(state));
      if (needsContain) effects.push(contain(state));
      return { tuple, facts, effects };
    }
    case "cred_probe_passed": {
      const facts = withLiveSession({ ...prev, probe: event.probe, contained: false });
      const nextTag = deriveProviderHealthTag(facts);
      const effects: ProviderHealthEffect[] =
        state.tag !== "disabled" && nextTag === "disabled" ? [withdraw(state)] : [];
      return { tuple, facts, effects };
    }
    case "owner_exception_enabled":
      return {
        tuple,
        facts: withLiveSession({ ...prev, exceptionEnabled: true, fenced: false }),
        effects: [],
      };
    case "owner_exception_revoked": {
      const wasRelying = prev.probe === "readable_compensated" || prev.liveExceptionSession;
      const needsFence = wasRelying && event.live === true && !prev.fenced;
      const facts: ProviderHealthFacts = {
        ...prev,
        exceptionEnabled: false,
        fenced: prev.fenced || (wasRelying && event.live === true),
        liveExceptionSession: needsFence ? false : prev.liveExceptionSession,
      };
      const nextTag = deriveProviderHealthTag(facts);
      const effects: ProviderHealthEffect[] = [];
      if (state.tag !== "disabled" && nextTag === "disabled") effects.push(withdraw(state));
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
      if (!isProbeTuple(event.tuple) || !isVerdict(event.probe)) return "invalid_transition";
      return state.tag !== "unregistered" && !sameProbeTuple(state.tuple, event.tuple) ? "late_completion" : "ok";
    case "cred_probe_passed":
      if (!isProbeTuple(event.tuple) || (event.probe !== "isolated" && event.probe !== "readable_compensated")) {
        return "invalid_transition";
      }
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

function isValidHealthState(state: ProviderHealthState): boolean {
  if (!isRecord(state) || !isText(state.provider) || !isText(state.machineId)) return false;
  if (state.tag === "unregistered") return true;
  if (
    !isProbeTuple(state.tuple) ||
    (state.selfTest !== "unverified" && state.selfTest !== "passed" && state.selfTest !== "failed") ||
    (state.behaviour !== "ok" && state.behaviour !== "degraded") ||
    (state.probe !== "unprobed" && !isVerdict(state.probe)) ||
    typeof state.exceptionEnabled !== "boolean" ||
    typeof state.rateLimited !== "boolean" ||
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
  const tupleStatus = checkEventTuple(state, event);
  if (tupleStatus !== "ok") return err({ rejected: tupleStatus, state, event });

  if (state.tag === "unregistered" && event.type !== "adapter_registered") {
    return err({ rejected: "invalid_transition", state, event });
  }
  const next = computeNext(state, event);
  const hit = providerHealthStep(state.tag, event.type, guards(state, event, next));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });

  const nextState = makeRegistered(state.provider, state.machineId, next.tuple, next.facts);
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

/**
 * Orders a batch so effective revocations and probe failures run before reset, ramp or completion events
 * without ever moving a preceding grant or probe pass after a subsequent revocation or failure.
 */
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
    for (const e of segment) {
      if (REVOCATION_OR_DISABLE_FIRST.has(e.type)) ordered.push(e);
    }
    for (const e of segment) {
      if (!REVOCATION_OR_DISABLE_FIRST.has(e.type)) ordered.push(e);
    }
  }
  return ordered;
}

/**
 * Applies a batch of provider health events in deterministic safety order: effective revocations and probe
 * failures run before any window reset, ramp or completion in the same segment, while preserving explicit
 * grant/revoke order so batch sorting never resurrects a revoked exception.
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
  let current = state;
  const effects: ProviderHealthEffect[] = [];
  for (const event of orderBatch(events)) {
    const step = providerHealthTransition(current, event);
    if (!step.ok) return step;
    current = step.value.state;
    effects.push(...step.value.effects);
  }
  return ok({ state: current, effects });
}
