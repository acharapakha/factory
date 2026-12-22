// An item's runtime selection as typed code. The table is generated from
// machines/item_runtime_selection.machine.json; this file holds each state's data, the guards,
// and what each transition builds and emits.

import { err, ok, type Result, type Transition } from "@acharapakha/factory-contracts/kernel";
import {
  type EventOf,
  type FromOf,
  type ItemRuntimeSelectionGuard,
  type ItemRuntimeSelectionTransitionId,
  itemRuntimeSelectionStep,
  type ToOf,
} from "./machines/item_runtime_selection.generated.ts";
import type { MigrationDisposition } from "./migration.ts";
import type { NoRuntime, RuntimeChoice } from "./runtime.ts";

export type SelectionState =
  | { readonly tag: "unadmitted" }
  | { readonly tag: "admitted"; readonly itemManifestRef: string }
  | {
      readonly tag: "stage_active";
      readonly itemManifestRef: string;
      readonly traversalId: string;
      readonly runtime: RuntimeChoice;
    }
  | { readonly tag: "between_stages"; readonly itemManifestRef: string }
  | {
      readonly tag: "parked_runtime_revoked";
      readonly itemManifestRef: string;
      readonly traversalId: string;
      readonly revokedDigest: string;
    }
  | {
      readonly tag: "parked_migration_required";
      readonly itemManifestRef: string;
      readonly migration: MigrationDisposition;
    }
  | { readonly tag: "migrated"; readonly itemManifestRef: string; readonly toBuild: string }
  | { readonly tag: "finished"; readonly itemManifestRef: string };

export type SelectionEvent =
  | { readonly type: "eligible_release_selected"; readonly itemManifestRef: string }
  | { readonly type: "stage_entered"; readonly traversalId: string; readonly runtime: RuntimeChoice }
  | { readonly type: "provision_session" }
  | { readonly type: "retry_or_failover" }
  | { readonly type: "native_resume" }
  | { readonly type: "rework_edge" }
  | { readonly type: "stage_exited" }
  | { readonly type: "migration_authorized"; readonly toBuild: string }
  /** `substitute`: `resolveRuntime` run again with the revocation applied. */
  | {
      readonly type: "runtime_revoked";
      readonly revokedDigest: string;
      readonly substitute: Result<RuntimeChoice, NoRuntime>;
    }
  /** `migration`: `checkMigration` for the item at this point. */
  | { readonly type: "manifest_revoked"; readonly revokedDigest: string; readonly migration: MigrationDisposition }
  | { readonly type: "new_eligible_set_promoted"; readonly runtime: RuntimeChoice }
  | { readonly type: "item_finished" };

/** Runs on the traversal are fenced before anything else happens on a revocation. */
export type ReleasesEffect = {
  readonly kind: "fence_traversal";
  readonly traversalId: string;
  readonly revokedDigest: string;
};

export type SelectionRejection = "invalid_transition";

type Id = ItemRuntimeSelectionTransitionId;
type StateAt<T> = Extract<SelectionState, { readonly tag: T }>;
type EventFor<T> = Extract<SelectionEvent, { readonly type: T }>;
type Built<K extends Id> = { readonly state: StateAt<ToOf<K>>; readonly effects: readonly ReleasesEffect[] };
type Builders = { readonly [K in Id]: (state: StateAt<FromOf<K>>, event: EventFor<EventOf<K>>) => Built<K> };

const guards: Record<ItemRuntimeSelectionGuard, (event: SelectionEvent) => boolean> = {
  substitute_available: (event) => event.type === "runtime_revoked" && event.substitute.ok,
  migration_authorized: (event) => event.type === "manifest_revoked" && event.migration.kind === "authorized",
};

const stay = <S extends SelectionState>(state: S) => ({ state, effects: [] });
const between = ({ itemManifestRef }: { readonly itemManifestRef: string }) => ({
  state: { tag: "between_stages", itemManifestRef } as const,
  effects: [],
});
const fence = (traversalId: string, revokedDigest: string): readonly ReleasesEffect[] => [
  { kind: "fence_traversal", traversalId, revokedDigest },
];
/** The target build of an authorized disposition; the guard has already established it is one. */
const authorizedBuild = (migration: MigrationDisposition): string => {
  if (migration.kind !== "authorized") throw new Error(`migration is ${migration.kind}, not authorized`);
  return migration.toBuild;
};

const build: Builders = {
  "unadmitted.eligible_release_selected.admitted": (_, { itemManifestRef }) => ({
    state: { tag: "admitted", itemManifestRef },
    effects: [],
  }),
  "admitted.stage_entered.stage_active": ({ itemManifestRef }, { traversalId, runtime }) => ({
    state: { tag: "stage_active", itemManifestRef, traversalId, runtime },
    effects: [],
  }),
  "between_stages.stage_entered.stage_active": ({ itemManifestRef }, { traversalId, runtime }) => ({
    state: { tag: "stage_active", itemManifestRef, traversalId, runtime },
    effects: [],
  }),
  "stage_active.provision_session.stage_active": stay,
  "stage_active.retry_or_failover.stage_active": stay,
  "stage_active.native_resume.stage_active": stay,
  "stage_active.rework_edge.between_stages": between,
  "stage_active.stage_exited.between_stages": between,
  "between_stages.migration_authorized.migrated": ({ itemManifestRef }, { toBuild }) => ({
    state: { tag: "migrated", itemManifestRef, toBuild },
    effects: [],
  }),
  "stage_active.runtime_revoked.stage_active": (state, { revokedDigest, substitute }) => {
    if (!substitute.ok) throw new Error("substitute_available held with no substitute");
    return { state: { ...state, runtime: substitute.value }, effects: fence(state.traversalId, revokedDigest) };
  },
  "stage_active.runtime_revoked.parked_runtime_revoked": ({ itemManifestRef, traversalId }, { revokedDigest }) => ({
    state: { tag: "parked_runtime_revoked", itemManifestRef, traversalId, revokedDigest },
    effects: fence(traversalId, revokedDigest),
  }),
  "stage_active.manifest_revoked.migrated": ({ itemManifestRef, traversalId }, { revokedDigest, migration }) => ({
    state: { tag: "migrated", itemManifestRef, toBuild: authorizedBuild(migration) },
    effects: fence(traversalId, revokedDigest),
  }),
  "between_stages.manifest_revoked.migrated": ({ itemManifestRef }, { migration }) => ({
    state: { tag: "migrated", itemManifestRef, toBuild: authorizedBuild(migration) },
    effects: [],
  }),
  "stage_active.manifest_revoked.parked_migration_required": (
    { itemManifestRef, traversalId },
    { revokedDigest, migration },
  ) => ({
    state: { tag: "parked_migration_required", itemManifestRef, migration },
    effects: fence(traversalId, revokedDigest),
  }),
  "between_stages.manifest_revoked.parked_migration_required": ({ itemManifestRef }, { migration }) => ({
    state: { tag: "parked_migration_required", itemManifestRef, migration },
    effects: [],
  }),
  "parked_runtime_revoked.new_eligible_set_promoted.stage_active": ({ itemManifestRef, traversalId }, { runtime }) => ({
    state: { tag: "stage_active", itemManifestRef, traversalId, runtime },
    effects: [],
  }),
  "parked_migration_required.migration_authorized.migrated": ({ itemManifestRef }, { toBuild }) => ({
    state: { tag: "migrated", itemManifestRef, toBuild },
    effects: [],
  }),
  "between_stages.item_finished.finished": ({ itemManifestRef }) => ({
    state: { tag: "finished", itemManifestRef },
    effects: [],
  }),
};

const leaves = <K extends Id>(id: K, state: SelectionState): state is StateAt<FromOf<K>> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends Id>(id: K, event: SelectionEvent): event is EventFor<EventOf<K>> =>
  id.split(".")[1] === event.type;

function fire<K extends Id>(id: K, state: SelectionState, event: SelectionEvent): Built<K> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

/** The selection of an item not yet admitted. */
export function admitItem(): SelectionState {
  return { tag: "unadmitted" };
}

/** The selection machine; guards are computed from the event's data, never supplied. */
export const selectionTransition: Transition<SelectionState, SelectionEvent, ReleasesEffect, SelectionRejection> = (
  state,
  event,
) => {
  const hit = itemRuntimeSelectionStep(state.tag, event.type, (guard) => guards[guard](event));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok(fire(hit.id, state, event));
};
