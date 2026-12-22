// The intake record machine: an inbound request before admission. Machine file:
// machines/intake_record.machine.json; the transition table is generated from it.

import type { Id } from "@acharapakha/factory-contracts";
import type { ItemId, Transition } from "@acharapakha/factory-kernel";
import type { HoldReason, IntakeRecordRef, WorkEffect } from "./effects.ts";
import { type Builder, type InvalidTransition, machine } from "./machine.ts";
import {
  type EventOf,
  type FromOf,
  type IntakeRecordGuard,
  type IntakeRecordTransitionId,
  intakeRecordStep,
  type ToOf,
} from "./machines/intake_record.generated.ts";

export type IntakeState =
  | { readonly tag: "observed"; readonly record: IntakeRecordRef }
  | { readonly tag: "held"; readonly record: IntakeRecordRef; readonly reason: HoldReason }
  | { readonly tag: "admitting"; readonly record: IntakeRecordRef }
  | {
      readonly tag: "admitted";
      readonly record: IntakeRecordRef;
      readonly itemId: ItemId;
      readonly itemManifestRef: Id;
      readonly pinnedRuntimeRef: Id;
    }
  | { readonly tag: "dismissed"; readonly record: IntakeRecordRef }
  | {
      readonly tag: "refused_depth";
      readonly record: IntakeRecordRef;
      readonly lineageDepth: number;
      readonly maxLineageDepth: number;
    };

/** What intake found when it (re-)evaluated the record. */
export interface IntakeEvaluation {
  readonly type: "intake_evaluated";
  readonly sourceInTrigger: boolean;
  readonly publicationBarrierOpen: boolean;
  readonly openBlockers: number;
  readonly projectSuspended: boolean;
  /** The depth the item would have: 0 for a human-created root, one more per spawn edge. */
  readonly lineageDepth: number;
  readonly maxLineageDepth: number;
}

export type IntakeEvent =
  | IntakeEvaluation
  | { readonly type: "source_withdrawn" }
  | {
      readonly type: "admission_selected";
      readonly itemId: ItemId;
      readonly itemManifestRef: Id;
      readonly pinnedRuntimeRef: Id;
    }
  | { readonly type: "admission_blocked" };

/** The first reason that holds the record, or null when nothing does. */
function holdReason(e: IntakeEvaluation): HoldReason | null {
  if (e.publicationBarrierOpen) return "publication_barrier";
  if (e.openBlockers > 0) return "blockers_open";
  if (e.projectSuspended) return "project_suspended";
  return null;
}

const depthExceeded = (e: IntakeEvaluation): boolean => e.lineageDepth > e.maxLineageDepth;

const guards: Record<IntakeRecordGuard, (s: IntakeState, e: IntakeEvent) => boolean> = {
  source_not_in_trigger: (_, e) => e.type === "intake_evaluated" && !e.sourceInTrigger,
  barrier_or_blockers_open: (_, e) => e.type === "intake_evaluated" && holdReason(e) !== null,
  depth_exceeded: (_, e) => e.type === "intake_evaluated" && depthExceeded(e),
  guards_pass: (_, e) => e.type === "intake_evaluated" && holdReason(e) === null && !depthExceeded(e),
};

type Build<K extends IntakeRecordTransitionId> = Builder<
  IntakeState,
  IntakeEvent,
  WorkEffect,
  FromOf<K>,
  EventOf<K>,
  ToOf<K>
>;

function dismissed(record: IntakeRecordRef, reason: "source_not_in_trigger" | "source_withdrawn") {
  return {
    state: { tag: "dismissed", record },
    effects: [{ kind: "record_fact", fact: { fact: "intake_dismissed", record, reason } }],
  } as const;
}

function refused(record: IntakeRecordRef, e: IntakeEvaluation) {
  const { lineageDepth, maxLineageDepth } = e;
  return {
    state: { tag: "refused_depth", record, lineageDepth, maxLineageDepth },
    effects: [{ kind: "assess_checkin", record, reason: "depth_exceeded" }],
  } as const;
}

function admitting(record: IntakeRecordRef) {
  return { state: { tag: "admitting", record }, effects: [{ kind: "select_admission", record }] } as const;
}

const build: { [K in IntakeRecordTransitionId]: Build<K> } = {
  "observed.intake_evaluated.dismissed": (s) => dismissed(s.record, "source_not_in_trigger"),
  "observed.intake_evaluated.held": (s, e) => {
    const reason = holdReason(e);
    if (reason === null) throw new Error("barrier_or_blockers_open fired with nothing holding the record");
    return {
      state: { tag: "held", record: s.record, reason },
      effects: [{ kind: "record_fact", fact: { fact: "intake_held", record: s.record, reason } }],
    };
  },
  "observed.intake_evaluated.refused_depth": (s, e) => refused(s.record, e),
  "observed.intake_evaluated.admitting": (s) => admitting(s.record),
  "held.intake_evaluated.dismissed": (s) => dismissed(s.record, "source_not_in_trigger"),
  "held.intake_evaluated.refused_depth": (s, e) => refused(s.record, e),
  "held.intake_evaluated.admitting": (s) => admitting(s.record),
  "held.source_withdrawn.dismissed": (s) => dismissed(s.record, "source_withdrawn"),
  "admitting.admission_selected.admitted": (s, e) => {
    const { itemId, itemManifestRef, pinnedRuntimeRef } = e;
    return {
      state: { tag: "admitted", record: s.record, itemId, itemManifestRef, pinnedRuntimeRef },
      effects: [
        {
          kind: "record_fact",
          fact: { fact: "item_admitted", record: s.record, itemId, itemManifestRef, pinnedRuntimeRef },
        },
      ],
    };
  },
  // Still blocked: an explicit no-op that keeps the first reason.
  "held.intake_evaluated.held": (s) => ({ state: s, effects: [] }),
  "admitting.admission_blocked.held": (s) => ({
    state: { tag: "held", record: s.record, reason: "invalid_override" },
    effects: [{ kind: "record_fact", fact: { fact: "intake_held", record: s.record, reason: "invalid_override" } }],
  }),
};

export const intakeTransition: Transition<IntakeState, IntakeEvent, WorkEffect, InvalidTransition> = machine(
  intakeRecordStep,
  guards,
  build,
);
