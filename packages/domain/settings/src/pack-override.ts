import type { Digest, SettingsSnapshot } from "@acharapakha/factory-contracts";
import type { ProjectId, Transition } from "@acharapakha/factory-contracts/kernel";
import { type Builders, type InvalidTransition, machine } from "./machine.ts";
import {
  type PackOverrideGuard,
  type PackOverrideTransitionId,
  packOverrideStep,
} from "./machines/pack_override.generated.ts";

type SettingsRevision = SettingsSnapshot["revision"];

export interface PackOverrideAttempt {
  readonly projectId: ProjectId;
  readonly packId: string;
  readonly promotionId: string;
  readonly currentDigest: Digest;
  readonly candidateDigest: Digest;
  readonly settingsRevision: SettingsRevision;
}

type Check = { readonly attempt: PackOverrideAttempt } & (
  | { readonly result: "valid" }
  | { readonly result: "invalid"; readonly conflicts: readonly string[] }
);

export type PackOverrideState =
  | { readonly tag: "valid"; readonly attempt?: PackOverrideAttempt }
  | { readonly tag: "revalidating"; readonly attempt: PackOverrideAttempt }
  | { readonly tag: "invalid_override"; readonly attempt: PackOverrideAttempt; readonly conflicts: readonly string[] };

export type PackOverrideEvent =
  | { readonly type: "promotion_candidate_ready"; readonly attempt: PackOverrideAttempt }
  | ({ readonly type: "overrides_checked" } & Check)
  | { readonly type: "settings_edited"; readonly settingsRevision: SettingsRevision; readonly check?: never }
  | { readonly type: "settings_edited"; readonly check: Check; readonly settingsRevision?: never }
  | { readonly type: "owner_valid_patch"; readonly check: Check }
  | { readonly type: "candidate_cancelled"; readonly promotionId: string };

function sameCandidate(a: PackOverrideAttempt, b: PackOverrideAttempt): boolean {
  return (
    a.projectId === b.projectId &&
    a.packId === b.packId &&
    a.promotionId === b.promotionId &&
    a.currentDigest === b.currentDigest &&
    a.candidateDigest === b.candidateDigest
  );
}

function isCurrent(state: PackOverrideState, attempt: PackOverrideAttempt): boolean {
  return (
    state.attempt !== undefined &&
    sameCandidate(state.attempt, attempt) &&
    state.attempt.settingsRevision === attempt.settingsRevision
  );
}

function advancesRevision(next: SettingsRevision | undefined, current: SettingsRevision): boolean {
  return typeof next === "number" && Number.isSafeInteger(next) && next >= 0 && next > current;
}

function updatedCheck(state: PackOverrideState, check: Check): boolean {
  return (
    state.attempt !== undefined &&
    sameCandidate(state.attempt, check.attempt) &&
    advancesRevision(check.attempt.settingsRevision, state.attempt.settingsRevision)
  );
}

const guards: Record<PackOverrideGuard, (state: PackOverrideState, event: PackOverrideEvent) => boolean> = {
  all_valid: (state, event) =>
    event.type === "overrides_checked" && event.result === "valid" && isCurrent(state, event.attempt),
  current_conflicts: (state, event) =>
    event.type === "overrides_checked" &&
    event.result === "invalid" &&
    Array.isArray(event.conflicts) &&
    event.conflicts.length > 0 &&
    isCurrent(state, event.attempt),
  revision_changed: (state, event) =>
    event.type === "settings_edited" &&
    state.attempt !== undefined &&
    advancesRevision(event.settingsRevision, state.attempt.settingsRevision),
  updated_conflicts: (state, event) =>
    event.type === "settings_edited" &&
    event.check?.result === "invalid" &&
    Array.isArray(event.check.conflicts) &&
    event.check.conflicts.length > 0 &&
    updatedCheck(state, event.check),
  checked_repair: (state, event) =>
    event.type === "owner_valid_patch" && event.check.result === "valid" && updatedCheck(state, event.check),
  pending_promotion: (state, event) =>
    event.type === "candidate_cancelled" &&
    state.attempt !== undefined &&
    state.attempt.promotionId === event.promotionId,
};

const check = ({ attempt }: { readonly attempt: PackOverrideAttempt }) => ({
  state: { tag: "revalidating", attempt: { ...attempt } } as const,
  effects: [],
});

const candidateReady = (
  _: PackOverrideState,
  event: Extract<PackOverrideEvent, { type: "promotion_candidate_ready" }>,
) => check(event);

function restart(state: PackOverrideState, event: Extract<PackOverrideEvent, { type: "settings_edited" }>) {
  if (state.attempt === undefined || event.settingsRevision === undefined) throw new Error("missing edited attempt");
  return check({ attempt: { ...state.attempt, settingsRevision: event.settingsRevision } });
}

const retain = () => ({ state: { tag: "valid" } as const, effects: [] });
const checked = ({ attempt }: Check) => ({ state: { tag: "valid", attempt: { ...attempt } } as const, effects: [] });

function conflicts(check: Check) {
  if (check.result !== "invalid") throw new Error("missing override conflicts");
  return {
    state: { tag: "invalid_override", attempt: { ...check.attempt }, conflicts: [...check.conflicts] } as const,
    effects: [],
  };
}

const build: Builders<PackOverrideState, PackOverrideEvent, never, PackOverrideTransitionId> = {
  "valid.promotion_candidate_ready.revalidating": candidateReady,
  "revalidating.promotion_candidate_ready.revalidating": candidateReady,
  "invalid_override.promotion_candidate_ready.revalidating": candidateReady,
  "revalidating.overrides_checked.valid": (_, event) => checked(event),
  "revalidating.overrides_checked.invalid_override": (_, event) => conflicts(event),
  "valid.settings_edited.revalidating": restart,
  "revalidating.settings_edited.revalidating": restart,
  "invalid_override.settings_edited.invalid_override": (_, event) => {
    if (event.check === undefined) throw new Error("missing override check");
    return conflicts(event.check);
  },
  "invalid_override.owner_valid_patch.valid": (_, event) => checked(event.check),
  "valid.candidate_cancelled.valid": retain,
  "revalidating.candidate_cancelled.valid": retain,
  "invalid_override.candidate_cancelled.valid": retain,
};

export const packOverrideTransition: Transition<PackOverrideState, PackOverrideEvent, never, InvalidTransition> =
  machine(packOverrideStep, guards, build);
