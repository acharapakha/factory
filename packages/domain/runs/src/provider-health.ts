// One ordered observation stream per provider and machine. Retained facts determine which issue is visible.
import type { Id } from "@acharapakha/factory-contracts";
import {
  type Each,
  type EachType,
  err,
  ok,
  type Result,
  type Step,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import { type CredentialProbeVerdict, isProbeTuple, type ProbeTuple, sameProbeTuple } from "./credential-probe.ts";
import { type ProviderHealthTag, providerHealthStep } from "./machines/provider_health.generated.ts";

interface Subject {
  readonly provider: Id;
  readonly machineId: Id;
}
interface Registration {
  readonly tuple: ProbeTuple;
  readonly registrationGeneration: number;
}
interface Attempt extends Registration {
  readonly probeGeneration: number;
}
interface Incident {
  readonly incidentId: Id;
  readonly incidentGeneration: number;
}
interface Window {
  readonly windowId: Id;
  readonly windowGeneration: number;
}
type Verdict = Exclude<CredentialProbeVerdict, "failed">;
type Kind = "incompatibility" | "drift" | "outage" | "window";
type Recovery = EachType<
  "probe_failed" | "probe_succeeded" | "ramp_passed",
  Incident & { readonly recoveryAttempt: number }
>;
type Problem = { readonly id: Id; readonly generation: number } & (
  | { readonly kind: Exclude<Kind, "outage">; readonly phase: "open" | "closed" }
  | { readonly kind: "outage"; readonly phase: "open" | "recovering" | "closed"; readonly recoveryAttempt: number }
);

export interface ProviderHealthFacts extends Attempt {
  // Self-test and credential evidence apply only to this registration.
  readonly selfTest: number | "failed" | null;
  readonly probe: "unprobed" | CredentialProbeVerdict;
  readonly exceptionEnabled: boolean;
  readonly authRevision: number;
  readonly liveExceptionSession: boolean;
  readonly contained: boolean;
  // Retain the last generation of closed subjects to prevent reuse.
  readonly problems: readonly Problem[];
}

type RegisteredTag = Exclude<ProviderHealthTag, "unregistered">;
type Registered = Each<RegisteredTag, Subject & ProviderHealthFacts>;
export type ProviderHealthState = (Subject & { readonly tag: "unregistered" }) | Registered;

/**
 * Registration reserves the first credential attempt. Retests reserve a larger
 * generation before a pass can count. A failure can itself announce a newer attempt.
 * Incident generations increase per kind and ID across registrations. Each outage
 * starts at recovery attempt 1. Only a failed ramp advances the attempt.
 * Window IDs include the account and window kind. Report readable evidence as a
 * pass even before authorization. Only owner events change authorization.
 */
export type ProviderHealthEvent = Subject &
  (
    | EachType<
        "adapter_registered" | "cred_probe_started" | "cred_probe_failed" | "image_promoted_probe_failed",
        Attempt
      >
    | EachType<"self_test_and_probe_passed" | "cred_probe_passed", Attempt & { readonly probe: Verdict }>
    | EachType<"self_test_passed", Registration>
    | EachType<
        | "self_test_failed"
        | "cli_changed_self_test_failed"
        | "drift_correlated"
        | "adapter_or_pin_promoted_self_test_passed"
        | "fix_or_pin_promoted_evals_passed",
        Registration & Incident
      >
    | EachType<"circuit_open" | "sustained_errors", Incident>
    | Recovery
    | EachType<"limit_burst" | "window_reset", Window>
    | EachType<"owner_exception_enabled", { readonly authRevision: number }>
    | EachType<"owner_exception_revoked", { readonly authRevision: number; readonly live?: boolean }>
  );

export type ProviderHealthEffect = Subject &
  (
    | { readonly type: "withdraw_selection" }
    | { readonly type: "contain_provider"; readonly reason: "contained" }
    | { readonly type: "fence_affected_runs"; readonly reason: "revoked" }
  );

export type ProviderHealthRejection = "invalid_transition" | "late_completion";
const invalid = "invalid_transition";
const stale = "late_completion";
const text = (value: unknown): value is string => typeof value === "string" && value !== "";
const generation = (n: number) => Number.isSafeInteger(n) && n > 0;

export function createProviderHealth(provider: Id, machineId: Id): ProviderHealthState {
  if (!text(provider) || !text(machineId))
    throw new RangeError("provider health requires non-empty provider and machineId");
  return { tag: "unregistered", provider, machineId };
}

function healthTag(f: ProviderHealthFacts): RegisteredTag {
  const open = (kind: Kind, phase: Problem["phase"] = "open") =>
    f.problems.some((p) => p.kind === kind && p.phase === phase);
  const eligible =
    f.probe === "isolated" ||
    (f.probe === "readable_compensated" && f.exceptionEnabled === true && generation(f.authRevision));
  if (f.probe !== "unprobed" && !eligible) return "disabled";
  if (open("incompatibility") && f.selfTest !== null) return "degraded_incompatible";
  if (!eligible || f.selfTest !== f.registrationGeneration) return "unverified";
  if (open("drift")) return "degraded_behaviour";
  if (open("outage")) return "down";
  if (open("outage", "recovering")) return "recovering";
  if (open("window")) return "rate_limited";
  return "healthy";
}

type Update = ProviderHealthFacts | ProviderHealthRejection;

function register(s: ProviderHealthState, e: Attempt): Update {
  if (!generation(e.registrationGeneration) || !generation(e.probeGeneration) || !isProbeTuple(e.tuple)) return invalid;
  if (s.tag !== "unregistered") {
    if (e.registrationGeneration === s.registrationGeneration && !sameProbeTuple(e.tuple, s.tuple)) return invalid;
    if (e.registrationGeneration <= s.registrationGeneration) return stale;
    if (e.probeGeneration <= s.probeGeneration) return invalid;
  }
  return {
    ...(s.tag === "unregistered"
      ? { problems: [], authRevision: 0, exceptionEnabled: false, liveExceptionSession: false }
      : s),
    tuple: { ...e.tuple },
    registrationGeneration: e.registrationGeneration,
    probeGeneration: e.probeGeneration,
    selfTest: null,
    probe: "unprobed",
    contained: false,
  };
}

function recover(current: Problem, { type, recoveryAttempt }: Recovery): Problem | ProviderHealthRejection {
  if (current.kind !== "outage" || !generation(recoveryAttempt) || recoveryAttempt > current.recoveryAttempt)
    return invalid;
  if (recoveryAttempt < current.recoveryAttempt || current.phase === "closed") return stale;
  if (type === "probe_succeeded") return current.phase === "recovering" ? stale : { ...current, phase: "recovering" };
  if (current.phase !== "recovering") return invalid;
  if (type === "ramp_passed") return { ...current, phase: "closed" };
  if (!generation(recoveryAttempt + 1)) return invalid;
  return { ...current, phase: "open", recoveryAttempt: recoveryAttempt + 1 };
}

// A subject is a stable incident slot or an account-qualified limit window. Only a new
// observation can advance its generation. Recovery must consume the exact open generation.
function problem(s: Registered, kind: Kind, id: Id, n: number, action: "open" | "closed" | Recovery): Update {
  if (!text(id) || !generation(n)) return invalid;
  const current = s.problems.find((p) => p.kind === kind && p.id === id);
  if (current && n < current.generation) return stale;
  let next: Problem | ProviderHealthRejection;
  if (action === "open") {
    if (current?.generation === n) return stale;
    next =
      kind === "outage"
        ? { kind, id, generation: n, phase: "open", recoveryAttempt: 1 }
        : { kind, id, generation: n, phase: "open" };
  } else {
    if (!current || current.generation !== n) return invalid;
    if (action === "closed") {
      if (current.phase === "closed") return stale;
      next = { ...current, phase: "closed" };
    } else {
      next = recover(current, action);
      if (typeof next === "string") return next;
    }
  }
  return { ...s, problems: [...s.problems.filter((p) => p !== current), next] };
}

function update(s: Registered, e: Exclude<ProviderHealthEvent, { type: "adapter_registered" }>): Update {
  switch (e.type) {
    case "limit_burst":
    case "window_reset":
      return problem(s, "window", e.windowId, e.windowGeneration, e.type === "limit_burst" ? "open" : "closed");
    case "circuit_open":
    case "sustained_errors":
      return problem(s, "outage", e.incidentId, e.incidentGeneration, "open");
    case "probe_failed":
    case "probe_succeeded":
    case "ramp_passed":
      return problem(s, "outage", e.incidentId, e.incidentGeneration, e);
    case "owner_exception_enabled":
    case "owner_exception_revoked": {
      if (!generation(e.authRevision)) return invalid;
      const enabled = e.type === "owner_exception_enabled";
      if (e.authRevision < s.authRevision || (enabled && e.authRevision === s.authRevision)) return stale;
      return {
        ...s,
        authRevision: e.authRevision,
        exceptionEnabled: enabled,
        liveExceptionSession: !enabled && e.live === true ? false : s.liveExceptionSession,
      };
    }
  }

  if (
    !isProbeTuple(e.tuple) ||
    !generation(e.registrationGeneration) ||
    e.registrationGeneration > s.registrationGeneration
  )
    return invalid;
  if (e.registrationGeneration < s.registrationGeneration) return stale;
  if (!sameProbeTuple(e.tuple, s.tuple)) return invalid;
  switch (e.type) {
    case "self_test_passed":
      return { ...s, selfTest: e.registrationGeneration };
    case "drift_correlated":
    case "fix_or_pin_promoted_evals_passed":
      return problem(s, "drift", e.incidentId, e.incidentGeneration, e.type === "drift_correlated" ? "open" : "closed");
    case "self_test_failed":
    case "cli_changed_self_test_failed":
    case "adapter_or_pin_promoted_self_test_passed": {
      const promoted = e.type === "adapter_or_pin_promoted_self_test_passed";
      const next = problem(s, "incompatibility", e.incidentId, e.incidentGeneration, promoted ? "closed" : "open");
      if (typeof next === "string") return next;
      return { ...next, selfTest: promoted ? e.registrationGeneration : "failed" };
    }
  }

  if (!generation(e.probeGeneration)) return invalid;
  if (e.probeGeneration < s.probeGeneration) return stale;
  switch (e.type) {
    case "cred_probe_started":
      if (e.probeGeneration === s.probeGeneration) return stale;
      return { ...s, probeGeneration: e.probeGeneration, probe: "unprobed" };
    case "cred_probe_failed":
    case "image_promoted_probe_failed":
      return { ...s, probeGeneration: e.probeGeneration, probe: "failed", contained: true };
    case "self_test_and_probe_passed":
    case "cred_probe_passed":
      if (e.probeGeneration !== s.probeGeneration || (e.probe !== "isolated" && e.probe !== "readable_compensated"))
        return invalid;
      if (s.probe === "failed") return stale;
      if (s.probe !== "unprobed" && s.probe !== e.probe) return invalid;
      return {
        ...s,
        probe: e.probe,
        contained: false,
        selfTest: e.type === "self_test_and_probe_passed" ? e.registrationGeneration : s.selfTest,
      };
    default:
      return invalid;
  }
}

export const providerHealthTransition: Transition<
  ProviderHealthState,
  ProviderHealthEvent,
  ProviderHealthEffect,
  ProviderHealthRejection
> = (state, event) => {
  const reject = (rejected: ProviderHealthRejection) => err({ rejected, state, event });
  if (
    !state ||
    !event ||
    !text(state.provider) ||
    !text(state.machineId) ||
    state.provider !== event.provider ||
    state.machineId !== event.machineId
  )
    return reject(invalid);
  if (
    state.tag !== "unregistered" &&
    (!isProbeTuple(state.tuple) ||
      !generation(state.registrationGeneration) ||
      !generation(state.probeGeneration) ||
      !(state.authRevision === 0 || generation(state.authRevision)) ||
      typeof state.exceptionEnabled !== "boolean" ||
      typeof state.liveExceptionSession !== "boolean" ||
      typeof state.contained !== "boolean" ||
      !Array.isArray(state.problems) ||
      !state.problems.every(
        (p) =>
          p &&
          text(p.id) &&
          generation(p.generation) &&
          (p.kind !== "outage" || generation(p.recoveryAttempt)) &&
          ["incompatibility", "drift", "outage", "window"].includes(p.kind) &&
          (p.phase === "closed" || p.phase === "open" || (p.kind === "outage" && p.phase === "recovering")),
      ) ||
      healthTag(state) !== state.tag)
  )
    return reject(invalid);
  const facts =
    event.type === "adapter_registered"
      ? register(state, event)
      : state.tag === "unregistered"
        ? invalid
        : update(state, event);
  if (typeof facts === "string") return reject(facts);
  const tag = healthTag(facts);
  // A masked observation still changes the facts. Only a change in visible health needs an edge.
  const type = event.type === "adapter_or_pin_promoted_self_test_passed" ? "self_test_passed" : event.type;
  if (tag !== state.tag && providerHealthStep(state.tag, type, (guard) => guard === tag)?.to !== tag)
    return reject(invalid);
  const subject = { provider: state.provider, machineId: state.machineId };
  const effects: ProviderHealthEffect[] = [];
  if ((state.tag === "healthy" && tag !== "healthy") || (state.tag !== "disabled" && tag === "disabled"))
    effects.push({ ...subject, type: "withdraw_selection" });
  if (state.tag !== "unregistered") {
    if (facts.contained && !state.contained)
      effects.push({ ...subject, type: "contain_provider", reason: "contained" });
    if (state.liveExceptionSession && !facts.liveExceptionSession)
      effects.push({ ...subject, type: "fence_affected_runs", reason: "revoked" });
  }
  const liveExceptionSession =
    facts.liveExceptionSession || (facts.exceptionEnabled && facts.probe === "readable_compensated");
  return ok({ state: { ...facts, ...subject, tag, liveExceptionSession }, effects });
};

/** Input order is authoritative. Discard late deliveries at the point of application.
 * An invalid event rolls back the entire fold, including all effects. */
export function applyProviderHealthEvents(
  state: ProviderHealthState,
  events: readonly ProviderHealthEvent[],
): Result<
  Step<ProviderHealthState, ProviderHealthEffect>,
  {
    readonly rejected: ProviderHealthRejection;
    readonly state: ProviderHealthState;
    readonly event: ProviderHealthEvent;
  }
> {
  let current = state;
  const effects: ProviderHealthEffect[] = [];
  for (const event of events) {
    const step = providerHealthTransition(current, event);
    if (!step.ok) {
      if (step.error.rejected === stale) continue;
      return err({ ...step.error, state });
    }
    current = step.value.state;
    effects.push(...step.value.effects);
  }
  return ok({ state: current, effects });
}
