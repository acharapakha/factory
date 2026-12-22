import type {
  SettingsApplyPoint,
  SettingsKey,
  SettingsMemberValue,
  SettingsValues,
} from "@acharapakha/factory-contracts";
import type { Transition } from "@acharapakha/factory-kernel";
import { type Builders, type InvalidTransition, machine, type Step } from "./machine.ts";
import {
  type BindingRemovalGuard,
  type BindingRemovalTransitionId,
  bindingRemovalStep,
} from "./machines/binding_removal.generated.ts";
import {
  type SettingsApplyGuard,
  type SettingsApplyTransitionId,
  settingsApplyStep,
} from "./machines/settings_apply.generated.ts";
import {
  type SettingsRevisionGuard,
  type SettingsRevisionTransitionId,
  settingsRevisionStep,
} from "./machines/settings_revision.generated.ts";

export type ProviderId = SettingsMemberValue<"user.model_profiles.{id}">["provider"];
export type BindingRemovalMode = SettingsValues["project.bindings.removal_mode"];

export type SettingsRevisionRejection =
  | "FORBIDDEN_AGENT_CONFIG_WRITE"
  | "SETTINGS_VALIDATION_FAILED"
  | "INVARIANT_FLOOR_VIOLATION"
  | "STEP_UP_OR_CITATION_REQUIRED"
  | "stale_revision"
  | "EMPTY_ACTIVE_BINDING";

export type SettingsRevisionState =
  | { readonly tag: "draft_patch" }
  | { readonly tag: "awaiting_step_up"; readonly widenGate: "t3" | "t3_citation" }
  | { readonly tag: "validating_concurrency" }
  | { readonly tag: "committed"; readonly revision: number }
  | { readonly tag: "rejected"; readonly reason: SettingsRevisionRejection };

export type SettingsRevisionEvent =
  | {
      readonly type: "draft_checked";
      readonly actorKind: "owner" | "agent";
      readonly valid: boolean;
      readonly floorValid: boolean;
      readonly widenGate: "none" | "t3" | "t3_citation";
    }
  | {
      readonly type: "step_up_result";
      readonly stepUpVerified: boolean;
      readonly grantVerified: boolean;
    }
  | {
      readonly type: "concurrency_checked";
      readonly revisionMatches: boolean;
      readonly activeBindingsNonEmpty: boolean;
      readonly nextRevision: number;
    };

export type SettingsApplyState =
  | { readonly tag: "pending"; readonly key: SettingsKey; readonly point: SettingsApplyPoint }
  | { readonly tag: "applied_live"; readonly key: SettingsKey; readonly point: SettingsApplyPoint }
  | { readonly tag: "queued"; readonly key: SettingsKey; readonly point: SettingsApplyPoint }
  | { readonly tag: "activated"; readonly key: SettingsKey; readonly point: SettingsApplyPoint }
  | { readonly tag: "superseded"; readonly key: SettingsKey; readonly point: SettingsApplyPoint };

export type SettingsApplyEvent =
  | { readonly type: "apply_classified"; readonly direction: "tighten" | "loosen" | "unordered" }
  | { readonly type: "apply_point_reached" }
  | { readonly type: "newer_revision_committed" };

export interface BindingRemovalContext {
  readonly role: string;
  readonly removedProviders: readonly ProviderId[];
  readonly affectedRunIds: readonly string[];
  readonly affectedItemIds: readonly string[];
}

export type BindingRemovalState =
  | (BindingRemovalContext & { readonly tag: "active" })
  | (BindingRemovalContext & { readonly tag: "draining" })
  | (BindingRemovalContext & { readonly tag: "stopping" })
  | (BindingRemovalContext & { readonly tag: "updated" });

export type BindingRemovalEvent =
  | {
      readonly type: "removal_committed";
      readonly successorChain: readonly string[];
      readonly mode: BindingRemovalMode;
    }
  | { readonly type: "stop_now_requested" }
  | { readonly type: "all_runs_terminal" }
  | { readonly type: "all_fenced_and_asks_redirected" };

export interface BindingRemovalEffect {
  readonly type: "dispatch_stop_fences";
  readonly role: string;
  readonly itemIds: readonly string[];
  readonly reason: "binding_removed";
}

const positiveRevision = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

const revisionGuards: Record<
  SettingsRevisionGuard,
  (state: SettingsRevisionState, event: SettingsRevisionEvent) => boolean
> = {
  agent_or_invalid_or_floor: (_, event) =>
    event.type === "draft_checked" &&
    (event.actorKind !== "owner" ||
      event.valid !== true ||
      event.floorValid !== true ||
      (event.widenGate !== "none" && event.widenGate !== "t3" && event.widenGate !== "t3_citation")),
  any_key_widen_gated: (_, event) =>
    event.type === "draft_checked" && (event.widenGate === "t3" || event.widenGate === "t3_citation"),
  step_up_and_grant_verified: (state, event) =>
    state.tag === "awaiting_step_up" &&
    event.type === "step_up_result" &&
    event.stepUpVerified === true &&
    (state.widenGate !== "t3_citation" || event.grantVerified === true),
  revision_mismatch_or_empty_binding: (_, event) =>
    event.type === "concurrency_checked" &&
    (event.revisionMatches !== true || event.activeBindingsNonEmpty !== true || !positiveRevision(event.nextRevision)),
};

const rejectRevision = (
  reason: SettingsRevisionRejection,
): Step<Extract<SettingsRevisionState, { tag: "rejected" }>, never> => ({
  state: { tag: "rejected", reason },
  effects: [],
});

const revisionBuild: Builders<SettingsRevisionState, SettingsRevisionEvent, never, SettingsRevisionTransitionId> = {
  "draft_patch.draft_checked.rejected": (_, event) =>
    rejectRevision(
      event.actorKind !== "owner"
        ? "FORBIDDEN_AGENT_CONFIG_WRITE"
        : event.valid !== true ||
            (event.widenGate !== "none" && event.widenGate !== "t3" && event.widenGate !== "t3_citation")
          ? "SETTINGS_VALIDATION_FAILED"
          : "INVARIANT_FLOOR_VIOLATION",
    ),
  "draft_patch.draft_checked.awaiting_step_up": (_, event) => ({
    state: { tag: "awaiting_step_up", widenGate: event.widenGate === "t3_citation" ? "t3_citation" : "t3" },
    effects: [],
  }),
  "draft_patch.draft_checked.validating_concurrency": () => ({
    state: { tag: "validating_concurrency" },
    effects: [],
  }),
  "awaiting_step_up.step_up_result.validating_concurrency": () => ({
    state: { tag: "validating_concurrency" },
    effects: [],
  }),
  "awaiting_step_up.step_up_result.rejected": () => rejectRevision("STEP_UP_OR_CITATION_REQUIRED"),
  "validating_concurrency.concurrency_checked.rejected": (_, event) =>
    rejectRevision(
      event.revisionMatches !== true
        ? "stale_revision"
        : event.activeBindingsNonEmpty !== true
          ? "EMPTY_ACTIVE_BINDING"
          : "SETTINGS_VALIDATION_FAILED",
    ),
  "validating_concurrency.concurrency_checked.committed": (_, event) => ({
    state: { tag: "committed", revision: event.nextRevision },
    effects: [],
  }),
};

export const settingsRevisionTransition: Transition<
  SettingsRevisionState,
  SettingsRevisionEvent,
  never,
  InvalidTransition
> = machine(settingsRevisionStep, revisionGuards, revisionBuild);

const applyGuards: Record<SettingsApplyGuard, (state: SettingsApplyState, event: SettingsApplyEvent) => boolean> = {
  immediate_or_tighten: (state, event) =>
    event.type === "apply_classified" && (state.point === "immediate" || event.direction === "tighten"),
};

const applyBuild: Builders<SettingsApplyState, SettingsApplyEvent, never, SettingsApplyTransitionId> = {
  "pending.apply_classified.applied_live": ({ key, point }) => ({
    state: { tag: "applied_live", key, point },
    effects: [],
  }),
  "pending.apply_classified.queued": ({ key, point }) => ({
    state: { tag: "queued", key, point },
    effects: [],
  }),
  "queued.apply_point_reached.activated": ({ key, point }) => ({
    state: { tag: "activated", key, point },
    effects: [],
  }),
  "queued.newer_revision_committed.superseded": ({ key, point }) => ({
    state: { tag: "superseded", key, point },
    effects: [],
  }),
};

export const settingsApplyTransition: Transition<SettingsApplyState, SettingsApplyEvent, never, InvalidTransition> =
  machine(settingsApplyStep, applyGuards, applyBuild);

const hasNonEmptyChain = (chain: unknown): chain is readonly string[] =>
  Array.isArray(chain) && chain.length > 0 && chain.every((id) => typeof id === "string" && id !== "");

const removalContext = ({
  role,
  removedProviders,
  affectedRunIds,
  affectedItemIds,
}: BindingRemovalContext): BindingRemovalContext => ({
  role,
  removedProviders: [...removedProviders],
  affectedRunIds: [...affectedRunIds],
  affectedItemIds: [...new Set(affectedItemIds)],
});

const enterStopping = (
  state: BindingRemovalContext,
): Step<Extract<BindingRemovalState, { tag: "stopping" }>, BindingRemovalEffect> => {
  const ctx = removalContext(state);
  return {
    state: { ...ctx, tag: "stopping" },
    effects: [
      { type: "dispatch_stop_fences", role: ctx.role, itemIds: ctx.affectedItemIds, reason: "binding_removed" },
    ],
  };
};

const removalGuards: Record<BindingRemovalGuard, (state: BindingRemovalState, event: BindingRemovalEvent) => boolean> =
  {
    chain_nonempty_and_drain: (state, event) =>
      event.type === "removal_committed" &&
      event.mode === "drain" &&
      state.affectedRunIds.length > 0 &&
      hasNonEmptyChain(event.successorChain),
    chain_nonempty_and_stop_now: (state, event) =>
      event.type === "removal_committed" &&
      event.mode === "stop_now" &&
      state.affectedRunIds.length > 0 &&
      hasNonEmptyChain(event.successorChain),
  };

const removalBuild: Builders<
  BindingRemovalState,
  BindingRemovalEvent,
  BindingRemovalEffect,
  BindingRemovalTransitionId
> = {
  "active.removal_committed.draining": (state) => ({
    state: { ...removalContext(state), tag: "draining" },
    effects: [],
  }),
  "active.removal_committed.stopping": (state) => enterStopping(state),
  "draining.all_runs_terminal.updated": (state) => ({
    state: { ...removalContext(state), tag: "updated" },
    effects: [],
  }),
  "stopping.all_fenced_and_asks_redirected.updated": (state) => ({
    state: { ...removalContext(state), tag: "updated" },
    effects: [],
  }),
  "draining.stop_now_requested.stopping": (state) => enterStopping(state),
};

export const bindingRemovalTransition: Transition<
  BindingRemovalState,
  BindingRemovalEvent,
  BindingRemovalEffect,
  InvalidTransition
> = machine(bindingRemovalStep, removalGuards, removalBuild);
