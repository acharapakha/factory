import type { Transition } from "@acharapakha/factory-kernel";
import { type Builder, type InvalidTransition, machine } from "./machine.ts";
import {
  type EffectStepGuard,
  type EffectStepTransitionId,
  type EventOf,
  effectStepStep,
  type FromOf,
  type ToOf,
} from "./machines/effect_step.generated.ts";

/** Effects requested by the step or operation reducers for the interpreting workflow to execute. */
export type EffectsEffect =
  | { readonly kind: "dispatch_step"; readonly stepKey: string }
  | { readonly kind: "probe_step"; readonly stepKey: string }
  | { readonly kind: "reconcile_step"; readonly stepKey: string }
  | { readonly kind: "escalate_step"; readonly stepKey: string; readonly reason: string }
  | { readonly kind: "escalate_operation"; readonly operationKey: string; readonly reason: string };

interface StepBase {
  readonly stepKey: string;
  readonly retries: number;
  readonly maxRetries: number;
  readonly reconciles: number;
  readonly maxReconciles: number;
}

export type StepState =
  | (StepBase & { readonly tag: "proposed" })
  | (StepBase & { readonly tag: "authorized" })
  | (StepBase & { readonly tag: "denied"; readonly reason: string })
  | (StepBase & { readonly tag: "dispatching" })
  | (StepBase & { readonly tag: "observed"; readonly externalRef: string })
  | (StepBase & { readonly tag: "needs_owner"; readonly reason: string })
  | (StepBase & { readonly tag: "uncertain"; readonly reason: string })
  | (StepBase & { readonly tag: "reconciling"; readonly reason: string })
  | (StepBase & { readonly tag: "verified"; readonly externalRef: string })
  | (StepBase & { readonly tag: "abandoned"; readonly reason: string });

export type StepEvent =
  | { readonly type: "final_check_allowed" }
  | { readonly type: "final_check_reassessment_required" }
  | { readonly type: "final_check_denied"; readonly reason: string }
  | { readonly type: "authorization_denied"; readonly reason: string }
  | { readonly type: "final_check_condition_unmet"; readonly reason: string }
  | { readonly type: "dispatch_started" }
  | { readonly type: "dispatch_ended_without_effect" }
  | { readonly type: "call_succeeded"; readonly externalRef: string }
  | { readonly type: "call_failed_definitely"; readonly reason: string }
  | { readonly type: "call_ambiguous"; readonly reason: string }
  | { readonly type: "reconcile_started" }
  | { readonly type: "probe_present_matching"; readonly externalRef: string }
  | { readonly type: "probe_absent_authoritative" }
  | { readonly type: "probe_absent_nonauth_or_unavailable"; readonly detail: string }
  | { readonly type: "probe_present_conflicting"; readonly detail: string }
  | { readonly type: "owner_adopt"; readonly externalRef: string }
  | { readonly type: "owner_retry" }
  | { readonly type: "owner_abandon"; readonly reason: string };

/** Raw external probe observation classified into a StepEvent by classifyProbe. */
export type ProbeResult =
  | { readonly kind: "present_matching"; readonly externalRef: string }
  | { readonly kind: "present_conflicting"; readonly detail: string }
  | { readonly kind: "absent" }
  | { readonly kind: "unavailable"; readonly detail: string };

/** Maps a probe observation and elapsed window to the step event the receipt machine accepts. */
export function classifyProbe(result: ProbeResult, authoritativeAfterMs: number, elapsedMs: number): StepEvent {
  switch (result.kind) {
    case "present_matching":
      return { type: "probe_present_matching", externalRef: result.externalRef };
    case "present_conflicting":
      return { type: "probe_present_conflicting", detail: result.detail };
    case "absent":
      if (elapsedMs >= authoritativeAfterMs) return { type: "probe_absent_authoritative" };
      return { type: "probe_absent_nonauth_or_unavailable", detail: "absence_window_not_elapsed" };
    case "unavailable":
      return { type: "probe_absent_nonauth_or_unavailable", detail: result.detail };
  }
}

const baseOf = (s: StepState): StepBase => ({
  stepKey: s.stepKey,
  retries: s.retries,
  maxRetries: s.maxRetries,
  reconciles: s.reconciles,
  maxReconciles: s.maxReconciles,
});

const guards: Readonly<Record<EffectStepGuard, (state: StepState, event: StepEvent) => boolean>> = {
  within_retry_budget: (s) => s.retries < s.maxRetries,
  within_reconcile_budget: (s) => s.reconciles < s.maxReconciles,
};

type StepBuilders = {
  readonly [K in EffectStepTransitionId]: Builder<StepState, StepEvent, EffectsEffect, FromOf<K>, EventOf<K>, ToOf<K>>;
};

const builders: StepBuilders = {
  "proposed.final_check_allowed.authorized": (s) => ({
    state: { ...baseOf(s), tag: "authorized" },
    effects: [{ kind: "dispatch_step", stepKey: s.stepKey }],
  }),
  "proposed.final_check_reassessment_required.proposed": (s) => ({
    state: { ...baseOf(s), tag: "proposed" },
    effects: [],
  }),
  "proposed.final_check_denied.denied": (s, e) => ({
    state: { ...baseOf(s), tag: "denied", reason: e.reason },
    effects: [],
  }),
  "proposed.authorization_denied.denied": (s, e) => ({
    state: { ...baseOf(s), tag: "denied", reason: e.reason },
    effects: [],
  }),
  "proposed.final_check_condition_unmet.denied": (s, e) => ({
    state: { ...baseOf(s), tag: "denied", reason: e.reason },
    effects: [],
  }),
  "authorized.dispatch_started.dispatching": (s) => ({
    state: { ...baseOf(s), tag: "dispatching" },
    effects: [],
  }),
  "authorized.dispatch_ended_without_effect.proposed": (s) => ({
    state: { ...baseOf(s), tag: "proposed" },
    effects: [],
  }),
  "dispatching.call_succeeded.observed": (s, e) => ({
    state: { ...baseOf(s), tag: "observed", externalRef: e.externalRef },
    effects: [{ kind: "probe_step", stepKey: s.stepKey }],
  }),
  "dispatching.call_failed_definitely.proposed": (s) => ({
    state: { ...baseOf(s), retries: s.retries + 1, tag: "proposed" },
    effects: [],
  }),
  "dispatching.call_failed_definitely.needs_owner": (s, e) => ({
    state: { ...baseOf(s), tag: "needs_owner", reason: e.reason },
    effects: [{ kind: "escalate_step", stepKey: s.stepKey, reason: e.reason }],
  }),
  "dispatching.call_ambiguous.uncertain": (s, e) => ({
    state: { ...baseOf(s), tag: "uncertain", reason: e.reason },
    effects: [{ kind: "probe_step", stepKey: s.stepKey }],
  }),
  "uncertain.reconcile_started.reconciling": (s) => ({
    state: { ...baseOf(s), tag: "reconciling", reason: s.reason },
    effects: [{ kind: "reconcile_step", stepKey: s.stepKey }],
  }),
  "reconciling.probe_present_matching.verified": (s, e) => ({
    state: { ...baseOf(s), tag: "verified", externalRef: e.externalRef },
    effects: [],
  }),
  "observed.probe_present_matching.verified": (s, e) => ({
    state: { ...baseOf(s), tag: "verified", externalRef: e.externalRef },
    effects: [],
  }),
  "reconciling.probe_absent_authoritative.proposed": (s) => ({
    state: { ...baseOf(s), tag: "proposed" },
    effects: [],
  }),
  "reconciling.probe_absent_nonauth_or_unavailable.reconciling": (s, e) => ({
    state: { ...baseOf(s), reconciles: s.reconciles + 1, tag: "reconciling", reason: e.detail },
    effects: [{ kind: "reconcile_step", stepKey: s.stepKey }],
  }),
  "reconciling.probe_absent_nonauth_or_unavailable.needs_owner": (s, e) => ({
    state: { ...baseOf(s), tag: "needs_owner", reason: e.detail },
    effects: [{ kind: "escalate_step", stepKey: s.stepKey, reason: e.detail }],
  }),
  "reconciling.probe_present_conflicting.needs_owner": (s, e) => ({
    state: { ...baseOf(s), tag: "needs_owner", reason: e.detail },
    effects: [{ kind: "escalate_step", stepKey: s.stepKey, reason: e.detail }],
  }),
  "observed.probe_present_conflicting.needs_owner": (s, e) => ({
    state: { ...baseOf(s), tag: "needs_owner", reason: e.detail },
    effects: [{ kind: "escalate_step", stepKey: s.stepKey, reason: e.detail }],
  }),
  "observed.probe_absent_authoritative.reconciling": (s) => ({
    state: { ...baseOf(s), tag: "reconciling", reason: "absent_after_observed" },
    effects: [{ kind: "reconcile_step", stepKey: s.stepKey }],
  }),
  "observed.probe_absent_nonauth_or_unavailable.reconciling": (s, e) => ({
    state: { ...baseOf(s), tag: "reconciling", reason: e.detail },
    effects: [{ kind: "reconcile_step", stepKey: s.stepKey }],
  }),
  "needs_owner.owner_adopt.verified": (s, e) => ({
    state: { ...baseOf(s), tag: "verified", externalRef: e.externalRef },
    effects: [],
  }),
  "needs_owner.owner_retry.proposed": (s) => ({
    state: { ...baseOf(s), retries: 0, reconciles: 0, tag: "proposed" },
    effects: [],
  }),
  "needs_owner.owner_abandon.abandoned": (s, e) => ({
    state: { ...baseOf(s), tag: "abandoned", reason: e.reason },
    effects: [],
  }),
};

export const stepTransition: Transition<StepState, StepEvent, EffectsEffect, InvalidTransition> = machine(
  effectStepStep,
  guards,
  builders,
);
