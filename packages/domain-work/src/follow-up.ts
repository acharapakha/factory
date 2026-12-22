// The follow-up machine: a linked item an outcome proposes, started only when the owner accepts it.
// Machine file: machines/follow_up.machine.json; the transition table is generated from it.

import type { Id } from "@acharapakha/factory-contracts";
import type { ItemId, Transition } from "@acharapakha/factory-kernel";
import type { FollowUpProposal, WorkEffect } from "./effects.ts";
import { type Builder, type InvalidTransition, machine } from "./machine.ts";
import {
  type EventOf,
  type FollowUpGuard,
  type FollowUpTransitionId,
  type FromOf,
  followUpStep,
  type ToOf,
} from "./machines/follow_up.generated.ts";

/** Why an authorized spawn was refused. */
export type SpawnRefusal = "depth_exceeded" | "no_edge_for_spawn";

export type FollowUpState =
  | { readonly tag: "proposed"; readonly proposal: FollowUpProposal }
  | { readonly tag: "authorized"; readonly proposal: FollowUpProposal; readonly decisionRef: Id }
  | { readonly tag: "declined"; readonly proposal: FollowUpProposal; readonly decisionRef: Id }
  | {
      readonly tag: "started";
      readonly proposal: FollowUpProposal;
      readonly decisionRef: Id;
      readonly itemId: ItemId;
    }
  | {
      readonly tag: "refused";
      readonly proposal: FollowUpProposal;
      readonly decisionRef: Id;
      readonly reason: SpawnRefusal;
    };

export type FollowUpEvent =
  | { readonly type: "owner_accepts"; readonly decisionRef: Id }
  | { readonly type: "owner_declines"; readonly decisionRef: Id }
  | { readonly type: "spawned"; readonly itemId: ItemId }
  | { readonly type: "spawn_refused"; readonly reason: SpawnRefusal };

type Build<K extends FollowUpTransitionId> = Builder<
  FollowUpState,
  FollowUpEvent,
  WorkEffect,
  FromOf<K>,
  EventOf<K>,
  ToOf<K>
>;

/** The follow-up machine has no guards; the empty table still fixes the state and event types. */
const guards: Record<FollowUpGuard, (s: FollowUpState, e: FollowUpEvent) => boolean> = {};

const build: { [K in FollowUpTransitionId]: Build<K> } = {
  "proposed.owner_accepts.authorized": (s, e) => ({
    state: { tag: "authorized", proposal: s.proposal, decisionRef: e.decisionRef },
    effects: [{ kind: "admit_linked", proposal: s.proposal, decisionRef: e.decisionRef }],
  }),
  "proposed.owner_declines.declined": (s, e) => ({
    state: { tag: "declined", proposal: s.proposal, decisionRef: e.decisionRef },
    effects: [],
  }),
  "authorized.spawned.started": (s, e) => ({ state: { ...s, tag: "started", itemId: e.itemId }, effects: [] }),
  "authorized.spawn_refused.refused": (s, e) => ({ state: { ...s, tag: "refused", reason: e.reason }, effects: [] }),
};

export const followUpTransition: Transition<FollowUpState, FollowUpEvent, WorkEffect, InvalidTransition> = machine(
  followUpStep,
  guards,
  build,
);
