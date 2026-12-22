import type { Transition } from "@acharapakha/factory-kernel";
import { type Builder, type InvalidTransition, machine } from "./machine.ts";
import {
  type EffectOperationGuard,
  type EffectOperationTransitionId,
  type EventOf,
  effectOperationStep,
  type FromOf,
  type ToOf,
} from "./machines/effect_operation.generated.ts";
import type { EffectsEffect } from "./step.ts";

interface OperationBase {
  readonly operationKey: string;
}

export type OperationState =
  | (OperationBase & { readonly tag: "planned" })
  | (OperationBase & { readonly tag: "in_progress" })
  | (OperationBase & { readonly tag: "complete" })
  | (OperationBase & { readonly tag: "refused"; readonly reason: string })
  | (OperationBase & { readonly tag: "needs_owner"; readonly reason: string })
  | (OperationBase & { readonly tag: "compensating" })
  | (OperationBase & { readonly tag: "compensated" })
  | (OperationBase & { readonly tag: "superseded_by_route" })
  | (OperationBase & { readonly tag: "abandoned" });

export type OperationEvent =
  | { readonly type: "dispatch_started" }
  | { readonly type: "all_steps_verified" }
  | { readonly type: "step_denied"; readonly nothingApplied: boolean; readonly reason: string }
  | { readonly type: "step_needs_owner"; readonly reason: string }
  | { readonly type: "owner_resolved"; readonly resolution: "retry" | "adopt" | "abandon" }
  | { readonly type: "compensate_started" }
  | { readonly type: "compensation_verified" }
  | { readonly type: "item_cancelled"; readonly nothingApplied: boolean }
  | { readonly type: "step_condition_unmet" };

const guards: Readonly<Record<EffectOperationGuard, (state: OperationState, event: OperationEvent) => boolean>> = {
  nothing_applied: (_s, e) => (e.type === "step_denied" || e.type === "item_cancelled" ? e.nothingApplied : false),
  retry_or_adopt: (_s, e) =>
    e.type === "owner_resolved" ? e.resolution === "retry" || e.resolution === "adopt" : false,
};

type OperationBuilders = {
  readonly [K in EffectOperationTransitionId]: Builder<
    OperationState,
    OperationEvent,
    EffectsEffect,
    FromOf<K>,
    EventOf<K>,
    ToOf<K>
  >;
};

const builders: OperationBuilders = {
  "planned.dispatch_started.in_progress": (s) => ({
    state: { operationKey: s.operationKey, tag: "in_progress" },
    effects: [],
  }),
  "planned.step_denied.refused": (s, e) => ({
    state: { operationKey: s.operationKey, tag: "refused", reason: e.reason },
    effects: [],
  }),
  "planned.item_cancelled.refused": (s) => ({
    state: { operationKey: s.operationKey, tag: "refused", reason: "item_cancelled" },
    effects: [],
  }),
  "planned.step_condition_unmet.superseded_by_route": (s) => ({
    state: { operationKey: s.operationKey, tag: "superseded_by_route" },
    effects: [],
  }),
  "in_progress.all_steps_verified.complete": (s) => ({
    state: { operationKey: s.operationKey, tag: "complete" },
    effects: [],
  }),
  "in_progress.step_denied.refused": (s, e) => ({
    state: { operationKey: s.operationKey, tag: "refused", reason: e.reason },
    effects: [],
  }),
  "in_progress.step_denied.needs_owner": (s, e) => ({
    state: { operationKey: s.operationKey, tag: "needs_owner", reason: e.reason },
    effects: [{ kind: "escalate_operation", operationKey: s.operationKey, reason: e.reason }],
  }),
  "in_progress.step_needs_owner.needs_owner": (s, e) => ({
    state: { operationKey: s.operationKey, tag: "needs_owner", reason: e.reason },
    effects: [{ kind: "escalate_operation", operationKey: s.operationKey, reason: e.reason }],
  }),
  "in_progress.item_cancelled.refused": (s) => ({
    state: { operationKey: s.operationKey, tag: "refused", reason: "item_cancelled" },
    effects: [],
  }),
  "in_progress.item_cancelled.needs_owner": (s) => ({
    state: { operationKey: s.operationKey, tag: "needs_owner", reason: "item_cancelled_partial" },
    effects: [{ kind: "escalate_operation", operationKey: s.operationKey, reason: "item_cancelled_partial" }],
  }),
  "in_progress.step_condition_unmet.superseded_by_route": (s) => ({
    state: { operationKey: s.operationKey, tag: "superseded_by_route" },
    effects: [],
  }),
  "needs_owner.owner_resolved.in_progress": (s) => ({
    state: { operationKey: s.operationKey, tag: "in_progress" },
    effects: [],
  }),
  "needs_owner.owner_resolved.abandoned": (s) => ({
    state: { operationKey: s.operationKey, tag: "abandoned" },
    effects: [],
  }),
  "needs_owner.compensate_started.compensating": (s) => ({
    state: { operationKey: s.operationKey, tag: "compensating" },
    effects: [],
  }),
  "compensating.compensation_verified.compensated": (s) => ({
    state: { operationKey: s.operationKey, tag: "compensated" },
    effects: [],
  }),
};

export const operationTransition: Transition<OperationState, OperationEvent, EffectsEffect, InvalidTransition> =
  machine(effectOperationStep, guards, builders);
