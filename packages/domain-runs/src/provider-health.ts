// One ordered observation stream per provider and machine. Only assess chooses a health tag.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result, type Transition } from "@acharapakha/factory-kernel";
import { type CredentialProbeVerdict, isProbeTuple, type ProbeTuple, sameProbeTuple } from "./credential-probe.ts";
import type { Each, EachType, Step } from "./machine.ts";
import {
  type ProviderHealthGuard,
  type ProviderHealthTag,
  providerHealthStep,
} from "./machines/provider_health.generated.ts";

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
interface Problem {
  readonly kind: Kind;
  readonly id: Id;
  readonly generation: number;
  readonly phase: "open" | "recovering" | "closed";
}

export interface ProviderHealthFacts extends Attempt {
  // A promotion proves only its own check on this registration. No proof survives registration.
  readonly selfTest: number | "failed" | null;
  readonly evaluation: number | "failed" | null;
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
 * Incident generations increase per kind and ID across registrations. A failed
 * recovery consumes its generation and opens the next one. Window IDs include the
 * account and window kind. Only owner events change authorization.
 */
export type ProviderHealthEvent = Subject &
  (
    | EachType<"adapter_registered" | "cred_probe_started" | "image_promoted_probe_failed", Attempt>
    | EachType<"self_test_and_probe_passed" | "cred_probe_passed", Attempt & { readonly probe: Verdict }>
    | EachType<"cred_probe_failed", Attempt & { readonly probe?: "failed" | "readable_compensated" }>
    | EachType<"self_test_passed" | "evaluation_passed", Registration>
    | EachType<
        | "self_test_failed"
        | "cli_changed_self_test_failed"
        | "drift_correlated"
        | "adapter_or_pin_promoted_self_test_passed"
        | "fix_or_pin_promoted_evals_passed",
        Registration & Incident
      >
    | EachType<"circuit_open" | "sustained_errors" | "probe_failed" | "probe_succeeded" | "ramp_passed", Incident>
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

export function deriveProviderHealthTag(f: ProviderHealthFacts): RegisteredTag {
  const open = (kind: Kind, phase: Problem["phase"] = "open") =>
    f.problems.some((p) => p.kind === kind && p.phase === phase);
  const eligible =
    f.probe === "isolated" ||
    (f.probe === "readable_compensated" && f.exceptionEnabled === true && generation(f.authRevision));
  const proven =
    generation(f.registrationGeneration) &&
    generation(f.probeGeneration) &&
    eligible &&
    f.selfTest === f.registrationGeneration &&
    f.evaluation === f.registrationGeneration;
  const guards: Record<ProviderHealthGuard, boolean> = {
    probe_ineligible: f.probe !== "unprobed" && !eligible,
    self_test_failed: open("incompatibility") && f.selfTest !== null,
    proof_missing: !proven,
    drift_open: open("drift") && f.evaluation !== null,
    outage_open: open("outage"),
    ramping: open("outage", "recovering"),
    window_open: open("window"),
    all_proven: proven && f.problems.every((p) => p.phase === "closed"),
  };
  const hit = providerHealthStep("unverified", "assess", (g) => guards[g]);
  if (!hit || hit.to === "unregistered") throw new Error("incomplete provider health assessment");
  return hit.to;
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
    evaluation: null,
    probe: "unprobed",
    contained: false,
  };
}

// A subject is a stable incident slot or an account-qualified limit window. Only a new
// observation can advance its generation. Recovery must consume the exact open generation.
function problem(s: Registered, kind: Kind, id: Id, n: number, action: Problem["phase"] | "retry"): Update {
  if (!text(id) || !generation(n)) return invalid;
  const current = s.problems.find((p) => p.kind === kind && p.id === id);
  if (current && n < current.generation) return stale;
  if (action === "open") {
    if (current?.generation === n) return stale;
  } else {
    if (!current || current.generation !== n) return invalid;
    if (current.phase === "closed" || current.phase === action) return stale;
    if (kind === "outage" && action !== "recovering" && current.phase !== "recovering") return invalid;
  }
  // A failed ramp consumes the recovery attempt. Its delayed success cannot clear the retry.
  const next: Problem =
    action === "retry" ? { kind, id, generation: n + 1, phase: "open" } : { kind, id, generation: n, phase: action };
  if (!generation(next.generation)) return invalid;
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
      return problem(s, "outage", e.incidentId, e.incidentGeneration, "retry");
    case "probe_succeeded":
      return problem(s, "outage", e.incidentId, e.incidentGeneration, "recovering");
    case "ramp_passed":
      return problem(s, "outage", e.incidentId, e.incidentGeneration, "closed");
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
  if (e.registrationGeneration < s.registrationGeneration || !sameProbeTuple(e.tuple, s.tuple)) return stale;
  switch (e.type) {
    case "self_test_passed":
      return { ...s, selfTest: e.registrationGeneration };
    case "evaluation_passed":
      return { ...s, evaluation: e.registrationGeneration };
    case "self_test_failed":
    case "cli_changed_self_test_failed":
    case "drift_correlated":
    case "adapter_or_pin_promoted_self_test_passed":
    case "fix_or_pin_promoted_evals_passed": {
      const drift = e.type === "drift_correlated" || e.type === "fix_or_pin_promoted_evals_passed";
      const promoted =
        e.type === "adapter_or_pin_promoted_self_test_passed" || e.type === "fix_or_pin_promoted_evals_passed";
      const next = problem(
        s,
        drift ? "drift" : "incompatibility",
        e.incidentId,
        e.incidentGeneration,
        promoted ? "closed" : "open",
      );
      if (typeof next === "string") return next;
      return drift
        ? { ...next, evaluation: promoted ? e.registrationGeneration : "failed" }
        : { ...next, selfTest: promoted ? e.registrationGeneration : "failed" };
    }
  }

  if (!generation(e.probeGeneration)) return invalid;
  if (e.probeGeneration < s.probeGeneration) return stale;
  switch (e.type) {
    case "cred_probe_started":
      if (e.probeGeneration === s.probeGeneration) return stale;
      return { ...s, probeGeneration: e.probeGeneration, probe: "unprobed" };
    case "cred_probe_failed":
    case "image_promoted_probe_failed": {
      const genuine = e.type === "image_promoted_probe_failed" || e.probe !== "readable_compensated";
      return { ...s, probeGeneration: e.probeGeneration, probe: "failed", contained: s.contained || genuine };
    }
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
          ["incompatibility", "drift", "outage", "window"].includes(p.kind) &&
          (p.phase === "closed" || p.phase === "open" || (p.kind === "outage" && p.phase === "recovering")),
      ) ||
      deriveProviderHealthTag(state) !== state.tag)
  )
    return reject(invalid);
  const hit = providerHealthStep(state.tag, event.type, () => false);
  if (hit?.to !== "unverified") return reject(invalid);
  const facts =
    event.type === "adapter_registered"
      ? register(state, event)
      : state.tag === "unregistered"
        ? invalid
        : update(state, event);
  if (typeof facts === "string") return reject(facts);
  const tag = deriveProviderHealthTag(facts);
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
